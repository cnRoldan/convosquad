begin;

-- Keep pre-existing alternatives intact. Pin one draft only once a captain
-- saves/reviews/publishes it with the shared editor.
create table private.shared_lineup_drafts (
  call_id uuid primary key references public.call_ups(id) on delete cascade,
  draft_id uuid not null unique references public.call_up_lineup_drafts(id) deferrable initially deferred
);
alter table private.shared_lineup_drafts enable row level security;
revoke all on private.shared_lineup_drafts from public,anon,authenticated,service_role;

create function private.shared_lineup_id(p_call_id uuid) returns uuid
language sql stable set search_path='' as $$
 select coalesce(
  (select s.draft_id from private.shared_lineup_drafts s where s.call_id=p_call_id),
  (select d.id from public.call_up_lineup_drafts d where d.call_up_id=p_call_id
   order by d.updated_at desc,d.ordinal desc,d.id limit 1)
 );
$$;

create function public.read_shared_lineup(p_call_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.call_ups; l public.call_up_lineups; d jsonb; chosen uuid; notes jsonb;
begin
 select * into c from public.call_ups where id=p_call_id;
 perform private.require_admin(c.club_id);
 if c.ends_at<=clock_timestamp() and not private.has_club_premium(c.club_id) then
   raise exception 'Historical lineups require Premium' using errcode='42501';
 end if;
 select * into l from public.call_up_lineups where call_up_id=c.id;
 chosen:=private.shared_lineup_id(c.id);
 if chosen is not null then
   select jsonb_build_object('id',row.id,'ordinal',row.ordinal,'title',row.title,
    'document',row.document,'revision',row.revision,'submittedAt',row.submitted_at,
    'createdBy',creator.username,'updatedBy',updater.username,'updatedAt',row.updated_at,
    'published',coalesce(l.published_draft_id=row.id,false),'publishedBy',publisher.username,
    'suggestedChanges',row.last_suggested_changes,'suggestedBy',suggester.username,
    'upVotes',votes.up,'downVotes',votes.down,'myVote',votes.mine,
    'instructions',(select coalesce(jsonb_object_agg(i.player_id::text,i.body),'{}'::jsonb)
      from public.lineup_draft_instructions i where i.draft_id=row.id))
   into d from public.call_up_lineup_drafts row
   join public.profiles creator on creator.id=row.created_by
   join public.profiles updater on updater.id=row.updated_by
   left join public.profiles publisher on publisher.id=l.published_by
   left join public.profiles suggester on suggester.id=row.last_suggested_by
   cross join lateral (
     select count(*) filter(where v.approved) as up,count(*) filter(where not v.approved) as down,
       bool_or(v.approved) filter(where v.user_id=auth.uid()) as mine
     from public.call_up_lineup_draft_votes v where v.draft_id=row.id
   ) votes where row.id=chosen and row.call_up_id=c.id;
 end if;
 select coalesce(jsonb_object_agg(player_id::text,body),'{}'::jsonb) into notes
   from public.lineup_instructions where call_up_id=c.id;
 return jsonb_build_object('draft',d,'publishedDocument',l.published,
   'publishedInstructions',notes,'publicationRevision',coalesce(l.revision,0));
end;
$$;

-- Once pinned, no older client can create or mutate a parallel alternative.
create function private.guard_shared_lineup_write() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.shared_lineup_drafts s where s.call_id=new.call_up_id
   and (tg_op='INSERT' or s.draft_id<>new.id)) then
   raise exception 'This call-up uses a shared lineup draft' using errcode='P0066';
 end if;
 return new;
end;
$$;
create trigger guard_shared_lineup_write before insert or update of document
on public.call_up_lineup_drafts for each row execute function private.guard_shared_lineup_write();

