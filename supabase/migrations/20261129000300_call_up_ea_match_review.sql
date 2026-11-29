begin;

create table private.call_up_ea_reviews (
  call_up_id uuid primary key references public.call_ups(id) on delete cascade,
  revision uuid not null,
  reviewed_at timestamptz not null default now()
);
create table private.call_up_ea_matches (
  match_id uuid primary key references private.ea_history_matches(id) on delete cascade,
  call_up_id uuid not null references private.call_up_ea_reviews(call_up_id) on delete cascade
);
create index call_up_ea_matches_call on private.call_up_ea_matches(call_up_id);
create index ea_history_matches_club_played_at on private.ea_history_matches(club_id,played_at desc);
revoke all on private.call_up_ea_reviews,private.call_up_ea_matches from public,anon,authenticated,service_role;

-- Both entry points use the same rule, based on saved instants rather than
-- local calendar days. The extra hour on either side is for captain review only.
create function private.call_up_ea_candidates(p_club_id uuid,p_call_up_id uuid)
returns table(id uuid,played_at timestamptz,match_type text,suggested boolean,selected boolean,
              opponent text,goals_for numeric,goals_against numeric)
language sql stable set search_path='' as $$
  select m.id,m.played_at,m.match_type,
         m.played_at>=c.starts_at and m.played_at<c.ends_at,l.call_up_id is not null,
         coalesce(nullif(o.data#>>'{details,name}',''),nullif(o.data->>'name','')),
         private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals')),
         private.ea_stat_number(coalesce(o.data->>'score',o.data->>'goals'))
  from public.call_ups c
  cross join lateral (
    select near.id from private.ea_history_matches near
      where near.club_id=c.club_id and near.played_at>=c.starts_at-interval '1 hour'
        and near.played_at<c.ends_at+interval '1 hour' and near.played_at<=now()
    union
    select saved.match_id from private.call_up_ea_matches saved where saved.call_up_id=c.id
  ) relevant
  join private.ea_history_matches m on m.id=relevant.id and m.club_id=c.club_id
  join private.ea_history_periods p on p.id=m.period_id and p.club_id=c.club_id
    and m.played_at>=date_trunc('second',p.began_at) and (p.ended_at is null or m.played_at<p.ended_at)
  left join private.call_up_ea_matches l on l.match_id=m.id
  left join lateral (select x.value as data from jsonb_each(
    case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end
  ) x where x.key<>m.ea_club_id order by x.key limit 1) o on true
  where c.id=p_call_up_id and c.club_id=p_club_id
    and coalesce(l.call_up_id,c.id)=c.id
$$;
revoke all on function private.call_up_ea_candidates(uuid,uuid) from public,anon,authenticated,service_role;

create function public.read_call_up_ea_review(p_club_id uuid,p_call_up_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c public.call_ups; v_revision uuid;
begin
  perform private.require_admin(p_club_id);
  select * into c from public.call_ups where id=p_call_up_id and club_id=p_club_id;
  if not found or c.status not in ('open','closed') or c.ends_at>now() then
    raise exception 'Call-up is not available for match review' using errcode='22023';
  end if;
  select revision into v_revision from private.call_up_ea_reviews where call_up_id=c.id;
  return jsonb_build_object('revision',v_revision,'matches',coalesce((
    select jsonb_agg(to_jsonb(x) order by x.played_at,x.id) from
      (select * from private.call_up_ea_candidates(p_club_id,p_call_up_id)
       order by selected desc,suggested desc,played_at,id limit 64) x
  ),'[]'::jsonb),
  'truncated',(select count(*)>64 from private.call_up_ea_candidates(p_club_id,p_call_up_id)),
  'hasCoverage',exists(
    select 1 from private.ea_history_periods p where p.club_id=p_club_id
      and p.began_at<c.ends_at and (p.ended_at is null or p.ended_at>c.starts_at)
  ));
end;
$$;
revoke all on function public.read_call_up_ea_review(uuid,uuid) from public,anon,authenticated;
grant execute on function public.read_call_up_ea_review(uuid,uuid) to authenticated;

create function public.save_call_up_ea_review(
  p_club_id uuid,p_call_up_id uuid,p_match_ids uuid[],p_expected_revision uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.call_ups; v_revision uuid;
begin
  perform private.require_admin(p_club_id);
  perform 1 from public.clubs where id=p_club_id for update;
  perform private.require_admin(p_club_id);
  select * into c from public.call_ups where id=p_call_up_id and club_id=p_club_id for update;
  if not found or c.status not in ('open','closed') or c.ends_at>now() then
    raise exception 'Call-up is not available for match review' using errcode='22023';
  end if;
  select revision into v_revision from private.call_up_ea_reviews where call_up_id=c.id;
  if v_revision is distinct from p_expected_revision then
    raise exception 'The match review has changed' using errcode='P0060';
  end if;
  if p_match_ids is null or cardinality(p_match_ids)>64 or
    (select count(*) from private.call_up_ea_candidates(p_club_id,p_call_up_id) m where m.id=any(p_match_ids))<>cardinality(p_match_ids) then
    raise exception 'One or more EA matches are no longer available' using errcode='P0061';
  end if;
  insert into private.call_up_ea_reviews(call_up_id,revision) values(c.id,pg_catalog.gen_random_uuid())
    on conflict(call_up_id) do update set revision=excluded.revision,reviewed_at=now();
  delete from private.call_up_ea_matches where call_up_id=c.id;
  insert into private.call_up_ea_matches(match_id,call_up_id) select distinct unnest(p_match_ids),c.id;
  return public.read_call_up_ea_review(p_club_id,p_call_up_id);
end;
$$;
revoke all on function public.save_call_up_ea_review(uuid,uuid,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.save_call_up_ea_review(uuid,uuid,uuid[],uuid) to authenticated;
notify pgrst,'reload schema';
commit;
