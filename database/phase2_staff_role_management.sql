-- Phase 2: secure Super Admin staff-role management.
-- Applied to the live Supabase project on 2026-11-30.
-- Internal functions live in the private schema; public wrappers are invoker functions.

create or replace function private.list_role_management_accounts()
returns table(
  user_id uuid,
  email text,
  full_name text,
  role text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path to pg_catalog
as $function$
begin
  if auth.uid() is null or not private.has_permission('roles.view') then
    raise exception 'You do not have permission to view account roles.';
  end if;

  return query
    select u.id,
           coalesce(u.email, '')::text,
           coalesce(p.full_name, '')::text,
           coalesce(ur.role, 'customer')::text,
           u.created_at
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.user_roles ur on ur.user_id = u.id
    order by u.created_at desc
    limit 200;
end;
$function$;

create or replace function private.assign_role_management_account(
  p_user_id uuid,
  p_role_key text
)
returns uuid
language plpgsql
security definer
set search_path to pg_catalog
as $function$
declare
  v_actor uuid := auth.uid();
  v_old_role text;
  v_super_admin_count integer;
begin
  if v_actor is null or not private.has_permission('roles.manage') then
    raise exception 'Only an authorised Super Admin can change account roles.';
  end if;

  if p_user_id is null then
    raise exception 'Choose a registered account.';
  end if;

  if p_role_key is null or p_role_key not in (
    'customer',
    'admin',
    'operations_manager',
    'order_manager',
    'kitchen_staff',
    'finance_manager',
    'vendor'
  ) then
    raise exception 'Choose a valid staff or customer role.';
  end if;

  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'The selected account does not exist.';
  end if;

  select role into v_old_role
  from public.user_roles
  where user_id = p_user_id
  for update;

  if v_old_role = 'super_admin' then
    select count(*)::integer into v_super_admin_count
    from public.user_roles
    where role = 'super_admin';

    if v_super_admin_count <= 1 then
      raise exception 'The last Super Admin account cannot be demoted.';
    end if;
  end if;

  if v_old_role is null then
    insert into public.user_roles(user_id, role)
    values (p_user_id, p_role_key);
  else
    update public.user_roles
    set role = p_role_key
    where user_id = p_user_id;
  end if;

  insert into public.audit_logs(
    actor_id, action, resource_type, resource_id, old_values, new_values, reason
  )
  values (
    v_actor,
    'user.role_assigned',
    'user_role',
    p_user_id::text,
    pg_catalog.jsonb_build_object('role', coalesce(v_old_role, 'customer')),
    pg_catalog.jsonb_build_object('role', p_role_key),
    'Account role changed by an authorised Super Admin.'
  );

  return p_user_id;
end;
$function$;

grant usage on schema private to authenticated;
revoke all on function private.list_role_management_accounts() from public, anon;
revoke all on function private.assign_role_management_account(uuid,text) from public, anon;
grant execute on function private.list_role_management_accounts() to authenticated;
grant execute on function private.assign_role_management_account(uuid,text) to authenticated;

create or replace function public.list_role_management_accounts()
returns table(
  user_id uuid,
  email text,
  full_name text,
  role text,
  created_at timestamptz
)
language sql
security invoker
set search_path to pg_catalog
as $function$
  select * from private.list_role_management_accounts();
$function$;

create or replace function public.assign_role_management_account(
  p_user_id uuid,
  p_role_key text
)
returns uuid
language sql
security invoker
set search_path to pg_catalog
as $function$
  select private.assign_role_management_account(p_user_id, p_role_key);
$function$;

revoke all on function public.list_role_management_accounts() from public, anon;
revoke all on function public.assign_role_management_account(uuid,text) from public, anon;
grant execute on function public.list_role_management_accounts() to authenticated;
grant execute on function public.assign_role_management_account(uuid,text) to authenticated;
