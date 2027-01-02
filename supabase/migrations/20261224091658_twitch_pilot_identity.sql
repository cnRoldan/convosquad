begin;
-- Identity only. No user access/refresh tokens or footage permission stored.
create table private.twitch_link_intents (
 state uuid primary key default gen_random_uuid(),
 club_id uuid not null,
 player_id uuid not null,
 user_id uuid not null references public.profiles(id) on delete cascade,
 expires_at timestamptz not null default (clock_timestamp() + interval '10 minutes'),
 claimed_at timestamptz,
 unique(club_id,user_id),
 foreign key(club_id,player_id) references public.players(club_id,id) on delete cascade
);
create table private.twitch_channel_links (
 club_id uuid not null,
 player_id uuid not null,
 user_id uuid not null references public.profiles(id) on delete cascade,
 twitch_user_id text not null check(twitch_user_id ~ '^[0-9]{1,30}$'),
 twitch_login text not null check(twitch_login ~ '^[a-z0-9_]{1,25}$'),
 linked_at timestamptz not null default clock_timestamp(),
 primary key(club_id,player_id),
 unique(club_id,twitch_user_id),
 foreign key(club_id,player_id) references public.players(club_id,id) on delete cascade
);
alter table private.twitch_channel_links enable row level security;
alter table private.twitch_link_intents enable row level security;
revoke all on private.twitch_channel_links,private.twitch_link_intents from public,anon,authenticated,service_role;

-- Called solely by authenticated edge worker, after validating Supabase JWT.
-- Never use an actor or association supplied by the frontend directly.
create function private.twitch_active_captain_player(p_club uuid,p_user uuid)
returns uuid language sql stable set search_path='' as $$
 select p.id from public.players p join public.club_members m
 on m.club_id=p.club_id and m.user_id=p.user_id
 where p.club_id=p_club and p.user_id=p_user and p.is_active
 and m.is_active and m.role='admin';
$$;
revoke all on function private.twitch_active_captain_player(uuid,uuid) from public,anon,authenticated,service_role;

create function public.begin_twitch_identity_link(p_club uuid,p_user uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare player uuid:=private.twitch_active_captain_player(p_club,p_user); result uuid;
begin
 if player is null then raise exception 'Not authorized' using errcode='42501'; end if;
 -- Reissuing rotates the nonce; expired or previous callback may not finish.
 insert into private.twitch_link_intents(club_id,player_id,user_id)
 values(p_club,player,p_user)
 on conflict (club_id,user_id) do update set state=gen_random_uuid(),
 player_id=excluded.player_id,expires_at=clock_timestamp()+interval '10 minutes',claimed_at=null
 returning state into result;
 return result;
end;
$$;
create function public.claim_twitch_identity_link(p_state uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare link private.twitch_link_intents;
begin
 update private.twitch_link_intents
 set claimed_at=clock_timestamp()
 where state=p_state and claimed_at is null and expires_at>clock_timestamp()
 returning * into link;
 if not found or private.twitch_active_captain_player(link.club_id,link.user_id) is distinct from link.player_id then
  return null;
 end if;
 return jsonb_build_object('club_id',link.club_id);
end;
$$;
create function public.finish_twitch_identity_link(p_state uuid,p_twitch_id text,p_login text)
returns boolean language plpgsql security definer set search_path='' as $$
declare link private.twitch_link_intents;
begin
 delete from private.twitch_link_intents where state=p_state and claimed_at is not null
 and expires_at>clock_timestamp() returning * into link;
 if not found or private.twitch_active_captain_player(link.club_id,link.user_id) is distinct from link.player_id then
  return false;
 end if;
 insert into private.twitch_channel_links(club_id,player_id,user_id,twitch_user_id,twitch_login)
 values(link.club_id,link.player_id,link.user_id,p_twitch_id,p_login)
 on conflict(club_id,player_id) do update set user_id=excluded.user_id,
 twitch_user_id=excluded.twitch_user_id,twitch_login=excluded.twitch_login,linked_at=clock_timestamp();
 return true;
end;
$$;

create function public.read_twitch_identity_links(p_club uuid,p_user uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists (select 1 from public.club_members m where m.club_id=p_club and m.user_id=p_user and m.is_active)
 then raise exception 'Not authorized' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('twitch_login',l.twitch_login,
 'player_name',p.ea_id,'mine',l.user_id=p_user) order by p.ea_id)
 from private.twitch_channel_links l join public.players p on p.club_id=l.club_id and p.id=l.player_id
 where l.club_id=p_club and private.twitch_active_captain_player(l.club_id,l.user_id)=l.player_id),'[]'::jsonb);
end;
$$;
create function public.unlink_twitch_identity(p_club uuid,p_user uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare deleted boolean;
begin
 -- A former captain may revoke their own previous link, even when inactive.
 delete from private.twitch_link_intents where club_id=p_club and user_id=p_user;
 delete from private.twitch_channel_links where club_id=p_club and user_id=p_user;
 deleted:=found;
 return deleted;
end;
$$;
revoke all on function public.begin_twitch_identity_link(uuid,uuid),
 public.claim_twitch_identity_link(uuid),public.finish_twitch_identity_link(uuid,text,text),
 public.read_twitch_identity_links(uuid,uuid),public.unlink_twitch_identity(uuid,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.begin_twitch_identity_link(uuid,uuid),
 public.claim_twitch_identity_link(uuid),public.finish_twitch_identity_link(uuid,text,text),
 public.read_twitch_identity_links(uuid,uuid),public.unlink_twitch_identity(uuid,uuid)
 to service_role;
notify pgrst,'reload schema';
commit;
