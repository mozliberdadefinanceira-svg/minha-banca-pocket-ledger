create or replace function public.app_team_action(_action text, _payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid text := public.app_uid(); auth_id text := auth.uid()::text;
  u jsonb; owner jsonb; b jsonb; inv jsonb; m jsonb; result jsonb;
  banca_id text; alias_id text; target_phone text; target_uid text; target_name text;
  invitation_id text; membership_id text; member_uid text; member_auth_id text;
  role text; status text; plan text; max_bancas int; max_members int;
  existing_count int; now_at timestamptz := clock_timestamp(); expires timestamptz;
  name text; membership_path text; notification_id text;
begin
  if auth.uid() is null then raise exception 'Inicie sessão para continuar'; end if;
  if _action not in ('create_banca','invite','accept','decline','cancel','resend','update_member','suspend','remove','leave') then raise exception 'Ação de equipa inválida'; end if;
  select data into u from public.app_docs where path='users/' || uid;

  if _action='create_banca' then
    if u is null then raise exception 'Conta não encontrada'; end if;
    name := trim(coalesce(_payload->>'name',''));
    if length(name) not between 2 and 100 then raise exception 'Informe um nome de banca válido'; end if;
    plan := public.app_effective_plan(u);
    max_bancas := case when public.app_is_admin() then 10 when plan in ('bianual','dois_anos') then 6 when plan='anual' then 4 when plan='semestral' then 2 else 1 end;
    select 1 + count(*) into existing_count from public.app_docs where root='bancas' and parent='bancas' and data->>'ownerUid'=uid and doc_id not in ('banca_' || uid, 'banca-' || uid);
    if existing_count >= max_bancas then raise exception 'O seu plano permite gerir até % banca(s)', max_bancas; end if;
    banca_id := 'banca_' || uid || '_' || replace(gen_random_uuid()::text,'-','');
    b := jsonb_build_object('id',banca_id,'name',name,'ownerUid',uid,'ownerName',coalesce(u->>'fullName',u->>'shopName','Proprietário'),'ownerPhone',coalesce(u->>'phone',''),'ownerSubscriptionPlan',coalesce(u->>'subscriptionPlan',u->>'temporaryPlan','MENSAL'),'ownerSubscriptionStatus',coalesce(u->>'subscriptionStatus','trial'),'ownerSubscriptionExpiresAt',u->>'subscriptionExpiresAt','ownerHasActivePlan',coalesce((u->>'subscriptionStatus') in ('active','trial') or (u->>'paymentStatus'='pending_review' and coalesce(u->>'temporaryAccessExpiresAt','')>now_at::text),false),'country',coalesce(u->>'country','MZ'),'phone',coalesce(_payload->>'phone',u->>'bancaPhone',u->>'phone',''),'address',coalesce(_payload->>'address',''),'taxId',coalesce(_payload->>'taxId',''),'receiptMessage',coalesce(_payload->>'receiptMessage',u->>'receiptMessage',''),'logoUrl',_payload->>'logoUrl','createdAt',now_at,'updatedAt',floor(extract(epoch from now_at)*1000));
    membership_id := 'mem_' || banca_id || '_' || uid;
    m := jsonb_build_object('id',membership_id,'bancaId',banca_id,'bancaName',name,'userUid',uid,'userName',coalesce(u->>'fullName','Proprietário'),'userPhone',coalesce(u->>'phone',''),'userPhotoUrl',coalesce(u->>'avatarPhoto',''),'bancaLogoUrl',_payload->>'logoUrl','role','owner','permissions',jsonb_build_object('canSell',true,'canViewStock',true,'canAddProduct',true,'canEditProduct',true,'canDeleteProduct',true,'canChangeStock',true,'canReplenishStock',true,'canAdjustStock',true,'canViewDebts',true,'canManageDebts',true,'canCreateDebt',true,'canReceiveDebtPayment',true,'canViewProfit',true,'canViewPotentialProfit',true,'canDeposit',true,'canWithdraw',true,'canWithdrawDeposit',true,'canViewHistory',true,'canEditSettings',true,'canManageMembers',true),'status','active','createdAt',now_at,'addedByUid',uid,'addedByName',coalesce(u->>'fullName','Proprietário'),'updatedAt',floor(extract(epoch from now_at)*1000));
    insert into public.app_docs(path,data) values ('bancas/' || banca_id,b),('bancas/' || banca_id || '/memberships/' || membership_id,m),('users/' || uid || '/memberships/' || membership_id,m);
    return b;
  end if;

  if _action='invite' then
    banca_id := coalesce(_payload->>'bancaId',''); alias_id := public.app_banca_alias(banca_id);
    if not public.app_banca_can_manage_members(banca_id) then raise exception 'Sem permissão para convidar nesta banca'; end if;
    select data,doc_id into b,banca_id from public.app_docs where root='bancas' and parent='bancas' and doc_id in (banca_id,alias_id) order by updated_at desc limit 1;
    if b is null and public.app_banca_owner(banca_id) then
      b := jsonb_build_object('id',banca_id,'name',coalesce(u->>'shopName','Minha Banca'),'ownerUid',uid,'ownerName',coalesce(u->>'fullName','Proprietário'),'ownerPhone',coalesce(u->>'phone',''),'country',coalesce(u->>'country','MZ'),'phone',coalesce(u->>'bancaPhone',u->>'phone',''),'address',coalesce(u->>'bancaAddress',''),'taxId',coalesce(u->>'bancaTaxId',''),'receiptMessage',coalesce(u->>'receiptMessage',''),'logoUrl',u->>'bancaLogoUrl','ownerSubscriptionPlan',coalesce(u->>'subscriptionPlan',u->>'temporaryPlan'),'ownerSubscriptionStatus',u->>'subscriptionStatus','ownerSubscriptionExpiresAt',u->>'subscriptionExpiresAt','ownerHasActivePlan',(public.app_effective_plan(u)<>'mensal' or coalesce(u->>'subscriptionStatus','') in ('active','trial')),'createdAt',now_at,'updatedAt',floor(extract(epoch from now_at)*1000));
      insert into public.app_docs(path,data) values('bancas/' || banca_id,b);
    end if;
    if b is null then raise exception 'Banca não encontrada'; end if;
    select data into owner from public.app_docs where path='users/' || (b->>'ownerUid');
    plan := public.app_effective_plan(owner);
    max_members := case when public.app_is_admin() then 15 when plan in ('bianual','dois_anos') then 15 when plan='semestral' then 5 when plan='anual' then 4 when plan='trimestral' then 3 else 0 end;
    select (select count(*) from public.app_docs where root='bancas' and parent like 'bancas/%/memberships' and data->>'addedByUid'=b->>'ownerUid' and data->>'role'<>'owner' and data->>'status'='active') + (select count(*) from public.app_docs where root='invitations' and data->>'ownerUid'=b->>'ownerUid' and data->>'status'='pending' and coalesce((data->>'expiresAt')::timestamptz,created_at+interval '7 days')>now_at) into existing_count;
    if existing_count >= max_members then raise exception 'O plano da banca permite até % membro(s)', max_members; end if;
    target_phone := regexp_replace(coalesce(_payload->>'targetPhone',''),'\D','','g');
    if length(target_phone) not between 9 and 15 then raise exception 'Informe um telefone válido'; end if;
    if public.app_same_phone(target_phone,owner->>'phone') then raise exception 'O proprietário já faz parte desta banca'; end if;
    select coalesce(data->>'uid',data->>'canonicalUid') into target_uid from public.app_docs where root='phone_mappings' and public.app_same_phone(coalesce(data->>'phone',doc_id),target_phone) order by updated_at desc limit 1;
    target_name := trim(coalesce(_payload->>'targetName',''));
    if target_uid is not null and target_name='' then select coalesce(data->>'fullName',data->>'shopName','') into target_name from public.app_docs where path='users/' || target_uid; end if;
    if target_uid is not null and exists(select 1 from public.app_docs where root='bancas' and parent in ('bancas/' || banca_id,'bancas/' || alias_id) and data->>'userUid'=target_uid and data->>'status'='active') then raise exception 'Esta pessoa já é membro desta banca'; end if;
    select data,doc_id into inv,invitation_id from public.app_docs where root='invitations' and data->>'bancaId'=banca_id and public.app_same_phone(data->>'targetPhone',target_phone) and data->>'status'='pending' order by created_at desc limit 1;
    expires := now_at + interval '7 days';
    if invitation_id is null then invitation_id := 'inv_' || replace(gen_random_uuid()::text,'-',''); end if;
    role := case when _payload->>'role'='manager' then 'manager' else 'employee' end;
    inv := jsonb_build_object('id',invitation_id,'bancaId',banca_id,'bancaName',b->>'name','ownerUid',b->>'ownerUid','ownerName',b->>'ownerName','ownerPhone',b->>'ownerPhone','targetPhone','+' || target_phone,'targetUid',target_uid,'targetName',target_name,'role',role,'permissions',coalesce(_payload->'permissions','{}'::jsonb) || jsonb_build_object('canViewHistory',true),'status','pending','ownerSubscriptionPlan',b->>'ownerSubscriptionPlan','ownerSubscriptionStatus',b->>'ownerSubscriptionStatus','ownerSubscriptionExpiresAt',b->>'ownerSubscriptionExpiresAt','ownerHasActivePlan',b->>'ownerHasActivePlan','createdAt',coalesce(inv->>'createdAt',now_at::text),'expiresAt',expires,'updatedAt',floor(extract(epoch from now_at)*1000));
    insert into public.app_docs(path,data) values('invitations/' || invitation_id,inv) on conflict(path) do update set data=excluded.data;
    return inv;
  end if;

  if _action in ('accept','decline','cancel','resend') then
    invitation_id := coalesce(_payload->>'invitationId','');
    select data into inv from public.app_docs where path='invitations/' || invitation_id for update;
    if inv is null then raise exception 'Convite não encontrado'; end if;
    banca_id := inv->>'bancaId';
    if _action in ('accept','decline') then
      if not (inv->>'targetUid'=uid or public.app_same_phone(inv->>'targetPhone',public.app_auth_phone())) then raise exception 'Este convite pertence a outro telefone'; end if;
      if inv->>'status'<>'pending' then raise exception 'Este convite já foi respondido'; end if;
      begin expires := (inv->>'expiresAt')::timestamptz; exception when others then expires := null; end;
      if expires is not null and expires<=now_at then
        update public.app_docs set data=data||jsonb_build_object('status','expired','updatedAt',floor(extract(epoch from now_at)*1000)) where path='invitations/' || invitation_id;
        raise exception 'Este convite expirou. Peça ao proprietário para o reenviar';
      end if;
    elsif not public.app_banca_can_manage_members(banca_id) then raise exception 'Sem permissão para gerir este convite'; end if;
    if _action='accept' then
      if u is null then raise exception 'Conta não encontrada'; end if;
      select data into b from public.app_docs where path='bancas/' || banca_id;
      if b is null then raise exception 'Banca não encontrada'; end if;
      membership_id := 'mem_' || banca_id || '_' || uid;
      m := jsonb_build_object('id',membership_id,'bancaId',banca_id,'bancaName',b->>'name','userUid',uid,'userName',coalesce(u->>'fullName',u->>'shopName','Membro'),'userPhone',coalesce(u->>'phone',''),'userPhotoUrl',coalesce(u->>'avatarPhoto',''),'bancaLogoUrl',b->>'logoUrl','role',inv->>'role','permissions',inv->'permissions','status','active','createdAt',now_at,'addedByUid',inv->>'ownerUid','addedByName',inv->>'ownerName','ownerSubscriptionPlan',b->>'ownerSubscriptionPlan','ownerSubscriptionStatus',b->>'ownerSubscriptionStatus','ownerSubscriptionExpiresAt',b->>'ownerSubscriptionExpiresAt','ownerHasActivePlan',b->>'ownerHasActivePlan','updatedAt',floor(extract(epoch from now_at)*1000));
      insert into public.app_docs(path,data) values('bancas/' || banca_id || '/memberships/' || membership_id,m),('users/' || uid || '/memberships/' || membership_id,m) on conflict(path) do update set data=excluded.data;
      if auth_id<>uid then insert into public.app_docs(path,data) values('users/' || auth_id || '/memberships/' || membership_id,m) on conflict(path) do update set data=excluded.data; end if;
      status := 'accepted';
    elsif _action='decline' then status := 'declined';
    elsif _action='cancel' then status := 'cancelled';
    else status := 'pending'; expires := now_at + interval '7 days'; end if;
    inv := inv || jsonb_build_object('status',status,'updatedAt',floor(extract(epoch from now_at)*1000));
    if _action in ('accept','decline') then inv := inv || jsonb_build_object('targetUid',coalesce(inv->>'targetUid',uid)); end if;
    if _action='resend' then inv := inv || jsonb_build_object('expiresAt',expires); end if;
    update public.app_docs set data=inv where path='invitations/' || invitation_id;
    if _action in ('accept','decline') then
      notification_id := 'team_' || _action || '_' || invitation_id;
      insert into public.app_docs(path,data) values('system_notifications/' || notification_id,jsonb_build_object('id',notification_id,'targetUserUid',inv->>'ownerUid','title',case when _action='accept' then 'Convite aceito' else 'Convite rejeitado' end,'body',coalesce(u->>'fullName',inv->>'targetPhone') || case when _action='accept' then ' entrou na banca ' else ' recusou o convite para ' end || coalesce(inv->>'bancaName',''),'type','team_invitation','category','equipa','actionTab','configuracoes','createdAt',now_at,'read',false)) on conflict(path) do nothing;
    end if;
    return jsonb_build_object('invitation',inv,'membership',m);
  end if;

  banca_id := coalesce(_payload->>'bancaId',''); member_uid := coalesce(_payload->>'memberUid','');
  if _action='leave' then if member_uid<>uid then raise exception 'Só pode sair da sua própria equipa'; end if;
  elsif not public.app_banca_can_manage_members(banca_id) then raise exception 'Sem permissão para gerir membros nesta banca'; end if;
  select data,path into m,membership_path from public.app_docs where root='bancas' and parent in ('bancas/' || banca_id,'bancas/' || public.app_banca_alias(banca_id)) and data->>'userUid'=member_uid and data->>'role'<>'owner' order by updated_at desc limit 1 for update;
  if m is null then raise exception 'Membro não encontrado'; end if;
  banca_id := m->>'bancaId'; membership_id := m->>'id';
  if _action='update_member' then
    role := case when _payload->>'role'='manager' then 'manager' when _payload->>'role'='employee' then 'employee' else m->>'role' end;
    m := m || jsonb_build_object('role',role,'permissions',coalesce(_payload->'permissions',m->'permissions') || jsonb_build_object('canViewHistory',true));
  else status := case when _action='suspend' then 'suspended' else 'removed' end; m := m || jsonb_build_object('status',status); end if;
  m := m || jsonb_build_object('updatedAt',floor(extract(epoch from now_at)*1000));
  update public.app_docs set data=m where path='bancas/' || banca_id || '/memberships/' || membership_id;
  update public.app_docs set data=m where path='users/' || member_uid || '/memberships/' || membership_id;
  select auth_id::text into member_auth_id from public.legacy_uid_map where legacy_uid=member_uid;
  if member_auth_id is null and member_uid ~ '^[0-9a-fA-F-]{36}$' then member_auth_id := member_uid; end if;
  if member_auth_id is not null and member_auth_id<>member_uid then update public.app_docs set data=m where path='users/' || member_auth_id || '/memberships/' || membership_id; end if;
  if _action<>'leave' then
    notification_id := 'team_member_' || _action || '_' || membership_id || '_' || floor(extract(epoch from now_at)*1000)::text;
    insert into public.app_docs(path,data) values('system_notifications/' || notification_id,jsonb_build_object('id',notification_id,'targetUserUid',member_uid,'title',case when _action='suspend' then 'Acesso suspenso' when _action='remove' then 'Acesso removido' else 'Permissões atualizadas' end,'body',case when _action='update_member' then 'O proprietário atualizou as suas permissões.' else 'O seu acesso à banca ' || coalesce(m->>'bancaName','') || ' terminou. O histórico das suas ações foi preservado.' end,'type','team_membership','category','equipa','createdAt',now_at,'read',false));
  end if;
  return m;
end $$;


revoke execute on function public.app_team_action(text,jsonb) from public, anon;
grant execute on function public.app_team_action(text,jsonb) to authenticated, service_role;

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

revoke execute on function public.app_shared_data_can(text,text,text,text,jsonb) from public, anon;
grant execute on function public.app_shared_data_can(text,text,text,text,jsonb) to authenticated, service_role;
