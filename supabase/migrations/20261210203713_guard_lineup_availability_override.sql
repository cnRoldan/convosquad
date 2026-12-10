begin;

-- Older client versions reconcile a negative vote away and do not send this
-- field at all. Reject destructive replacements, but allow a current editor
-- to remove the override explicitly by saving an empty array.
create function private.guard_lineup_availability_override()
returns trigger language plpgsql set search_path='' as $$
begin
  if jsonb_typeof(old.document->'availabilityOverrideIds')='array'
    and old.document->'availabilityOverrideIds'<>'[]'::jsonb
    and jsonb_typeof(new.document->'availabilityOverrideIds') is distinct from 'array' then
    raise exception 'Open this draft in an updated editor to keep or change manual availability picks' using errcode='P0063';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_lineup_availability_override() from public,anon,authenticated,service_role;

create trigger guard_lineup_availability_override
before update of document on public.call_up_lineup_drafts
for each row execute function private.guard_lineup_availability_override();

commit;
