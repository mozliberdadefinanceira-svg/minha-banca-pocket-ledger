CREATE OR REPLACE FUNCTION public.app_docs_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  f text;
  uid text := public.app_uid();
  p text[] := string_to_array(new.path, '/');
  caller_phone text := '';
  doc_phone text := '';
begin
  new.parent := array_to_string(p[1:array_length(p,1)-1], '/');
  new.doc_id := p[array_length(p,1)];
  new.root := p[1];
  new.root_id := coalesce(p[2], '');
  new.updated_at := now();
  if auth.uid() is not null and not public.app_is_admin() then
    -- Demo shop data is local-only and must never be stored in the cloud
    if coalesce(new.data->>'bancaId','') like 'demo-%' then
      raise exception 'Dados de demonstração não são guardados na nuvem';
    end if;
    if p[1] = 'users' and array_length(p,1) = 2 then
      -- A profile write must carry the phone of the signed-in account; otherwise it is stale
      -- state from another account left on the device and is discarded.
      if coalesce(auth.jwt()->>'email','') like '%@minhabanca.app' then
        caller_phone := right(regexp_replace(split_part(auth.jwt()->>'email','@',1), '\D', '', 'g'), 9);
        doc_phone := right(regexp_replace(coalesce(new.data->>'phone',''), '\D', '', 'g'), 9);
        if p[2] = uid and doc_phone <> '' and doc_phone <> caller_phone then
          if tg_op = 'UPDATE' then
            new.data := old.data;
            return new;
          else
            raise exception 'Perfil não corresponde à conta autenticada';
          end if;
        end if;
      end if;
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
      foreach f in array array['firebaseUid','uid','_docId'] loop
        if (new.data ? f) and new.data->>f <> p[2] and new.data->>f <> uid then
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
end $function$;