begin;
-- Quarantine verified final data with a different archived score and unreliable
-- archive player totals. Existing app readers do not access this private table.
create table if not exists private.reviewed_match_video_conflicts (
  match_row_id uuid not null references private.ea_history_matches(id) on delete cascade,
  stage text not null check (stage='full_time'),
  provider text not null check (provider in ('youtube','twitch')),
  video_id text not null,
  catalog_version smallint not null default 1 check (catalog_version=1),
  evidence jsonb not null check (jsonb_typeof(evidence)='object' and evidence->'scoreConflict'='true'::jsonb),
  reviewed_at timestamptz not null default now(),
  primary key (match_row_id, stage, provider, video_id)
);
alter table private.reviewed_match_video_conflicts enable row level security;
revoke all on private.reviewed_match_video_conflicts from public,anon,authenticated,service_role;
create or replace function public.read_chronicle_reviewed_video(p_token uuid)
returns jsonb language sql stable security definer set search_path='' as $$
with target as materialized (
  select c.club_id,ms.ids
  from private.chronicle_ai_jobs j
  join public.call_ups c on c.id=j.call_id
  cross join lateral private.chronicle_ai_matchset(c.club_id,c.id) ms
  where j.token=p_token and j.state='claimed' and j.revision=ms.revision
    and c.club_id='48cd1cb9-52e7-4486-aa75-15479d2c407f'::uuid
    and c.status in ('open','closed') and private.has_club_premium(c.club_id)
), fixtures as (
  select m.id,m.match_id,m.played_at, o.data->'details'->>'name' as rival,
    private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals')) as gf,
    private.ea_stat_number(coalesce(o.data->>'score',o.data->>'goals')) as ga
  from target t join private.ea_countable_matches m on m.id=any(t.ids) and m.club_id=t.club_id
  cross join lateral (
    select value as data from pg_catalog.jsonb_each(case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end)
    where key<>m.ea_club_id and (select count(*)=2 from pg_catalog.jsonb_object_keys(
      case when jsonb_typeof(m.payload->'clubs')='object' then m.payload->'clubs' else '{}'::jsonb end))
  ) o
  where m.match_type='friendlyMatch' and m.payload->'clubs' ? m.ea_club_id
), rows as (
  select f.match_id id,f.id match_row_id,f.played_at at,v.stage,v.catalog_version,v.evidence,
    count(*) over (partition by f.id,v.stage) as source_count
  from fixtures f join (
    select match_row_id,stage,catalog_version,evidence from private.reviewed_match_video_stats
    union all
    select match_row_id,stage,catalog_version,evidence from private.reviewed_match_video_conflicts
  ) v on v.match_row_id=f.id
  where v.catalog_version=1
    and f.gf=trunc(f.gf) and f.ga=trunc(f.ga) and f.gf between 0 and 99 and f.ga between 0 and 99
    and case when v.stage='full_time' then v.evidence->'score'=jsonb_build_array(f.gf,f.ga)
      when v.stage='half_time' then
        private.ea_stat_number(v.evidence->'score'->>0) between 0 and f.gf
        and private.ea_stat_number(v.evidence->'score'->>1) between 0 and f.ga
      else false end
)
select coalesce(jsonb_agg(to_jsonb(d) order by d.at,d.id,d.stage='full_time' desc),'[]'::jsonb)
from (
  select id,match_row_id,at,stage,catalog_version,evidence from rows where source_count<=3
  union all
  -- The team's OCR worker writes structured evidence to a different reviewed
  -- table. Project it only for claimed, exact archive fixtures. A half-time
  -- cut without an independently observed score retains a null score.
  select f.match_id, f.id, f.played_at, t.stage, 1::smallint,
    jsonb_build_object('source_kind','team_ocr','rival',f.rival,
      'score',case when t.stage='full_time' then jsonb_build_array(f.gf,f.ga) else 'null'::jsonb end,
      'team',t.metrics,'players','[]'::jsonb)
  from fixtures f join private.ea_history_team_video_evidence t on t.match_row_id=f.id
  where f.rival is not null and f.gf=trunc(f.gf) and f.ga=trunc(f.ga)
    and f.gf between 0 and 99 and f.ga between 0 and 99
) d
$$;
revoke all on function public.read_chronicle_reviewed_video(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_chronicle_reviewed_video(uuid) to service_role;
commit;
