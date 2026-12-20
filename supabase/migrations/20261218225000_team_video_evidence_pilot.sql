begin;
-- Only reviewed evidence reaches this dataset. Player and channel credentials
-- are deliberately excluded. Supabase source IDs are opaque and not video URLs.
create table private.ea_history_team_video_evidence (
 match_row_id uuid not null references private.ea_history_matches(id) on delete cascade,
 stage text not null check(stage in ('half_time','full_time')),
 source_id text not null check(source_id ~ '^[A-Za-z0-9:_-]{1,120}$'),
 club_side text not null check(club_side in ('left','right')),
 metrics jsonb not null check(jsonb_typeof(metrics)='object' and octet_length(metrics::text)<=20000),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(match_row_id,stage)
);
alter table private.ea_history_team_video_evidence enable row level security;
revoke all on private.ea_history_team_video_evidence from public,anon,authenticated,service_role;

create function public.record_reviewed_team_video_evidence(
 p_club_id uuid,p_match_row_id uuid,p_stage text,p_source_id text,p_club_side text,p_metrics jsonb
) returns boolean language plpgsql security definer set search_path='' as $$
declare item record; side text; n numeric;
begin
 if not exists(select 1 from private.ea_history_matches m where m.id=p_match_row_id and m.club_id=p_club_id) then
  raise exception 'Unmatched club and match' using errcode='22023';
 end if;
 if jsonb_typeof(p_metrics) is distinct from 'object' or p_metrics='{}' or octet_length(p_metrics::text)>20000 then
  raise exception 'Invalid metrics' using errcode='22023';
 end if;
 for item in select key,value from jsonb_each(p_metrics) loop
  if item.key not in (
   'possession_pct','possession_recovery_seconds','shots','xg','passes_attempted',
   'tackles_attempted','tackles_won_summary','interceptions','saves','breaks_through','breaks_wide','breaks_over',
   'shots_on_target','shots_off_target','shots_blocked','shots_in_box','shots_outside_box','headers',
   'passes_completed','passes_intercepted_by_opponent','key_passes','line_breaking_passes','through_passes','crosses','first_touch_passes',
   'normal_tackles','normal_tackles_won','aggressive_tackles','aggressive_tackles_won','blocks','clearances',
   'offensive_duels_won','defensive_duels_won','aerial_duels_won','duels_lost','yellow_cards','red_cards','fouls'
  ) or jsonb_typeof(item.value) is distinct from 'object'
    or (item.value - 'team' - 'opponent' - 'second' - 'panel') <> '{}'::jsonb
    or jsonb_typeof(item.value->'second') is distinct from 'number'
    or (item.value->>'second')::numeric not between 0 and 86400
    or (item.value->>'panel') is null
    or (item.value->>'panel') not in ('summary','shots','passing','defense')
   then raise exception 'Invalid team evidence field' using errcode='22023';
  end if;
  foreach side in array array['team','opponent'] loop
   if jsonb_typeof(item.value->side) is distinct from 'number' then raise exception 'Missing value' using errcode='22023'; end if;
   n := (item.value->>side)::numeric;
   if n<0 or n>10000 or (item.key='possession_pct' and n>100)
    or (item.key='xg' and n>40)
    or (item.key not in ('xg','possession_recovery_seconds') and n<>trunc(n))
    then raise exception 'Invalid value' using errcode='22023';
   end if;
  end loop;
  if item.key='possession_pct' and (item.value->>'team')::numeric+(item.value->>'opponent')::numeric<>100
   then raise exception 'Invalid possession split' using errcode='22023'; end if;
 end loop;
 insert into private.ea_history_team_video_evidence(match_row_id,stage,source_id,club_side,metrics)
 values(p_match_row_id,p_stage,p_source_id,p_club_side,p_metrics)
 on conflict(match_row_id,stage) do nothing;
 if found then return true; end if;
 -- A reviewed take is authoritative for this pilot. A second fragment must
 -- not replace verified metrics or relabel their source. Exact retries are safe.
 if exists(select 1 from private.ea_history_team_video_evidence e
   where e.match_row_id=p_match_row_id and e.stage=p_stage
     and (e.source_id,e.club_side,e.metrics)=(p_source_id,p_club_side,p_metrics))
 then return false; end if;
 raise exception 'Different reviewed evidence already exists for this match and stage'
   using errcode='23505';
end;
$$;

create function public.read_team_video_analytics(
 p_club_id uuid,p_stage text,p_match_type text,p_from timestamptz,p_until timestamptz,
 p_limit integer default 30
) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_admin(p_club_id);
 if p_stage is null or p_stage not in ('half_time','full_time')
  or p_match_type is null or p_match_type not in ('friendlyMatch','leagueMatch','playoffMatch')
  or p_from is null or p_until is null or p_until<=p_from or p_until-p_from>interval '94 days'
  or p_limit is null or p_limit not between 1 and 100
  then raise exception 'Invalid analytics scope' using errcode='22023';
 end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.played_at desc,x.match_row_id) from (
  select m.id match_row_id,m.match_type,m.played_at,e.stage,e.source_id,e.metrics
   from private.ea_history_matches m join private.ea_history_team_video_evidence e on e.match_row_id=m.id
   where m.club_id=p_club_id and m.match_type=p_match_type and e.stage=p_stage
     and m.played_at>=p_from and m.played_at<p_until
   order by m.played_at desc,m.id limit p_limit
 ) x),'[]'::jsonb);
end;
$$;

revoke all on function public.record_reviewed_team_video_evidence(uuid,uuid,text,text,text,jsonb),
 public.read_team_video_analytics(uuid,text,text,timestamptz,timestamptz,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.record_reviewed_team_video_evidence(uuid,uuid,text,text,text,jsonb) to service_role;
grant execute on function public.read_team_video_analytics(uuid,text,text,timestamptz,timestamptz,integer) to authenticated;
notify pgrst,'reload schema';
commit;
