-- Phase 2 security hardening: enforce kitchen-only order transitions.
-- Applied to the live Supabase database on 2026-11-30.
-- Re-running this script is safe (function replaced; trigger recreated).

create or replace function private.enforce_order_update_permissions()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if private.has_permission('orders.manage') then
    return new;
  end if;

  if private.has_permission('orders.kitchen_update') then
    -- Kitchen staff may not edit customer, payment, pricing, or delivery fields.
    if (to_jsonb(new) - array['status', 'updated_at'])
       is distinct from
       (to_jsonb(old) - array['status', 'updated_at']) then
      raise exception 'Kitchen staff may only update an order status.';
    end if;

    -- Enforce the kitchen workflow at database level, not only in the UI.
    if new.status is distinct from old.status
       and not (
         (old.status = 'approved' and new.status = 'preparing')
         or
         (old.status = 'preparing' and new.status = 'ready')
       ) then
      raise exception 'Kitchen staff may only move approved orders to preparing and preparing orders to ready.';
    end if;

    new.updated_at := pg_catalog.now();
    return new;
  end if;

  raise exception 'You do not have permission to update restaurant orders.';
end;
$function$;

revoke all on function private.enforce_order_update_permissions()
from public, anon, authenticated;

drop trigger if exists trg_enforce_order_update_permissions on public.orders;

create trigger trg_enforce_order_update_permissions
before update on public.orders
for each row
execute function private.enforce_order_update_permissions();
