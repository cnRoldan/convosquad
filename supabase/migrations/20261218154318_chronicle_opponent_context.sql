-- Optional verified imports. No scraping, client access or backfilled Elo
-- presented as contemporaneous. observed_at is the original source snapshot.
create table private.chronicle_tracker_elo (
  ea_club_id text not null check (ea_club_id ~ '^[1-9][0-9]{0,19}$'),
  platform text not null check (platform = 'common-gen5'),
  observed_at timestamptz not null check (isfinite(observed_at)),
  tracker_team_id bigint not null check (tracker_team_id > 0),
  elo integer not null check (elo between 1 and 9999),
  primary key (platform,ea_club_id,observed_at)
);
alter table private.chronicle_tracker_elo enable row level security;
revoke all on private.chronicle_tracker_elo from public, anon, authenticated;
grant select,insert,update on private.chronicle_tracker_elo to service_role;

-- Read only the same locked/reviewed matchset as the claimed chronicle.
create function public.read_chronicle_opponents(p_token uuid)
returns jsonb language sql stable security definer set search_path to ''
as $$
with target as materialized (
  select c.club_id, ms.ids
  from private.chronicle_ai_jobs j
  join public.call_ups c on c.id=j.call_id
  cross join lateral private.chronicle_ai_matchset(c.club_id,c.id) ms
  where j.token=p_token and j.state='claimed' and j.revision=ms.revision
    and c.status in ('open','closed') and private.has_club_premium(c.club_id)
), fixtures as (
  select m.id,m.platform,m.ea_club_id,m.played_at,
    o.key as rival_id,left(trim(o.value#>>'{details,name}'),100) as rival_name,
    private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals')) as gf,
    private.ea_stat_number(coalesce(o.value->>'score',o.value->>'goals')) as ga
  from target t join private.ea_countable_matches m on m.id=any(t.ids) and m.club_id=t.club_id
  cross join lateral pg_catalog.jsonb_each(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end) o
  where m.match_type='friendlyMatch' and m.platform='common-gen5'
    and m.payload->'clubs' ? m.ea_club_id
    and o.key<>m.ea_club_id and o.key ~ '^[1-9][0-9]{0,19}$'
    and (select count(*)=2 from pg_catalog.jsonb_object_keys(
      case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end))
)
select coalesce(jsonb_agg(jsonb_build_object(
  'eaId',f.rival_id,'name',f.rival_name,'playedAt',f.played_at,'gf',f.gf,'ga',f.ga,
  'elo',case when r.elo is not null then jsonb_build_object('value',r.elo,'observedAt',r.observed_at,'ours',ours.elo) end
) order by f.played_at,f.id),'[]'::jsonb)
from (
  select * from fixtures
  where gf between 0 and 99 and ga between 0 and 99 and gf=trunc(gf) and ga=trunc(ga)
    and rival_name is not null and rival_name not in ('','-')
  order by played_at,id limit 6
) f
left join lateral (
  select e.elo,e.observed_at
  from private.chronicle_tracker_elo e
  where e.platform=f.platform and e.ea_club_id=f.rival_id
    and e.observed_at between f.played_at-interval '14 days' and f.played_at
  order by e.observed_at desc limit 1
) r on true
left join lateral (
  select e.elo
  from private.chronicle_tracker_elo e
  where e.platform=f.platform and e.ea_club_id=f.ea_club_id
    and e.observed_at between date_trunc('day',r.observed_at,'UTC') and f.played_at
    and e.observed_at < date_trunc('day',r.observed_at,'UTC')+interval '24 hours'
  order by e.observed_at desc limit 1
) ours on true
$$;
revoke all on function public.read_chronicle_opponents(uuid) from public, anon, authenticated;
grant execute on function public.read_chronicle_opponents(uuid) to service_role;
