
create or replace function public.app_docs_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  f text;
  uid text := public.app_uid();
  p text[] := string_to_array(new.path, '/');
begin
  new.parent := array_to_string(p[1:array_length(p,1)-1], '/');
  new.doc_id := p[array_length(p,1)];
  new.root := p[1];
  new.root_id := coalesce(p[2], '');
  new.updated_at := now();
  if auth.uid() is not null and not public.app_is_admin() then
    if p[1] = 'users' and array_length(p,1) = 2 then
      -- Protected account fields can only be changed by admins / the server: keep stored values
      foreach f in array array['role','isAdmin','isSuperAdmin','subscriptionPlan','subscriptionStatus','subscriptionExpiresAt','subscriptionStartedAt','isCancelled','blocked','isBlocked'] loop
        if tg_op = 'UPDATE' then
          if old.data ? f then new.data := jsonb_set(new.data, array[f], old.data->f);
          else new.data := new.data - f; end if;
        elsif f in ('role','isAdmin','isSuperAdmin') then
          new.data := new.data - f;
        end if;
      end loop;
      if tg_op = 'INSERT' then
        if coalesce(new.data->>'subscriptionStatus','') not in ('', 'inactive','trial','expired','none','unsubscribed') then
          new.data := new.data - 'subscriptionStatus';
        end if;
        if coalesce(new.data->>'subscriptionPlan','') not in ('', 'none','free','teste','trial') then
          new.data := new.data - 'subscriptionPlan';
        end if;
      end if;
      foreach f in array array['firebaseUid','uid'] loop
        if (new.data ? f) and new.data->>f <> uid then
          if tg_op = 'UPDATE' and (old.data ? f) then new.data := jsonb_set(new.data, array[f], old.data->f);
          else new.data := new.data - f; end if;
        end if;
      end loop;
    end if;
    if tg_op = 'UPDATE' and (old.data ? 'ownerUid') and (new.data->'ownerUid') is distinct from (old.data->'ownerUid') then
      new.data := jsonb_set(new.data, array['ownerUid'], old.data->'ownerUid');
    end if;
  end if;
  return new;
end $$;
