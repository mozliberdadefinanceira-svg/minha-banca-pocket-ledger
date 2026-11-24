CREATE OR REPLACE FUNCTION public.app_can(_op text, _path text, _d jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  p text[] := string_to_array(_path, '/');
  n int := coalesce(array_length(p, 1), 0);
  r text := p[1];
  rid text := p[2];
  uid text := public.app_uid();
  signed boolean := auth.uid() is not null;
  d jsonb := coalesce(_d, '{}'::jsonb);
begin
  if public.app_is_admin() then return true; end if;
  if r = 'settings' and n = 2 then return _op = 'read'; end if;
  if r in ('partner_codes', 'ducma_codes') and n = 2 then
    if _op = 'read' then return true; end if;
    if _op in ('create','update') then return signed and d->>'uid' = uid; end if;
    return false;
  end if;
  if r = 'test' then return _op = 'read'; end if;
  if not signed then return false; end if;

  if r = 'users' then
    if n = 2 and _op = 'create' then
      return rid = uid and coalesce(d->>'firebaseUid', uid) = uid
        and coalesce((d->>'isAdmin')::boolean, false) = false
        and coalesce((d->>'isSuperAdmin')::boolean, false) = false
        and coalesce(d->>'role', '') <> 'admin';
    end if;
    return rid = uid;
  end if;

  if r = 'bancas' then
    if n = 2 then
      if _op = 'read' then return public.app_banca_member(rid) or d->>'ownerUid' = uid; end if;
      if _op = 'create' then return d->>'ownerUid' = uid; end if;
      if _op = 'update' then return public.app_banca_manager(rid); end if;
      return public.app_banca_owner(rid);
    end if;
    if p[3] = 'memberships' then
      if _op = 'read' then return public.app_banca_member(rid) or d->>'userUid' = uid; end if;
      if _op in ('create','update') then return public.app_banca_manager(rid) and d->>'bancaId' = rid; end if;
      return public.app_banca_manager(rid);
    end if;
    if _op = 'read' then return public.app_banca_member(rid); end if;
    return public.app_banca_manager(rid);
  end if;

  if r = 'invitations' then
    if _op = 'create' then return d->>'ownerUid' = uid and public.app_banca_manager(d->>'bancaId'); end if;
    if _op = 'delete' then return d->>'ownerUid' = uid; end if;
    return d->>'ownerUid' = uid or d->>'targetUid' = uid;
  end if;
  if r = 'phone_mappings' then
    if _op = 'delete' then return false; end if;
    return d->>'uid' = uid;
  end if;
  if r = 'referrals' then
    if _op = 'read' then return d->>'referredUid' = uid or d->>'partnerUid' = uid; end if;
    if _op = 'create' then return d->>'referredUid' = uid; end if;
    return false;
  end if;
  if r = 'rewards' then
    return _op = 'read' and (d->>'uid' = uid or d->>'userUid' = uid or d->>'partnerUid' = uid);
  end if;
  if r = 'withdrawals' then
    if _op = 'read' then return d->>'uid' = uid or d->>'userUid' = uid or d->>'ownerUid' = uid or d->>'partnerUid' = uid; end if;
    if _op = 'create' then return coalesce(d->>'partnerUid', d->>'uid', d->>'userUid') = uid and coalesce(d->>'uid', uid) = uid and coalesce(d->>'userUid', uid) = uid and coalesce(d->>'partnerUid', uid) = uid and coalesce(d->>'status','em_processamento') in ('em_processamento','pendente','pending') and coalesce((d->>'amount')::numeric, 0) > 0; end if;
    return false;
  end if;
  if r = 'partner_conversions' then
    if _op = 'read' then return d->>'partnerUid' = uid or d->>'referredUid' = uid; end if;
    if _op = 'create' then return d->>'referredUid' = uid or (d->>'partnerUid' = uid and coalesce((d->>'fromAmount')::numeric, 0) > 0 and coalesce((d->>'toAmount')::numeric, 0) > 0); end if;
    return false;
  end if;
  if r = 'system_notifications' then
    return _op in ('read','update') and d->>'targetUserUid' = uid;
  end if;
  if r = 'lilas_transfers' then
    if _op = 'read' then return d->>'fromUid' = uid or d->>'toUid' = uid; end if;
    if _op = 'create' then return d->>'fromUid' = uid and coalesce((d->>'amount')::numeric, 0) > 0; end if;
    if _op = 'update' then return d->>'fromUid' = uid; end if;
    return false;
  end if;
  if r = 'lilas_movements' then
    if _op = 'read' then return d->>'uid' = uid or d->>'ownerUid' = uid; end if;
    if _op = 'create' then return (d->>'uid' = uid or d->>'ownerUid' = uid) and coalesce((d->>'amount')::numeric, 0) > 0; end if;
    return false;
  end if;
  if r = 'receipts' then
    if _op in ('read','create','update') then return d->>'uid' = uid or d->>'userId' = uid; end if;
    return false;
  end if;
  if r = 'sync_logs' then return _op = 'create' and d->>'uid' = uid; end if;
  if r = 'support_messages' then
    if _op in ('read','create','update') then return d->>'uid' = uid; end if;
    return false;
  end if;
  return false;
end $function$;