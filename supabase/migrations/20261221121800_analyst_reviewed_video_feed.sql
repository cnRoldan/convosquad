begin;
create function public.list_analyst_reviewed_video(p_club_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_admin(p_club_id);
  if p_club_id is distinct from '48cd1cb9-52e7-4486-aa75-15479d2c407f'::uuid then
    raise exception 'Analyst pilot unavailable for this club' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(d) order by d.at,d.id,d.stage='full_time' desc,d.video_id)
    from (
      select m.match_id id,m.played_at at,v.stage,v.provider,v.video_id,v.evidence
      from private.ea_history_matches m join private.reviewed_match_video_stats v on v.match_row_id=m.id
      where m.club_id=p_club_id and m.exclusion_reason is null
      order by m.played_at desc,m.match_id,v.stage='full_time' desc,v.video_id
      limit 40
    ) d
  ),'[]'::jsonb);
end;
$$;
revoke all on function public.list_analyst_reviewed_video(uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_analyst_reviewed_video(uuid) to authenticated;
commit;
