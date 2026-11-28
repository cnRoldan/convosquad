begin;
create table public.club_ea_links (
  club_id uuid primary key references public.clubs(id) on delete cascade,
  ea_club_id text not null check(ea_club_id ~ '^[1-9][0-9]{0,19}$'),
  ea_name text not null check(length(btrim(ea_name)) between 1 and 100),
  platform text not null check(platform='common-gen5'),
  linked_by uuid references auth.users(id) on delete set null,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.club_ea_links enable row level security;
revoke all on public.club_ea_links from public,anon,authenticated;
grant select on public.club_ea_links to authenticated;
create policy club_ea_link_members on public.club_ea_links for select to authenticated using(private.is_member(club_id));

create function public.read_club_ea_link(p_club_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_user();
  if not private.is_member(p_club_id) then raise exception 'Not authorized' using errcode='42501'; end if;
  return (select to_jsonb(l) from public.club_ea_links l where l.club_id=p_club_id);
end;
$$;
create function public.link_club_ea(p_club_id uuid,p_ea_club_id text,p_ea_name text,p_platform text,p_expected_ea_id text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old_link public.club_ea_links; saved public.club_ea_links;
begin
  perform private.require_admin(p_club_id);
  if p_ea_club_id is null or p_ea_club_id !~ '^[1-9][0-9]{0,19}$' or p_ea_name is null
    or length(btrim(p_ea_name)) not between 1 and 100 or p_platform is distinct from 'common-gen5' then
    raise exception 'Invalid EA club' using errcode='22023';
  end if;
  -- Serialize initial links and changes even when the link row does not exist yet.
  perform 1 from public.clubs where id=p_club_id for update;
  select * into old_link from public.club_ea_links where club_id=p_club_id;
  if old_link.ea_club_id is distinct from p_expected_ea_id then
    raise exception 'Club link changed; reload' using errcode='P4201';
  end if;
  insert into public.club_ea_links(club_id,ea_club_id,ea_name,platform,linked_by)
  values(p_club_id,p_ea_club_id,btrim(p_ea_name),p_platform,auth.uid())
  on conflict(club_id) do update set ea_club_id=excluded.ea_club_id,ea_name=excluded.ea_name,
    platform=excluded.platform,linked_by=excluded.linked_by,updated_at=now(),
    linked_at=case when public.club_ea_links.ea_club_id=excluded.ea_club_id and public.club_ea_links.platform=excluded.platform
      then public.club_ea_links.linked_at else now() end
  returning * into saved;
  return to_jsonb(saved);
end;
$$;
revoke all on function public.read_club_ea_link(uuid),public.link_club_ea(uuid,text,text,text,text) from public,anon;
grant execute on function public.read_club_ea_link(uuid),public.link_club_ea(uuid,text,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
