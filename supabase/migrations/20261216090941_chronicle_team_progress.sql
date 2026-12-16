-- Read canonical team scores only for a currently claimed worker job.
-- Keep the existing job evidence hash and archive intact.
create or replace function public.read_chronicle_team_progress(p_token uuid)
returns jsonb language sql stable security definer set search_path to ''
as $$
with target as materialized (
  select c.id,c.club_id,c.starts_at,ms.ids
  from private.chronicle_ai_jobs j
  join public.call_ups c on c.id=j.call_id
  cross join lateral private.chronicle_ai_matchset(c.club_id,c.id) ms
  where j.token=p_token and j.state='claimed' and j.revision=ms.revision
    and c.status in ('open','closed') and private.has_club_premium(c.club_id)
), current_matches as materialized (
  select m.id,m.ea_club_id,m.platform,m.match_type,m.payload
  from target t join private.ea_countable_matches m on m.id=any(t.ids) and m.club_id=t.club_id
  where m.match_type in ('friendlyMatch','leagueMatch','playoffMatch')
), scopes as (
  select ea_club_id,platform,match_type from current_matches
  group by 1,2,3
  order by case match_type when 'friendlyMatch' then 0 when 'leagueMatch' then 1 else 2 end,
    count(*) desc,ea_club_id,platform
  limit 1
), past_calls as materialized (
  select c.id,c.starts_at,c.local_date
  from target t join public.call_ups c on c.club_id=t.club_id
  where c.status in ('open','closed') and c.ends_at<=t.starts_at and c.starts_at<t.starts_at
    and c.starts_at>t.starts_at-interval '60 days'
  order by c.starts_at desc,c.id desc limit 15
), games as (
  select t.id as call_id,t.starts_at,null::date as ref_date,m.ea_club_id,m.match_type,m.payload,true as is_current
  from target t cross join current_matches m join scopes s using (ea_club_id,platform,match_type)
  union all
  select p.id,p.starts_at,p.local_date,m.ea_club_id,m.match_type,m.payload,false
  from target t cross join past_calls p cross join lateral private.chronicle_ai_matchset(t.club_id,p.id) ms
  join private.ea_countable_matches m on m.id=any(ms.ids) and m.club_id=t.club_id
    and m.played_at<t.starts_at and not (m.id=any(t.ids))
  join scopes s using (ea_club_id,platform,match_type)
), raw_scores as (
  select g.*,
    private.ea_stat_number(coalesce(g.payload->'clubs'->g.ea_club_id->>'score',g.payload->'clubs'->g.ea_club_id->>'goals')) as gf,
    private.ea_stat_number(coalesce(o.data->>'score',o.data->>'goals')) as ga
  from games g
  left join lateral (
    select value as data from pg_catalog.jsonb_each(case when jsonb_typeof(g.payload->'clubs')='object' then g.payload->'clubs' else '{}'::jsonb end)
    where key<>g.ea_club_id and (select count(*)=2 from pg_catalog.jsonb_object_keys(
      case when jsonb_typeof(g.payload->'clubs')='object' then g.payload->'clubs' else '{}'::jsonb end))
  ) o on true
), results as (
  select call_id, starts_at, ref_date, is_current, match_type, count(*) as games,
    count(*) filter(where gf>ga) as wins,count(*) filter(where gf=ga) as draws,count(*) filter(where gf<ga) as losses,
    sum(gf) as gf,sum(ga) as ga
  from raw_scores group by 1,2,3,4,5
  having bool_and(coalesce(gf=trunc(gf) and ga=trunc(ga) and gf between 0 and 99 and ga between 0 and 99,false))
), summaries as (
  select *,jsonb_build_object('date',ref_date,'games',games,'wins',wins,'draws',draws,'losses',losses,'gf',gf,'ga',ga) as metrics
  from results
)
select jsonb_build_object('scope',cur.match_type,'current',cur.metrics,'previous',
  (select prev.metrics from summaries prev where not prev.is_current order by prev.starts_at desc,prev.call_id desc limit 1))
from summaries cur where cur.is_current
$$;
revoke all on function public.read_chronicle_team_progress(uuid) from public, anon, authenticated;
grant execute on function public.read_chronicle_team_progress(uuid) to service_role;