create function public.save_shared_lineup(p_call_id uuid,p_draft_id uuid,p_revision integer,
 p_document jsonb,p_instructions jsonb,p_request_review boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare club uuid; d public.call_up_lineup_drafts; chosen uuid; saved jsonb;
begin
 select club_id into club from public.call_ups where id=p_call_id;
 perform private.require_admin(club);
 perform 1 from public.clubs where id=club for update;
 perform private.require_admin(club);
 chosen:=private.shared_lineup_id(p_call_id);
 if chosen is distinct from p_draft_id then
   raise exception 'Draft changed by another captain' using errcode='40001';
 end if;
 if chosen is not null then
   select * into d from public.call_up_lineup_drafts where id=chosen for update;
   if not found or d.revision is distinct from p_revision then
     raise exception 'Draft changed by another captain' using errcode='40001';
   end if;
 end if;
 saved:=public.save_lineup_draft_with_instructions(p_call_id,chosen,p_revision,coalesce(d.title,'Alineación compartida'),
   p_document,false,0,p_instructions);
 update public.call_up_lineup_drafts set submitted_at=case when p_request_review then clock_timestamp() end,
   last_suggested_changes=0,last_suggested_by=null,last_suggested_at=null
   where id=(saved->>'id')::uuid returning * into d;
 update public.push_deliveries q set state='skipped'
   from public.push_events e where e.id=q.event_id and e.lineup_draft_id=d.id
   and e.kind in ('lineup_review','lineup_suggestion') and q.state='pending';
 if p_request_review then perform private.enqueue_lineup_push('lineup_review',d,auth.uid()); end if;
 insert into private.shared_lineup_drafts(call_id,draft_id) values(p_call_id,(saved->>'id')::uuid)
  on conflict(call_id) do nothing;
 return public.read_shared_lineup(p_call_id);
end;
$$;

alter function public.publish_lineup_draft(uuid,uuid[]) rename to publish_lineup_draft_with_snapshot;
alter function public.publish_lineup_draft_with_snapshot(uuid,uuid[]) set schema private;
revoke all on function private.publish_lineup_draft_with_snapshot(uuid,uuid[]) from public,anon,authenticated,service_role;

create function public.publish_lineup_draft(p_draft_id uuid,p_acknowledged_incidents uuid[] default '{}') returns void
language plpgsql security definer set search_path='' as $$
declare d public.call_up_lineup_drafts;
begin
 select * into d from public.call_up_lineup_drafts where id=p_draft_id;
 perform private.require_admin(d.club_id);
 perform 1 from public.clubs where id=d.club_id for update;
 if exists(select 1 from private.shared_lineup_drafts s where s.call_id=d.call_up_id) then
   raise exception 'Open the updated shared lineup before publishing' using errcode='P0066';
 end if;
 perform private.publish_lineup_draft_with_snapshot(p_draft_id,p_acknowledged_incidents);
end;
$$;

create function public.publish_shared_lineup(p_call_id uuid,p_draft_id uuid,p_revision integer,
 p_acknowledged_incidents uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare club uuid; d public.call_up_lineup_drafts;
begin
 select club_id into club from public.call_ups where id=p_call_id;
 perform private.require_admin(club);
 perform 1 from public.clubs where id=club for update;
 perform private.require_admin(club);
 -- Lock the call before the draft, consistent with instruction deletions.
 perform 1 from public.call_ups where id=p_call_id for update;
 select * into d from public.call_up_lineup_drafts where id=p_draft_id and call_up_id=p_call_id for update;
 if not found or d.id is distinct from private.shared_lineup_id(p_call_id)
   or d.revision is distinct from p_revision then
   raise exception 'Draft changed by another captain' using errcode='40001';
 end if;
 insert into private.shared_lineup_drafts(call_id,draft_id) values(p_call_id,d.id) on conflict(call_id) do nothing;
 perform private.publish_lineup_draft_with_snapshot(d.id,p_acknowledged_incidents);
 return public.read_shared_lineup(p_call_id);
end;
$$;

-- Keep the earliest legacy direct-publish path from bypassing the shared revision.
create or replace function public.save_lineup(p_call_id uuid,p_revision integer,p_document jsonb,p_publish boolean default false)
returns integer language plpgsql security definer set search_path='' as $$
declare c public.call_ups;
begin
 select * into c from public.call_ups where id=p_call_id;
 perform private.require_admin(c.club_id);
 perform 1 from public.clubs where id=c.club_id for update;
 if exists(select 1 from private.shared_lineup_drafts s where s.call_id=c.id) then
   raise exception 'Open the updated shared lineup before saving or publishing' using errcode='P0066';
 end if;
 if p_publish then perform private.require_incident_acknowledgement(c.club_id,p_document,'{}'); end if;
 return private.save_lineup_before_incidents(p_call_id,p_revision,p_document,p_publish);
end;
$$;

create function public.vote_shared_lineup(p_call_id uuid,p_draft_id uuid,p_revision integer,p_approved boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare club uuid; d public.call_up_lineup_drafts;
begin
 select club_id into club from public.call_ups where id=p_call_id;
 perform private.require_admin(club);
 perform 1 from public.clubs where id=club for update;
 perform private.require_admin(club);
 select * into d from public.call_up_lineup_drafts where id=p_draft_id and call_up_id=p_call_id for update;
 if not found or d.id is distinct from private.shared_lineup_id(p_call_id) or d.revision is distinct from p_revision
   or d.submitted_at is null then
   raise exception 'Draft changed by another captain' using errcode='40001';
 end if;
 perform public.vote_lineup_draft(d.id,p_approved);
 return public.read_shared_lineup(p_call_id);
end;
$$;

revoke all on function private.shared_lineup_id(uuid),private.guard_shared_lineup_write() from public,anon,authenticated,service_role;
revoke all on function public.read_shared_lineup(uuid),public.save_shared_lineup(uuid,uuid,integer,jsonb,jsonb,boolean),
 public.publish_shared_lineup(uuid,uuid,integer,uuid[]),public.vote_shared_lineup(uuid,uuid,integer,boolean),public.publish_lineup_draft(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.read_shared_lineup(uuid),public.save_shared_lineup(uuid,uuid,integer,jsonb,jsonb,boolean),
 public.publish_shared_lineup(uuid,uuid,integer,uuid[]),public.vote_shared_lineup(uuid,uuid,integer,boolean),public.publish_lineup_draft(uuid,uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
