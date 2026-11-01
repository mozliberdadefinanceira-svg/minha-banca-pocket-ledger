
create type public.app_role as enum ('admin', 'user');

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "own roles readable" on public.user_roles for select to authenticated using (user_id = auth.uid());

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;

create table public.legacy_uid_map (
  auth_id uuid primary key references auth.users(id) on delete cascade,
  legacy_uid text not null unique,
  created_at timestamptz not null default now()
);
grant select on public.legacy_uid_map to authenticated;
grant all on public.legacy_uid_map to service_role;
alter table public.legacy_uid_map enable row level security;
create policy "own mapping readable" on public.legacy_uid_map for select to authenticated using (auth_id = auth.uid());

create table public.app_docs (
  path text primary key,
  parent text not null default '',
  doc_id text not null default '',
  root text not null default '',
  root_id text not null default '',
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index app_docs_parent_idx on public.app_docs (parent);
create index app_docs_root_idx on public.app_docs (root, root_id);
create index app_docs_data_idx on public.app_docs using gin (data jsonb_path_ops);
grant select on public.app_docs to anon;
grant select, insert, update, delete on public.app_docs to authenticated;
grant all on public.app_docs to service_role;
alter table public.app_docs enable row level security;

create or replace function public.app_uid()
returns text language sql stable security definer set search_path = public
as $$ select coalesce((select legacy_uid from public.legacy_uid_map where auth_id = auth.uid()), auth.uid()::text) $$;

create or replace function public.app_is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and (
    public.has_role(auth.uid(), 'admin')
    or exists (select 1 from public.app_docs where path = 'admins/' || public.app_uid())
  )
$$;

create or replace function public.app_doc_data(_path text)
returns jsonb language sql stable security definer set search_path = public
as $$ select data from public.app_docs where path = _path $$;

create or replace function public.app_banca_owner(_banca text)
returns boolean language sql stable security definer set search_path = public
as $$ select auth.uid() is not null and coalesce(public.app_doc_data('bancas/' || _banca)->>'ownerUid', '') = public.app_uid() $$;

create or replace function public.app_banca_member(_banca text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare m jsonb;
begin
  if auth.uid() is null then return false; end if;
  if public.app_banca_owner(_banca) then return true; end if;
  m := public.app_doc_data('bancas/' || _banca || '/memberships/mem_' || _banca || '_' || public.app_uid());
  return m is not null and m->>'userUid' = public.app_uid() and m->>'status' = 'active';
end $$;

create or replace function public.app_banca_manager(_banca text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
declare m jsonb;
begin
  if public.app_banca_owner(_banca) then return true; end if;
  if not public.app_banca_member(_banca) then return false; end if;
  m := public.app_doc_data('bancas/' || _banca || '/memberships/mem_' || _banca || '_' || public.app_uid());
  return m->>'role' = 'manager';
end $$;

create or replace function public.app_can(_op text, _path text, _d jsonb)
returns boolean language plpgsql stable security definer set search_path = public
as $$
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
    return _op = 'read' and (d->>'uid' = uid or d->>'userUid' = uid);
  end if;
  if r = 'withdrawals' then
    if _op = 'read' then return d->>'uid' = uid or d->>'userUid' = uid or d->>'ownerUid' = uid; end if;
    if _op = 'create' then return (d->>'uid' = uid or d->>'userUid' = uid) and coalesce((d->>'amount')::numeric, 0) > 0; end if;
    if _op = 'update' then return d->>'uid' = uid; end if;
    return false;
  end if;
  if r = 'partner_conversions' then
    if _op = 'read' then return d->>'partnerUid' = uid or d->>'referredUid' = uid; end if;
    if _op = 'create' then return d->>'referredUid' = uid; end if;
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
end $$;

create policy "docs read" on public.app_docs for select to anon, authenticated using (public.app_can('read', path, data));
create policy "docs create" on public.app_docs for insert to authenticated with check (public.app_can('create', path, data));
create policy "docs update" on public.app_docs for update to authenticated using (public.app_can('update', path, data)) with check (public.app_can('update', path, data));
create policy "docs delete" on public.app_docs for delete to authenticated using (public.app_can('delete', path, data));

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
  if tg_op = 'UPDATE' and auth.uid() is not null and not public.app_is_admin() then
    if p[1] = 'users' and array_length(p,1) = 2 then
      foreach f in array array['role','isAdmin','isSuperAdmin','subscriptionPlan','subscriptionStatus','subscriptionExpiresAt','subscriptionStartedAt','isCancelled','blocked','isBlocked'] loop
        if (new.data ? f) and (new.data->f) is distinct from (old.data->f) then
          raise exception 'permission-denied: field % is protected', f using errcode = '42501';
        end if;
      end loop;
      foreach f in array array['firebaseUid','uid'] loop
        if (new.data ? f) and new.data->>f <> uid and (new.data->f) is distinct from (old.data->f) then
          raise exception 'permission-denied: field % is protected', f using errcode = '42501';
        end if;
      end loop;
    end if;
    if (old.data ? 'ownerUid') and (new.data->'ownerUid') is distinct from (old.data->'ownerUid') then
      raise exception 'permission-denied: ownerUid is protected' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger app_docs_guard before insert or update on public.app_docs for each row execute function public.app_docs_guard();

alter table public.app_docs replica identity full;
alter publication supabase_realtime add table public.app_docs;

create or replace function public.handle_new_user_roles()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if lower(new.email) in ('mtchiwass@gmail.com','oliviaarlindo105@gmail.com','+258840773823@minhabanca.app','258840773823@minhabanca.app') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  end if;
  return new;
end $$;
create trigger on_auth_user_created_roles after insert on auth.users for each row execute function public.handle_new_user_roles();

create policy "avatars public read" on storage.objects for select using (bucket_id = 'avatars');
create policy "avatars own write" on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.app_uid());
create policy "avatars own update" on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = public.app_uid());
