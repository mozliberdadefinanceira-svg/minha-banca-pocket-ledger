create or replace function public.app_auth_phone()
returns text language sql stable security definer set search_path = public as $$
  select case when auth.jwt()->>'email' like '%@minhabanca.app'
    then regexp_replace(split_part(auth.jwt()->>'email','@',1), '\D', '', 'g') else '' end
$$;

create or replace function public.app_same_phone(_a text, _b text)
returns boolean language sql immutable security definer set search_path = public as $$
  select nullif(regexp_replace(coalesce(_a,''), '\D', '', 'g'), '') is not null
    and regexp_replace(coalesce(_a,''), '\D', '', 'g') = regexp_replace(coalesce(_b,''), '\D', '', 'g')
$$;

create or replace function public.app_banca_alias(_banca text)
returns text language sql immutable security definer set search_path = public as $$
  select case when _banca like 'banca\_%' then 'banca-' || substring(_banca from 7)
    when _banca like 'banca-%' then 'banca_' || substring(_banca from 7) else _banca end
$$;

create or replace function public.app_banca_owner(_banca text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare uid text := public.app_uid(); b jsonb;
begin
  if auth.uid() is null or uid = '' then return false; end if;
  if _banca in (uid, 'banca_' || uid, 'banca-' || uid) then return true; end if;
  select data into b from public.app_docs
   where root='bancas' and parent='bancas' and doc_id in (_banca, public.app_banca_alias(_banca))
   order by updated_at desc limit 1;
  if coalesce(b->>'ownerUid','') = uid then return true; end if;
  select data into b from public.app_docs
   where root='users' and parent='users/' || uid || '/bancas' and doc_id in (_banca, public.app_banca_alias(_banca))
   order by updated_at desc limit 1;
  return coalesce(b->>'ownerUid','') = uid;
end $$;

create or replace function public.app_membership(_banca text, _uid text)
returns jsonb language sql stable security definer set search_path = public as $$
  select data from public.app_docs
   where root='bancas' and parent in ('bancas/' || _banca, 'bancas/' || public.app_banca_alias(_banca))
     and data->>'userUid'=_uid and data->>'status'='active'
   order by updated_at desc limit 1
$$;

create or replace function public.app_banca_member(_banca text)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if public.app_banca_owner(_banca) then return true; end if;
  return public.app_membership(_banca, public.app_uid()) is not null;
end $$;

create or replace function public.app_banca_manager(_banca text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare m jsonb;
begin
  if public.app_banca_owner(_banca) then return true; end if;
  m := public.app_membership(_banca, public.app_uid());
  return coalesce(m->>'role','') = 'manager';
end $$;

create or replace function public.app_banca_can_manage_members(_banca text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare m jsonb;
begin
  if public.app_banca_owner(_banca) then return true; end if;
  m := public.app_membership(_banca, public.app_uid());
  return coalesce(m->>'role','') = 'manager' and coalesce((m->'permissions'->>'canManageMembers')::boolean,false);
end $$;

create or replace function public.app_banca_permission(_banca text, _permission text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare m jsonb;
begin
  if public.app_banca_owner(_banca) then return true; end if;
  m := public.app_membership(_banca, public.app_uid());
  return coalesce((m->'permissions'->>_permission)::boolean,false);
end $$;

create or replace function public.app_shared_data_can(_op text, _collection text, _owner text, _d jsonb)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare b text; uid text := public.app_uid();
begin
  if auth.uid() is null then return false; end if;
  b := nullif(coalesce(_d->>'bancaId',''),'');
  if b is null and _collection='bancas' then b := nullif(coalesce(_d->>'id',''),''); end if;
  if b is null and _owner=uid then b := 'banca-' || uid; end if;
  if b is null then return false; end if;
  if public.app_banca_owner(b) then return true; end if;
  if not public.app_banca_member(b) then return false; end if;
  if _op='read' then
    return case _collection
      when 'products' then public.app_banca_permission(b,'canViewStock')
      when 'debts' then public.app_banca_permission(b,'canViewDebts')
      when 'sales' then public.app_banca_permission(b,'canViewHistory')
      when 'history' then public.app_banca_permission(b,'canViewHistory')
      when 'documents' then public.app_banca_permission(b,'canViewHistory')
      when 'metrics' then public.app_banca_permission(b,'canViewProfit')
      when 'bancas' then true else false end;
  end if;
  if _op='create' then
    return case _collection
      when 'products' then public.app_banca_permission(b,'canAddProduct')
      when 'sales' then public.app_banca_permission(b,'canSell')
      when 'documents' then public.app_banca_permission(b,'canSell')
      when 'debts' then public.app_banca_permission(b,'canCreateDebt')
      when 'history' then public.app_banca_permission(b,'canViewHistory')
      else false end;
  end if;
  if _op='update' then
    return case _collection
      when 'products' then public.app_banca_permission(b,'canEditProduct') or public.app_banca_permission(b,'canChangeStock') or public.app_banca_permission(b,'canReplenishStock') or public.app_banca_permission(b,'canAdjustStock') or public.app_banca_permission(b,'canSell')
      when 'sales' then public.app_banca_permission(b,'canSell')
      when 'debts' then public.app_banca_permission(b,'canManageDebts') or public.app_banca_permission(b,'canReceiveDebtPayment')
      when 'history' then public.app_banca_permission(b,'canViewHistory')
      when 'bancas' then public.app_banca_permission(b,'canEditSettings')
      else false end;
  end if;
  if _op='delete' then
    return case _collection
      when 'products' then public.app_banca_permission(b,'canDeleteProduct')
      when 'sales' then public.app_banca_permission(b,'canSell')
      when 'debts' then public.app_banca_permission(b,'canManageDebts')
      else false end;
  end if;
  return false;
end $$;

create or replace function public.app_can(_op text, _path text, _d jsonb)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  p text[] := string_to_array(_path, '/');
  n int := coalesce(array_length(p, 1), 0);
  r text := p[1]; rid text := p[2]; uid text := public.app_uid();
  signed boolean := auth.uid() is not null; d jsonb := coalesce(_d, '{}'::jsonb);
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
    if n = 2 then return rid = uid; end if;
    if n = 4 and rid in (uid, auth.uid()::text) then return true; end if;
    if n = 4 then return public.app_shared_data_can(_op, p[3], rid, d); end if;
    return false;
  end if;
  if r = 'bancas' then
    if n = 2 then
      if _op = 'read' then return public.app_banca_member(rid) or d->>'ownerUid' = uid; end if;
      if _op = 'create' then return d->>'ownerUid' = uid; end if;
      if _op = 'update' then return public.app_banca_manager(rid) and public.app_banca_permission(rid,'canEditSettings'); end if;
      return public.app_banca_owner(rid);
    end if;
    if p[3] = 'memberships' then
      if _op = 'read' then return public.app_banca_member(rid) or d->>'userUid' = uid; end if;
      if _op in ('create','update') then return public.app_banca_can_manage_members(rid) and d->>'bancaId' = rid; end if;
      return public.app_banca_can_manage_members(rid);
    end if;
    if _op = 'read' then return public.app_banca_member(rid); end if;
    return public.app_banca_manager(rid);
  end if;
  if r = 'invitations' then
    if _op = 'read' then return d->>'ownerUid' = uid or d->>'targetUid' = uid or public.app_same_phone(d->>'targetPhone', public.app_auth_phone()); end if;
    if _op = 'create' then return d->>'ownerUid' = uid and public.app_banca_can_manage_members(d->>'bancaId'); end if;
    if _op = 'delete' then return d->>'ownerUid' = uid; end if;
    return false;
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
  if r = 'rewards' then return _op = 'read' and (d->>'uid' = uid or d->>'userUid' = uid or d->>'partnerUid' = uid); end if;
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
  if r = 'system_notifications' then return _op in ('read','update') and d->>'targetUserUid' = uid; end if;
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
end $$;

revoke execute on function public.app_auth_phone() from public, anon;
revoke execute on function public.app_same_phone(text,text) from public, anon;
revoke execute on function public.app_banca_alias(text) from public, anon;
revoke execute on function public.app_banca_owner(text) from public, anon;
revoke execute on function public.app_membership(text,text) from public, anon;
revoke execute on function public.app_banca_member(text) from public, anon;
revoke execute on function public.app_banca_manager(text) from public, anon;
revoke execute on function public.app_banca_can_manage_members(text) from public, anon;
revoke execute on function public.app_banca_permission(text,text) from public, anon;
revoke execute on function public.app_shared_data_can(text,text,text,jsonb) from public, anon;
grant execute on function public.app_auth_phone() to authenticated, service_role;
grant execute on function public.app_same_phone(text,text) to authenticated, service_role;
grant execute on function public.app_banca_alias(text) to authenticated, service_role;
grant execute on function public.app_banca_owner(text) to authenticated, service_role;
grant execute on function public.app_membership(text,text) to authenticated, service_role;
grant execute on function public.app_banca_member(text) to authenticated, service_role;
grant execute on function public.app_banca_manager(text) to authenticated, service_role;
grant execute on function public.app_banca_can_manage_members(text) to authenticated, service_role;
grant execute on function public.app_banca_permission(text,text) to authenticated, service_role;
grant execute on function public.app_shared_data_can(text,text,text,jsonb) to authenticated, service_role;