begin;

-- Separate editable workspaces from legacy alternatives. Only the official XI is shared.
create table private.lineup_workspace_drafts (
 id uuid primary key default gen_random_uuid(),
 call_up_id uuid not null references public.call_ups(id) on delete cascade,
 ordinal integer not null,
 document jsonb not null,
 revision integer not null default 1,
 published_revision integer,
 created_by uuid references public.profiles(id) on delete set null,
 updated_by uuid references public.profiles(id) on delete set null,
 updated_at timestamptz not null default clock_timestamp(),
 unique(call_up_id,ordinal)
);
create table private.lineup_workspace_votes (
 draft_id uuid not null references private.lineup_workspace_drafts(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 approved boolean not null,
 primary key(draft_id,user_id)
);
create table private.lineup_workspace_instructions (
 draft_id uuid not null references private.lineup_workspace_drafts(id) on delete cascade,
 player_id uuid not null references public.players(id) on delete cascade,
 body text not null,
 updated_by uuid references public.profiles(id) on delete set null,
 primary key(draft_id,player_id)
);
create table private.lineup_edit_leases (
 draft_id uuid primary key references private.lineup_workspace_drafts(id) on delete cascade,
 editor_id uuid not null references public.profiles(id) on delete cascade,
 token uuid not null default gen_random_uuid(),
 expires_at timestamptz not null
);
alter table private.lineup_workspace_drafts enable row level security;
alter table private.lineup_workspace_votes enable row level security;
alter table private.lineup_workspace_instructions enable row level security;
alter table private.lineup_edit_leases enable row level security;
revoke all on private.lineup_workspace_drafts,private.lineup_workspace_votes,
 private.lineup_workspace_instructions,private.lineup_edit_leases from public,anon,authenticated,service_role;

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

-- Validate club-scoped picks before the public snapshot stores them.
create function private.validate_workspace_picks(c public.call_ups,p_document jsonb) returns text[]
language plpgsql set search_path='' as $$
declare ids text[];
begin
 select array_agg(id) into ids from (
 select value->>'playerId' id from jsonb_array_elements(p_document->'slots') where value->>'playerId' is not null
 union all select value from jsonb_array_elements_text(p_document->'bench') where value is not null) x;
 if cardinality(ids)<>(select count(distinct id) from unnest(ids) id) then raise exception 'Duplicate player' using errcode='22023'; end if;
 if exists(select 1 from unnest(ids) as candidate(player_id) where not exists(select 1 from public.players p where p.id::text=candidate.player_id and p.club_id=c.club_id and p.is_active)
 and not exists(select 1 from public.lineup_guests g where g.id::text=candidate.player_id and g.club_id=c.club_id and (g.call_up_id=c.id or g.retained
 or exists(select 1 from public.lineup_guest_calls gc where gc.guest_id=g.id and gc.call_up_id=c.id)
 or exists(select 1 from public.call_up_aids a where a.lineup_guest_id=g.id and a.call_up_id=c.id)
 or exists(select 1 from public.call_up_trials t where t.source_trial_id=g.source_trial_id and t.call_up_id=c.id)))
 and not exists(select 1 from public.club_trials t where t.id::text=candidate.player_id and t.club_id=c.club_id and t.status='active')
 and not exists(select 1 from public.call_up_trials t where t.id::text=candidate.player_id and t.call_up_id=c.id)
 and not exists(select 1 from public.call_up_aids a where a.id::text=candidate.player_id and a.call_up_id=c.id)) then raise exception 'Invalid player' using errcode='22023'; end if;
 return coalesce(ids,'{}'::text[]);
end;
$$;

create function public.read_lineup_workspace(p_call_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.call_ups; l public.call_up_lineups; drafts jsonb; legacy jsonb; notes jsonb; source_id uuid;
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
 select id into source_id from private.lineup_workspace_drafts
  where call_up_id=c.id and published_revision=l.revision and l.published_draft_id is null;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',d.id,'ordinal',d.ordinal,'title','Borrador '||d.ordinal,'document',d.document,'revision',d.revision,
   'createdBy',creator.username,'updatedBy',updater.username,'updatedAt',d.updated_at,'editorName',editor.username,
   'instructions',coalesce(ins.notes,'{}'::jsonb),'upVotes',v.ups,'downVotes',v.downs,'myVote',v.mine,
   'published',coalesce(d.id=source_id,false),'publishedBy',publisher.username,
   'submittedAt',null,'suggestedChanges',0,'suggestedBy',null
 ) order by d.ordinal),'[]'::jsonb) into drafts
 from private.lineup_workspace_drafts d
 left join private.lineup_edit_leases lease on lease.draft_id=d.id and lease.expires_at>statement_timestamp()
 left join public.profiles editor on editor.id=lease.editor_id
 left join public.profiles creator on creator.id=d.created_by
 left join public.profiles updater on updater.id=d.updated_by
 left join public.profiles publisher on publisher.id=l.published_by and d.id=source_id
 left join lateral(select count(*) filter(where approved) ups, count(*) filter(where not approved) downs,
   bool_or(approved) filter(where user_id=auth.uid()) mine
   from private.lineup_workspace_votes where draft_id=d.id) v on true
 left join lateral(select jsonb_object_agg(player_id::text,body) notes
   from private.lineup_workspace_instructions where draft_id=d.id) ins on true
 where d.call_up_id=c.id;
 select coalesce(jsonb_agg(value||jsonb_build_object('legacy',true) order by ordinality),'[]'::jsonb) into legacy
 from jsonb_array_elements(public.list_lineup_drafts(c.id)) with ordinality;
 select coalesce(jsonb_object_agg(player_id::text,body),'{}'::jsonb) into notes
 from public.lineup_instructions where call_up_id=c.id;
 return jsonb_build_object('drafts',drafts||legacy,'publishedDocument',l.published,'publishedInstructions',notes,
  'publishedDraftId',coalesce(source_id,l.published_draft_id),'publicationRevision',coalesce(l.revision,0));
