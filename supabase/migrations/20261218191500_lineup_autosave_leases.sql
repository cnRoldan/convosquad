begin;

-- Keep every existing named alternative and the independent public snapshot.
create table private.lineup_autosave_calls (
 call_id uuid primary key references public.call_ups(id) on delete cascade
);
create table private.lineup_edit_leases (
 draft_id uuid primary key references public.call_up_lineup_drafts(id) on delete cascade,
 editor_id uuid not null references public.profiles(id) on delete cascade,
 token uuid not null default gen_random_uuid(),
 expires_at timestamptz not null
);
alter table private.lineup_autosave_calls enable row level security;
alter table private.lineup_edit_leases enable row level security;
revoke all on private.lineup_autosave_calls,private.lineup_edit_leases from public,anon,authenticated,service_role;

create function private.lock_lineup_editor(p_call_id uuid) returns public.call_ups
language plpgsql set search_path='' as $$
declare c public.call_ups;
begin
 select * into c from public.call_ups where id=p_call_id;
 perform private.require_admin(c.club_id);
 perform 1 from public.clubs where id=c.club_id for update;
 select * into c from public.call_ups where id=p_call_id for update;
 perform private.require_admin(c.club_id);
 if c.status not in ('open','closed') or c.ends_at<=clock_timestamp() then
  raise exception 'Call-up ended' using errcode='42501';
 end if;
 if not private.has_lineup_premium(c.club_id) and not exists(
  select 1 from public.club_lineup_accesses where call_up_id=c.id and club_id=c.club_id
 ) then raise exception 'Lineup access not activated' using errcode='42501'; end if;
 return c;
end;
$$;

