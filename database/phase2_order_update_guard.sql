-- Phase 2 database hardening for THE GOLDEN CALABASH V2.
-- Applied to the live Supabase project on 2026-11-30.
-- Re-runnable: functions are replaced and the trigger is recreated.

-- 1. Keep the privileged order-creation implementation in the private schema.
-- The internal function checks auth.uid(), validates all inputs, loads current
-- product prices from the database, and creates the order/items/payment atomically.
create or replace function private.create_customer_order_internal(
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_customer_note text,
  p_payment_method text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path to pg_catalog
as $function$
declare
  v_user_id uuid := auth.uid();
  v_order_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_product_id_text text;
  v_quantity_text text;
  v_quantity integer;
  v_subtotal numeric(12,2) := 0;
  v_total numeric(12,2);
begin
  if v_user_id is null then
    raise exception 'Please sign in before placing an order.';
  end if;

  if coalesce(length(trim(p_customer_name)),0) < 2
     or length(trim(p_customer_name)) > 100 then
    raise exception 'Please enter a valid name.';
  end if;
  if coalesce(length(trim(p_customer_phone)),0) < 7
     or length(trim(p_customer_phone)) > 30 then
    raise exception 'Please enter a valid phone number.';
  end if;
  if coalesce(length(trim(p_delivery_address)),0) < 8
     or length(trim(p_delivery_address)) > 500 then
    raise exception 'Please enter a valid delivery address.';
  end if;
  if length(coalesce(p_customer_note,'')) > 1000 then
    raise exception 'Your order note is too long.';
  end if;
  if p_payment_method is null
     or p_payment_method not in ('bank_transfer','cash_on_delivery') then
    raise exception 'Choose a valid payment method.';
  end if;
  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0
     or jsonb_array_length(p_items) > 30 then
    raise exception 'Your basket is empty or contains too many items.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Your basket contains an invalid item.';
    end if;

    v_quantity_text := v_item->>'quantity';
    v_product_id_text := v_item->>'product_id';

    if v_quantity_text is null or v_quantity_text !~ '^[0-9]{1,2}$' then
      raise exception 'Each item must have a valid quantity.';
    end if;
    v_quantity := v_quantity_text::integer;
    if v_quantity < 1 or v_quantity > 20 then
      raise exception 'Item quantity must be between 1 and 20.';
    end if;

    if v_product_id_text is null
       or v_product_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Your basket contains an invalid meal.';
    end if;

    select * into v_product
    from public.products
    where id = v_product_id_text::uuid
      and is_available = true;

    if not found then
      raise exception 'One of the selected meals is no longer available. Please refresh the menu.';
    end if;

    v_subtotal := v_subtotal + (v_product.price * v_quantity);
  end loop;

  v_total := v_subtotal;

  insert into public.orders(
    user_id, customer_name, customer_phone, delivery_address, customer_note,
    status, payment_method, payment_status, subtotal, delivery_fee, total
  )
  values(
    v_user_id, trim(p_customer_name), trim(p_customer_phone), trim(p_delivery_address),
    nullif(trim(coalesce(p_customer_note,'')),''), 'pending_approval',
    p_payment_method, 'pending', v_subtotal, 0, v_total
  )
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_quantity := (v_item->>'quantity')::integer;
    select * into v_product
    from public.products
    where id = (v_item->>'product_id')::uuid
      and is_available = true;

    insert into public.order_items(
      order_id, product_id, product_name, unit_price, quantity, line_total
    )
    values(
      v_order_id, v_product.id, v_product.name, v_product.price,
      v_quantity, v_product.price * v_quantity
    );
  end loop;

  insert into public.payments(order_id, user_id, method, amount, status)
  values(v_order_id, v_user_id, p_payment_method, v_total, 'pending');

  return v_order_id;
end;
$function$;

grant usage on schema private to authenticated;
revoke all on function private.create_customer_order_internal(text,text,text,text,text,jsonb)
from public, anon;
grant execute on function private.create_customer_order_internal(text,text,text,text,text,jsonb)
to authenticated;

-- Keep the same public RPC name and argument list used by the website.
create or replace function public.create_customer_order(
  p_customer_name text,
  p_customer_phone text,
  p_delivery_address text,
  p_customer_note text,
  p_payment_method text,
  p_items jsonb
)
returns uuid
language sql
security invoker
set search_path to pg_catalog
as $function$
  select private.create_customer_order_internal(
    p_customer_name,
    p_customer_phone,
    p_delivery_address,
    p_customer_note,
    p_payment_method,
    p_items
  );
$function$;

revoke all on function public.create_customer_order(text,text,text,text,text,jsonb)
from public, anon;
grant execute on function public.create_customer_order(text,text,text,text,text,jsonb)
to authenticated;

-- 2. Enforce kitchen-only update restrictions at database level.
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
    if (to_jsonb(new) - array['status', 'updated_at'])
       is distinct from
       (to_jsonb(old) - array['status', 'updated_at']) then
      raise exception 'Kitchen staff may only update an order status.';
    end if;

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

-- 3. Allow Finance Manager payment verification without granting order-management access.
-- The secure verify_bank_transfer_payment RPC validates the payment record first.
-- Finance staff can then change only payment_status from pending to paid.
-- Kitchen staff retain their restricted status-only workflow above.
create or replace function private.enforce_order_update_permissions()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  if private.has_permission('orders.manage') then
    return new;
  end if;

  -- Finance staff may update only the payment status when the secure
  -- payment-verification RPC has already validated the linked payment.
  if private.has_permission('payments.verify') then
    if (to_jsonb(new) - array['payment_status', 'updated_at'])
       is distinct from
       (to_jsonb(old) - array['payment_status', 'updated_at']) then
      raise exception 'Finance staff may only update an order payment status.';
    end if;

    if new.payment_status is distinct from old.payment_status
       and not (old.payment_status = 'pending' and new.payment_status = 'paid') then
      raise exception 'Finance staff may only mark a pending payment as paid after verification.';
    end if;

    new.updated_at := pg_catalog.now();
    return new;
  end if;

  if private.has_permission('orders.kitchen_update') then
    if (to_jsonb(new) - array['status', 'updated_at'])
       is distinct from
       (to_jsonb(old) - array['status', 'updated_at']) then
      raise exception 'Kitchen staff may only update an order status.';
    end if;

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
