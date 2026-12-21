-- Additive, review-only. Never overwrites EA match history or player profiles.
begin;
create table private.reviewed_match_video_stats (
  match_row_id uuid not null references private.ea_history_matches(id) on delete cascade,
  stage text not null check (stage in ('half_time','full_time')),
  provider text not null check (provider in ('youtube','twitch')),
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  catalog_version smallint not null default 1 check (catalog_version > 0),
  evidence jsonb not null check (
    jsonb_typeof(evidence) = 'object'
    and evidence ?& array['team','players','score','rival','round','leg']
    and jsonb_typeof(evidence->'team') = 'object'
    and jsonb_typeof(evidence->'players') = 'array'
    and jsonb_array_length(evidence->'players') between 0 and 22
    and octet_length(evidence::text) <= 80000
  ),
  reviewed_at timestamptz not null default now(),
  primary key (match_row_id, stage, provider, video_id)
);
alter table private.reviewed_match_video_stats enable row level security;
revoke all on private.reviewed_match_video_stats from public, anon, authenticated, service_role;
-- Exact archive association, not fuzzy names or matching timestamps.
create function public.read_reviewed_match_video_stats(p_club_id uuid,p_ea_match_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_admin(p_club_id);
  if p_ea_match_id is null or p_ea_match_id !~ '^[0-9]{1,30}$' then
    raise exception 'Invalid EA match ID' using errcode='22023';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(d) order by d.stage='full_time' desc,d.provider,d.video_id)
    from (
      select v.stage,v.provider,v.video_id,v.catalog_version,v.evidence
      from private.ea_history_matches m join private.reviewed_match_video_stats v on v.match_row_id=m.id
      where m.club_id=p_club_id and m.match_id=p_ea_match_id
      order by v.stage='full_time' desc,v.provider,v.video_id limit 20
    ) d
  ),'[]'::jsonb);
end;
$$;
revoke all on function public.read_reviewed_match_video_stats(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.read_reviewed_match_video_stats(uuid,text) to authenticated;
commit;
