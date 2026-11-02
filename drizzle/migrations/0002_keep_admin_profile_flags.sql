create or replace function public.app_keep_admin_flags()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.parent = 'users' and exists (
    select 1 from public.legacy_uid_map m join public.user_roles r on r.user_id = m.auth_id and r.role = 'admin'
    where m.legacy_uid = new.doc_id
  ) then
    new.data := new.data || '{"role":"admin","isAdmin":true}'::jsonb;
  end if;
  return new;
end $$;
create trigger app_docs_keep_admin_flags before insert or update on public.app_docs
for each row execute function public.app_keep_admin_flags();