create function public.read_lineup_workspace(p_call_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.call_ups; l public.call_up_lineups; drafts jsonb; notes jsonb;
begin
 select * into c from public.call_ups where id=p_call_id;
 perform private.require_admin(c.club_id);
 if c.ends_at<=clock_timestamp() and not private.has_club_premium(c.club_id) then
  raise exception 'Historical lineups require Premium' using errcode='42501';
 end if;
 if c.ends_at>clock_timestamp() and not private.has_lineup_premium(c.club_id) and not exists(
  select 1 from public.club_lineup_accesses where call_up_id=c.id and club_id=c.club_id
 ) then raise exception 'Lineup access not activated' using errcode='42501'; end if;
 select * into l from public.call_up_lineups where call_up_id=c.id;
 select coalesce(jsonb_agg(d.value||jsonb_build_object('editorName',p.username) order by d.ordinality),'[]'::jsonb)
 into drafts from jsonb_array_elements(public.list_lineup_drafts(c.id)) with ordinality d
 left join private.lineup_edit_leases lease on lease.draft_id=(d.value->>'id')::uuid and lease.expires_at>statement_timestamp()
 left join public.profiles p on p.id=lease.editor_id;
 select coalesce(jsonb_object_agg(player_id::text,body),'{}'::jsonb) into notes
 from public.lineup_instructions where call_up_id=c.id;
 return jsonb_build_object('drafts',drafts,'publishedDocument',l.published,'publishedInstructions',notes,
  'publishedDraftId',l.published_draft_id,'publicationRevision',coalesce(l.revision,0));
end;
$$;

create function public.edit_lineup_workspace(p_call_id uuid,p_draft_id uuid,p_token uuid default null,
 p_seed_document jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.call_ups; d public.call_up_lineup_drafts; lease private.lineup_edit_leases; n integer;
begin
 c:=private.lock_lineup_editor(p_call_id);
 if p_draft_id is null then
  if p_token is not null then raise exception 'Invalid lease' using errcode='22023'; end if;
  perform private.validate_lineup_draft(c.id,p_seed_document,false);
  select coalesce(max(ordinal),0)+1 into n from public.call_up_lineup_drafts where call_up_id=c.id;
  insert into public.call_up_lineup_drafts(club_id,call_up_id,ordinal,title,document,created_by,updated_by)
  values(c.club_id,c.id,n,'Borrador '||n,p_seed_document,auth.uid(),auth.uid()) returning * into d;
 else
  select * into d from public.call_up_lineup_drafts where id=p_draft_id and call_up_id=c.id;
  if not found then raise exception 'Draft not found' using errcode='22023'; end if;
 end if;
 insert into private.lineup_autosave_calls values(c.id) on conflict do nothing;
 if p_token is null then
  insert into private.lineup_edit_leases as e(draft_id,editor_id,expires_at)
   values(d.id,auth.uid(),clock_timestamp()+interval '60 seconds')
  on conflict(draft_id) do update set editor_id=excluded.editor_id,
    token=gen_random_uuid(),expires_at=excluded.expires_at
   where e.expires_at<=clock_timestamp()
  returning * into lease;
 else
  update private.lineup_edit_leases set expires_at=clock_timestamp()+interval '60 seconds'
   where draft_id=d.id and editor_id=auth.uid() and token=p_token and expires_at>clock_timestamp()
  returning * into lease;
 end if;
 if not found then raise exception 'Another session is editing this draft' using errcode='P0066'; end if;
 return jsonb_build_object('id',d.id,'token',lease.token,'workspace',public.read_lineup_workspace(c.id));
end;
$$;

create function public.release_lineup_workspace(p_draft_id uuid,p_token uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 delete from private.lineup_edit_leases where draft_id=p_draft_id and editor_id=auth.uid() and token=p_token;
 return found;
end;
$$;

create function private.require_lineup_lease(p_draft_id uuid,p_token uuid) returns void
language plpgsql set search_path='' as $$
begin
 perform 1 from private.lineup_edit_leases where draft_id=p_draft_id and editor_id=auth.uid()
  and token=p_token and expires_at>clock_timestamp() for update;
 if not found then raise exception 'The draft edit lock expired or belongs to another session' using errcode='P0066'; end if;
end;
$$;

create function public.autosave_lineup_workspace(p_call_id uuid,p_draft_id uuid,p_token uuid,p_revision integer,
 p_document jsonb,p_instructions jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.call_ups; d public.call_up_lineup_drafts; item record;
begin
 c:=private.lock_lineup_editor(p_call_id);
 select * into d from public.call_up_lineup_drafts where id=p_draft_id and call_up_id=c.id for update;
 if not found or d.revision is distinct from p_revision then
  raise exception 'Draft changed by another captain' using errcode='40001';
 end if;
 perform private.require_lineup_lease(d.id,p_token);
 perform private.validate_lineup_draft(c.id,p_document,false);
 if p_instructions is null or jsonb_typeof(p_instructions)<>'object' or octet_length(p_instructions::text)>100000 then
  raise exception 'Invalid instructions' using errcode='22023';
 end if;
 for item in select * from jsonb_each(p_instructions) loop
  if jsonb_typeof(item.value)<>'string' or char_length(item.value#>>'{}')>1000
   or not exists(select 1 from public.players p where p.club_id=c.club_id and p.id::text=item.key) then
   raise exception 'Invalid instruction player or text' using errcode='22023';
  end if;
 end loop;
 update public.call_up_lineup_drafts set document=p_document,revision=revision+1,updated_by=auth.uid(),updated_at=clock_timestamp()
 where id=d.id;
 delete from public.lineup_draft_instructions i where i.draft_id=d.id
   and (not (p_instructions?i.player_id::text) or btrim(p_instructions->>i.player_id::text)='');
 insert into public.lineup_draft_instructions(draft_id,player_id,body,updated_by)
 select d.id,key::uuid,btrim(value),auth.uid() from jsonb_each_text(p_instructions) where btrim(value)<>''
 on conflict(draft_id,player_id) do update set body=excluded.body,updated_by=excluded.updated_by
 where lineup_draft_instructions.body is distinct from excluded.body;
 update private.lineup_edit_leases set expires_at=clock_timestamp()+interval '60 seconds' where draft_id=d.id;
 return public.read_lineup_workspace(c.id);
end;
$$;

create function public.vote_lineup_workspace(p_call_id uuid,p_draft_id uuid,p_approved boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.call_ups;
begin
 c:=private.lock_lineup_editor(p_call_id);
 if p_approved is null or not exists(select 1 from public.call_up_lineup_drafts d where d.id=p_draft_id and d.call_up_id=c.id) then
  raise exception 'Invalid draft or vote' using errcode='22023';
 end if;
 insert into public.call_up_lineup_draft_votes(draft_id,user_id,approved) values(p_draft_id,auth.uid(),p_approved)
 on conflict(draft_id,user_id) do update set approved=excluded.approved,updated_at=clock_timestamp();
 return public.read_lineup_workspace(c.id);
end;
$$;

alter function public.publish_lineup_draft(uuid,uuid[]) rename to publish_lineup_draft_with_snapshot;
alter function public.publish_lineup_draft_with_snapshot(uuid,uuid[]) set schema private;

create function public.publish_lineup_workspace(p_call_id uuid,p_draft_id uuid,p_token uuid,
 p_revision integer,p_acknowledged_incidents uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.call_ups; d public.call_up_lineup_drafts;
begin
 c:=private.lock_lineup_editor(p_call_id);
 select * into d from public.call_up_lineup_drafts where id=p_draft_id and call_up_id=c.id for update;
 if not found or d.revision is distinct from p_revision then
  raise exception 'Draft changed by another captain' using errcode='40001';
 end if;
 perform private.require_lineup_lease(d.id,p_token);
 perform private.publish_lineup_draft_with_snapshot(d.id,p_acknowledged_incidents);
 delete from private.lineup_edit_leases where draft_id=d.id and token=p_token;
 return public.read_lineup_workspace(c.id);
end;
$$;

-- Legacy clients can still use their original flow until a call adopts leases.
create function private.require_legacy_lineup(p_call_id uuid) returns void language plpgsql set search_path='' as $$
declare club uuid;
begin
 select club_id into club from public.call_ups where id=p_call_id;
 perform private.require_admin(club);
 perform 1 from public.clubs where id=club for update;
 perform private.require_admin(club);
 if exists(select 1 from private.lineup_autosave_calls where call_id=p_call_id) then
  raise exception 'Use the updated lineup editor for this call-up' using errcode='P0066';
 end if;
end;
$$;

alter function public.save_lineup_draft(uuid,uuid,integer,text,jsonb,boolean,integer) rename to save_legacy_lineup_draft;
alter function public.save_legacy_lineup_draft(uuid,uuid,integer,text,jsonb,boolean,integer) set schema private;
create function public.save_lineup_draft(p_call_id uuid,p_draft_id uuid,p_revision integer,p_title text,p_document jsonb,
 p_submit boolean default false,p_suggested_changes integer default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_legacy_lineup(p_call_id);
 return private.save_legacy_lineup_draft(p_call_id,p_draft_id,p_revision,p_title,p_document,p_submit,p_suggested_changes);
end;
$$;

create function public.publish_lineup_draft(p_draft_id uuid,p_acknowledged_incidents uuid[] default '{}') returns void
language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 select call_up_id into target from public.call_up_lineup_drafts where id=p_draft_id;
 perform private.require_legacy_lineup(target);
 perform private.publish_lineup_draft_with_snapshot(p_draft_id,p_acknowledged_incidents);
end;
$$;

create or replace function public.save_lineup(p_call_id uuid,p_revision integer,p_document jsonb,p_publish boolean default false)
returns integer language plpgsql security definer set search_path='' as $$
declare c public.call_ups;
begin
 perform private.require_legacy_lineup(p_call_id);
 select * into c from public.call_ups where id=p_call_id;
 if p_publish then perform private.require_incident_acknowledgement(c.club_id,p_document,'{}'); end if;
 return private.save_lineup_before_incidents(p_call_id,p_revision,p_document,p_publish);
end;
$$;

create or replace function public.delete_lineup_draft(p_draft_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 select call_up_id into target from public.call_up_lineup_drafts where id=p_draft_id;
 if target is null then raise exception 'Draft not found' using errcode='22023'; end if;
 perform private.require_legacy_lineup(target);
 delete from public.call_up_lineup_drafts where id=p_draft_id;
end;
$$;

create or replace function public.delete_lineup_instruction(p_instruction_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare note public.lineup_instructions; source_draft uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into note from public.lineup_instructions where id=p_instruction_id;
 if not found then return; end if;
 perform private.require_admin(note.club_id);
 -- Match the lock order used when saving and publishing drafts.
 perform 1 from public.clubs where id=note.club_id for update;
 perform 1 from public.call_ups where id=note.call_up_id for update;
 select * into note from public.lineup_instructions where id=p_instruction_id for update;
 if not found then return; end if;
 select published_draft_id into source_draft from public.call_up_lineups where call_up_id=note.call_up_id;
 perform 1 from public.call_up_lineup_drafts where id=source_draft for update;
 if exists(select 1 from private.lineup_edit_leases where draft_id=source_draft and expires_at>clock_timestamp()) then
  raise exception 'Finish editing the draft before changing published instructions' using errcode='P0066';
 end if;
 -- Preserve newer, unpublished edits and notes in independent drafts.
 delete from public.lineup_draft_instructions where draft_id=source_draft and player_id=note.player_id and body=note.body;
 if found then
  update public.call_up_lineup_drafts set revision=revision+1,updated_by=auth.uid(),updated_at=clock_timestamp() where id=source_draft;
 end if;
 delete from public.lineup_instructions where id=p_instruction_id;
 update public.push_deliveries d set state='skipped' from public.push_events e
 where d.event_id=e.id and e.lineup_instruction_id=p_instruction_id and d.state='pending';
end; $$;

revoke all on function private.lock_lineup_editor(uuid),private.require_lineup_lease(uuid,uuid),private.require_legacy_lineup(uuid),
 private.publish_lineup_draft_with_snapshot(uuid,uuid[]),private.save_legacy_lineup_draft(uuid,uuid,integer,text,jsonb,boolean,integer)
 from public,anon,authenticated,service_role;
revoke all on function public.read_lineup_workspace(uuid),public.edit_lineup_workspace(uuid,uuid,uuid,jsonb),public.release_lineup_workspace(uuid,uuid),
 public.autosave_lineup_workspace(uuid,uuid,uuid,integer,jsonb,jsonb),public.vote_lineup_workspace(uuid,uuid,boolean),
 public.publish_lineup_workspace(uuid,uuid,uuid,integer,uuid[]),public.publish_lineup_draft(uuid,uuid[]),
 public.save_lineup_draft(uuid,uuid,integer,text,jsonb,boolean,integer) from public,anon,authenticated;
grant execute on function public.read_lineup_workspace(uuid),public.edit_lineup_workspace(uuid,uuid,uuid,jsonb),public.release_lineup_workspace(uuid,uuid),
 public.autosave_lineup_workspace(uuid,uuid,uuid,integer,jsonb,jsonb),public.vote_lineup_workspace(uuid,uuid,boolean),
 public.publish_lineup_workspace(uuid,uuid,uuid,integer,uuid[]),public.publish_lineup_draft(uuid,uuid[]),
 public.save_lineup_draft(uuid,uuid,integer,text,jsonb,boolean,integer) to authenticated;
notify pgrst,'reload schema';
commit;
