create or replace function public.app_apply_stock_delta(_path text, _delta numeric, _operation_id text, _payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare old jsonb; next_data jsonb; parts text[] := string_to_array(_path,'/'); uid text := public.app_uid(); current_qty numeric; next_qty numeric; applied jsonb; banca_id text;
begin
  if auth.uid() is null or array_length(parts,1)<>4 or parts[1]<>'users' or parts[3]<>'products' then raise exception 'Operação de estoque inválida'; end if;
  if _delta=0 then return jsonb_build_object('ok',true,'unchanged',true); end if;
  select data into old from public.app_docs where path=_path for update;
  if old is null then
    if _delta<0 then return jsonb_build_object('ok',false,'conflict',true,'available',0,'message','Produto não existe na nuvem'); end if;
    if not public.app_can('create',_path,_payload) then raise exception 'Sem permissão para criar este produto'; end if;
    next_data := _payload || jsonb_build_object('quantity',_delta,'appliedOpIds',jsonb_build_array(_operation_id),'updatedByMemberUid',uid);
    insert into public.app_docs(path,data) values(_path,next_data);
    return jsonb_build_object('ok',true,'quantity',_delta);
  end if;
  banca_id := coalesce(nullif(old->>'bancaId',''),'banca-' || parts[2]);
  if not (public.app_shared_data_can('update','products',parts[2],old) and (public.app_banca_permission(banca_id,'canEditProduct') or public.app_banca_permission(banca_id,'canChangeStock') or public.app_banca_permission(banca_id,'canReplenishStock') or public.app_banca_permission(banca_id,'canAdjustStock') or public.app_banca_permission(banca_id,'canSell'))) then raise exception 'Sem permissão para alterar este estoque'; end if;
  applied := coalesce(old->'appliedOpIds','[]'::jsonb);
  if _operation_id<>'' and applied ? _operation_id then return jsonb_build_object('ok',true,'quantity',old->>'quantity','alreadyApplied',true); end if;
  current_qty := coalesce((old->>'quantity')::numeric,0); next_qty := current_qty + _delta;
  if next_qty < -0.0001 then return jsonb_build_object('ok',false,'conflict',true,'available',current_qty,'productName',old->>'name','message','Outra pessoa vendeu este produto primeiro'); end if;
  next_qty := greatest(next_qty,0);
  if public.app_banca_permission(banca_id,'canEditProduct') then next_data := old || _payload; else next_data := old; end if;
  next_data := next_data || jsonb_build_object('quantity',next_qty,'appliedOpIds',applied || jsonb_build_array(_operation_id),'updatedAt',coalesce(_payload->>'updatedAt',floor(extract(epoch from clock_timestamp())*1000)),'updatedByMemberUid',uid,'updatedByMemberName',coalesce(_payload->>'operatorName',_payload->>'updatedByMemberName',''));
  update public.app_docs set data=next_data where path=_path;
  return jsonb_build_object('ok',true,'quantity',next_qty);
end $$;

create or replace function public.app_shared_write_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare parts text[] := string_to_array(new.path,'/'); uid text := public.app_uid(); owner text; coll text; banca_id text; actor jsonb; f text;
begin
  if auth.uid() is null or public.app_is_admin() or array_length(parts,1)<>4 or parts[1]<>'users' then return new; end if;
  owner := parts[2]; coll := parts[3];
  if owner=uid or coll not in ('products','sales','debts','history','documents') then return new; end if;
  if tg_op='UPDATE' then
    banca_id := coalesce(new.data->>'bancaId',old.data->>'bancaId');
    if (old.data->>'bancaId') is distinct from (new.data->>'bancaId') then
      if old.data ? 'bancaId' then new.data := jsonb_set(new.data,array['bancaId'],old.data->'bancaId'); else new.data := new.data-'bancaId'; end if;
    end if;
  else
    banca_id := new.data->>'bancaId';
  end if;
  select data into actor from public.app_docs where path='users/' || uid;
  new.data := new.data || jsonb_build_object('operatorUid',uid,'operatorName',coalesce(actor->>'fullName',actor->>'shopName','Membro'),'operatorPhone',coalesce(actor->>'phone',''),'updatedByMemberUid',uid,'updatedByMemberName',coalesce(actor->>'fullName',actor->>'shopName','Membro'));
  if coll='products' and tg_op='UPDATE' and not public.app_banca_permission(banca_id,'canEditProduct') then
    foreach f in array array['name','barcode','unit','purchasePrice','sellingPrice','expense','baseInvestment','minStock','priceHistory','favorite'] loop
      if old.data ? f then new.data := jsonb_set(new.data,array[f],old.data->f); else new.data := new.data-f; end if;
    end loop;
  end if;
  if coll='products' and tg_op='UPDATE' and not public.app_banca_permission(banca_id,'canDeleteProduct') then
    foreach f in array array['deleted','deletedAt'] loop
      if old.data ? f then new.data := jsonb_set(new.data,array[f],old.data->f); else new.data := new.data-f; end if;
    end loop;
  end if;
  return new;
end $$;

revoke execute on function public.app_apply_stock_delta(text,numeric,text,jsonb) from public, anon;
revoke execute on function public.app_shared_write_guard() from public, anon;
grant execute on function public.app_apply_stock_delta(text,numeric,text,jsonb) to authenticated, service_role;