end;
$$;

create function public.edit_lineup_workspace(p_call_id uuid,p_draft_id uuid,p_token uuid default null,
 p_seed_document jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.call_ups; d private.lineup_workspace_drafts; original public.call_up_lineup_drafts; lease private.lineup_edit_leases; n integer;
begin
 c:=private.lock_lineup_editor(p_call_id);
 select * into d from private.lineup_workspace_drafts where id=p_draft_id and call_up_id=c.id;
 if not found then
  if p_token is not null then raise exception 'Expired edit lease' using errcode='P0066'; end if;
  if p_draft_id is not null then
   select * into original from public.call_up_lineup_drafts where id=p_draft_id and call_up_id=c.id;
   if not found then raise exception 'Draft not found' using errcode='22023'; end if;
   -- An old alternative is copied on demand, never edited by the new client.
   p_seed_document:=coalesce(p_seed_document,original.document);
  end if;
  perform private.validate_lineup_draft(c.id,p_seed_document,false);
  select coalesce(max(ordinal),0)+1 into n from private.lineup_workspace_drafts where call_up_id=c.id;
  insert into private.lineup_workspace_drafts(call_up_id,ordinal,document,created_by,updated_by)
  values(c.id,n,p_seed_document,auth.uid(),auth.uid()) returning * into d;
  if original.id is not null then
   insert into private.lineup_workspace_instructions(draft_id,player_id,body,updated_by)
    select d.id,player_id,body,updated_by from public.lineup_draft_instructions where draft_id=original.id;
  end if;
 end if;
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
declare c public.call_ups; d private.lineup_workspace_drafts; item record;
begin
 c:=private.lock_lineup_editor(p_call_id);
 select * into d from private.lineup_workspace_drafts where id=p_draft_id and call_up_id=c.id for update;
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
 update private.lineup_workspace_drafts set document=p_document,revision=revision+1,updated_by=auth.uid(),updated_at=clock_timestamp()
 where id=d.id;
 delete from private.lineup_workspace_instructions i where i.draft_id=d.id
   and (not (p_instructions?i.player_id::text) or btrim(p_instructions->>i.player_id::text)='');
 insert into private.lineup_workspace_instructions(draft_id,player_id,body,updated_by)
 select d.id,key::uuid,btrim(value),auth.uid() from jsonb_each_text(p_instructions) where btrim(value)<>''
 on conflict(draft_id,player_id) do update set body=excluded.body,updated_by=excluded.updated_by
 where lineup_workspace_instructions.body is distinct from excluded.body;
 update private.lineup_edit_leases set expires_at=clock_timestamp()+interval '60 seconds' where draft_id=d.id;
 return public.read_lineup_workspace(c.id);
end;
$$;

create function public.vote_lineup_workspace(p_call_id uuid,p_draft_id uuid,p_approved boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.call_ups;
begin
 c:=private.lock_lineup_editor(p_call_id);
 if p_approved is null or not exists(select 1 from private.lineup_workspace_drafts d where d.id=p_draft_id and d.call_up_id=c.id) then
  raise exception 'Invalid draft or vote' using errcode='22023';
 end if;
 insert into private.lineup_workspace_votes(draft_id,user_id,approved) values(p_draft_id,auth.uid(),p_approved)
 on conflict(draft_id,user_id) do update set approved=excluded.approved;
 return public.read_lineup_workspace(c.id);
end;
$$;

create function public.publish_lineup_workspace(p_call_id uuid,p_draft_id uuid,p_token uuid,
 p_revision integer,p_publication_revision integer,p_acknowledged_incidents uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.call_ups; d private.lineup_workspace_drafts; l public.call_up_lineups; official_revision integer;
 instruction public.lineup_instructions; event_id uuid; club_name text; actor_name text; selected_ids text[]; selected boolean;
begin
 c:=private.lock_lineup_editor(p_call_id);
 select * into d from private.lineup_workspace_drafts where id=p_draft_id and call_up_id=c.id for update;
 if not found or d.revision is distinct from p_revision then
  raise exception 'Draft changed by another captain' using errcode='40001';
 end if;
 perform private.require_lineup_lease(d.id,p_token);
 select * into l from public.call_up_lineups where call_up_id=c.id for update;
 if coalesce(l.revision,0) is distinct from p_publication_revision then
  raise exception 'Official lineup changed; review before publishing' using errcode='P0067';
 end if;
 perform private.require_incident_acknowledgement(c.club_id,d.document,p_acknowledged_incidents);
 perform private.validate_lineup_draft(c.id,d.document,true);
 perform private.materialize_lineup_candidates(c.id,private.validate_workspace_picks(c,d.document));
 -- Keep any unsent legacy quick draft. Both clients read the same official document.
 insert into public.call_up_lineups(call_up_id,club_id,draft,published,published_by,published_at)
 values(c.id,c.club_id,d.document,d.document,auth.uid(),clock_timestamp())
 on conflict(call_up_id) do update set published=excluded.published,published_by=excluded.published_by,
   published_at=excluded.published_at,published_draft_id=null,revision=call_up_lineups.revision+1,updated_at=clock_timestamp()
 returning revision into official_revision;
 update private.lineup_workspace_drafts set published_revision=official_revision where id=d.id;
 select name into club_name from public.clubs where id=c.club_id;
 select username into actor_name from public.profiles where id=auth.uid();
 select coalesce(array_agg(value->>'playerId'),'{}') into selected_ids
 from jsonb_array_elements(d.document->'slots') where value->>'playerId' is not null;
 foreach selected in array array[true,false] loop
  event_id:=null;
  insert into public.push_events(club_id,call_up_id,event_key,kind,club_name_snapshot,actor_user_id,actor_ea_id,lineup_draft_title)
  values(c.club_id,c.id,'lineup:workspace:'||case when selected then 'selected:' else 'not-selected:' end||d.id||':'||d.revision,
   case when selected then 'lineup_selected' else 'lineup_not_selected' end,club_name,auth.uid(),actor_name,'Borrador '||d.ordinal)
  on conflict(club_id,event_key) do nothing returning id into event_id;
  if event_id is not null then
   insert into public.push_deliveries(event_id,club_id,device_id,user_id,token_snapshot,can_vote)
   select event_id,c.club_id,pd.device_id,pd.user_id,pd.expo_push_token,false from public.push_devices pd
   join public.call_up_players p on p.user_id=pd.user_id and p.call_up_id=c.id
   where pd.is_active and pd.expo_push_token is not null and pd.user_id<>auth.uid()
    and coalesce(p.source_player_id::text=any(selected_ids),false)=selected;
  end if;
 end loop;
 delete from public.lineup_instructions i where i.call_up_id=c.id and not exists(
  select 1 from private.lineup_workspace_instructions note where note.draft_id=d.id and note.player_id=i.player_id
  and exists(select 1 from jsonb_array_elements(d.document->'slots') slot where slot->>'playerId'=i.player_id::text));
 insert into public.lineup_instructions(call_up_id,club_id,player_id,recipient_user_id,player_name,body,captain_name)
 select c.id,c.club_id,p.id,case when exists(select 1 from public.club_members m where m.club_id=c.club_id and m.user_id=p.user_id and m.is_active) then p.user_id end,
 coalesce(nullif(p.nickname,''),p.ea_id),note.body,coalesce(author.username,'Capitán')
 from private.lineup_workspace_instructions note join public.players p on p.id=note.player_id and p.club_id=c.club_id
 left join public.profiles author on author.id=note.updated_by
 where note.draft_id=d.id and exists(select 1 from jsonb_array_elements(d.document->'slots') slot where slot->>'playerId'=p.id::text)
 on conflict(call_up_id,player_id) do update set id=gen_random_uuid(),recipient_user_id=excluded.recipient_user_id,player_name=excluded.player_name,body=excluded.body,captain_name=excluded.captain_name,published_at=clock_timestamp()
 where lineup_instructions.body is distinct from excluded.body or lineup_instructions.recipient_user_id is distinct from excluded.recipient_user_id;
 for instruction in select * from public.lineup_instructions where call_up_id=c.id and recipient_user_id is not null loop
  event_id:=null;
  insert into public.push_events(club_id,call_up_id,event_key,kind,club_name_snapshot,actor_user_id,recipient_user_id,lineup_instruction_id)
  values(c.club_id,c.id,'lineup:instruction:'||instruction.id::text,'lineup_instruction',club_name,auth.uid(),instruction.recipient_user_id,instruction.id)
  on conflict(club_id,event_key) do nothing returning id into event_id;
  if event_id is not null then
   insert into public.push_deliveries(event_id,club_id,device_id,user_id,token_snapshot,can_vote)
   select event_id,c.club_id,pd.device_id,pd.user_id,pd.expo_push_token,false from public.push_devices pd
   where pd.user_id=instruction.recipient_user_id and pd.is_active and pd.expo_push_token is not null;
  end if;
 end loop;
 delete from private.lineup_edit_leases where draft_id=d.id and token=p_token;
 return public.read_lineup_workspace(c.id);
end;
$$;

revoke all on function private.lock_lineup_editor(uuid),private.require_lineup_lease(uuid,uuid),private.validate_workspace_picks(public.call_ups,jsonb)
 from public,anon,authenticated,service_role;
revoke all on function public.read_lineup_workspace(uuid),public.edit_lineup_workspace(uuid,uuid,uuid,jsonb),public.release_lineup_workspace(uuid,uuid),
 public.autosave_lineup_workspace(uuid,uuid,uuid,integer,jsonb,jsonb),public.vote_lineup_workspace(uuid,uuid,boolean),
 public.publish_lineup_workspace(uuid,uuid,uuid,integer,integer,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.read_lineup_workspace(uuid),public.edit_lineup_workspace(uuid,uuid,uuid,jsonb),public.release_lineup_workspace(uuid,uuid),
 public.autosave_lineup_workspace(uuid,uuid,uuid,integer,jsonb,jsonb),public.vote_lineup_workspace(uuid,uuid,boolean),
 public.publish_lineup_workspace(uuid,uuid,uuid,integer,integer,uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
