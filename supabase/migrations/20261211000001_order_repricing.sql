-- Sales repricing. Price lists get a "% off SRP" (Reseller 15% off, …); a fixed price per product on the list still
-- wins (Sales → Prices sheet). Sales staff can reprice an order before it's paid: apply another price list (the
-- customer is a reseller, distributor or corporate account) and/or a negotiated price or discount per line. Reps may go
-- up to rep_max_discount_pct below the price list on their own (setting, default 10%); bigger discounts need someone
-- with sales.orders.discount (sales head, CEO). Shop customers get an email with the new total.

alter table public.price_lists add column discount_pct numeric(5, 2) not null default 0 check (discount_pct between 0 and 90);
alter table public.sales_orders add column price_list_id uuid references public.price_lists(id);
create index on public.sales_orders (price_list_id);
alter table public.app_settings add column rep_max_discount_pct numeric(5, 2) not null default 10 check (rep_max_discount_pct between 0 and 100);

-- Price for a customer, optionally on a specific price list (order override):
-- customer price → list fixed price (qty breaks, dates) → list % off SRP → SRP.
create or replace function public.resolve_price_in(p_customer uuid, p_product uuid, p_qty numeric, p_date date, p_price_list uuid)
returns table (price numeric, source text)
language plpgsql stable security definer set search_path = public as $$
declare
  d date := coalesce(p_date, public.manila_today());
  pl uuid := p_price_list;
  v numeric;
  srp numeric;
  pct numeric;
begin
  if p_customer is not null then
    select cp.price into v from public.customer_prices cp
    where cp.customer_id = p_customer and cp.product_id = p_product and cp.valid_from <= d and (cp.valid_to is null or cp.valid_to >= d)
    order by cp.valid_from desc limit 1;
    if v is not null then price := v; source := 'customer'; return next; return; end if;
    if pl is null then select price_list_id into pl from public.customers where id = p_customer; end if;
  end if;
  if pl is not null then
    select i.price into v from public.price_list_items i
    where i.price_list_id = pl and i.product_id = p_product and i.min_qty <= coalesce(p_qty, 1)
      and i.valid_from <= d and (i.valid_to is null or i.valid_to >= d)
    order by i.min_qty desc, i.valid_from desc limit 1;
    if v is not null then price := v; source := (select code from public.price_lists where id = pl); return next; return; end if;
  end if;
  select p.srp into srp from public.products p where p.id = p_product;
  if srp is null then raise exception 'This product has no price yet.'; end if;
  if pl is not null then
    select discount_pct into pct from public.price_lists where id = pl;
    if coalesce(pct, 0) > 0 then
      price := round(srp * (1 - pct / 100), 2); source := (select code from public.price_lists where id = pl); return next; return;
    end if;
  end if;
  price := srp; source := 'SRP';
  return next;
end $$;
revoke execute on function public.resolve_price_in from public, anon;
grant execute on function public.resolve_price_in to authenticated;

-- Same rules for callers that use the customer's own list.
create or replace function public.resolve_price(p_customer uuid, p_product uuid, p_qty numeric default 1, p_date date default null)
returns table (price numeric, source text)
language sql stable security definer set search_path = public as $$
  select * from public.resolve_price_in(p_customer, p_product, p_qty, p_date, null)
$$;

-- Order lines: priced from the order's price list (or the customer's); changes allowed in drafts, or through the
-- repricing function on placed-but-unpaid orders. Discount limit for reps.
create or replace function public.sales_line_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  rp record;
  prod public.products;
  below numeric;
  lim numeric;
begin
  select * into o from public.sales_orders where id = new.order_id;
  if o.status <> 'draft' and coalesce(current_setting('app.sales_engine', true), 'off') <> 'on' then
    raise exception 'Order lines can only be changed while the order is a draft.';
  end if;
  select * into prod from public.products where id = new.product_id;
  if not prod.active then raise exception '% is inactive.', prod.sku; end if;
  if (select whole_only from public.units where code = prod.base_unit) and new.qty <> trunc(new.qty) then
    raise exception 'Quantity of % must be a whole number of %.', prod.sku, prod.base_unit;
  end if;
  select * into rp from public.resolve_price_in(o.customer_id, new.product_id, new.qty, coalesce(o.placed_at, now())::date, o.price_list_id);
  new.list_price := rp.price;
  if new.unit_price is null then
    new.unit_price := rp.price;
    new.price_source := rp.source;
  elsif new.unit_price <> rp.price then
    new.price_source := 'manual';
  else
    new.price_source := rp.source;
  end if;
  if new.discount_pct < 0 or new.discount_pct > 100 then raise exception 'Discount must be 0 to 100%%.'; end if;
  -- how far below the price list the line ends up
  below := case when new.list_price > 0 then round((1 - (new.unit_price * (1 - new.discount_pct / 100)) / new.list_price) * 100, 2) else 0 end;
  if below > 0 and auth.uid() is not null and not public.has_permission('sales.orders.discount') then
    lim := coalesce((select rep_max_discount_pct from public.app_settings limit 1), 0);
    if not public.has_permission('sales.orders.create') or below > lim then
      raise exception '%', format('You can give up to %s%% below the price list (₱%s). %s would be %s%% off: ask the sales head.',
        trim_scale(lim), new.list_price, prod.sku, trim_scale(below));
    end if;
  end if;
  new.line_total := round(new.qty * new.unit_price * (1 - new.discount_pct / 100), 2);
  return new;
end $$;

-- Reprice an order before it's paid: price list (null = the customer's own) and per-line price / discount.
-- p_lines: [{"line_id": "...", "unit_price": 120 | null (= list price), "discount_pct": 5}]. Lines not listed keep
-- their discount and are re-priced from the list. Returns the new total.
create or replace function public.reprice_sales_order(p_order uuid, p_price_list uuid, p_lines jsonb default '[]') returns numeric
language plpgsql security definer set search_path = public as $$
declare
  o public.sales_orders;
  l record;
  x jsonb;
  old_total numeric;
  new_total numeric;
begin
  select * into o from public.sales_orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if not public.has_permission('sales.orders.create')
     or not (public.has_permission('sales.view_all') or o.created_by = auth.uid() or o.rep_id = auth.uid() or o.channel = 'shop') then
    raise exception 'You can''t change prices on this order.';
  end if;
  if o.status not in ('draft', 'credit_review', 'awaiting_payment') then
    raise exception 'Prices can only be changed before the order is paid and confirmed (this one is %).', replace(o.status, '_', ' ');
  end if;
  if exists (select 1 from public.payments where order_id = p_order and status = 'confirmed') then
    raise exception 'This order already has a confirmed payment, so its prices can''t change.';
  end if;
  if p_price_list is not null and not exists (select 1 from public.price_lists where id = p_price_list and active) then
    raise exception 'Choose an active price list.';
  end if;
  old_total := o.total;
  perform set_config('app.sales_engine', 'on', true);
  update public.sales_orders set price_list_id = p_price_list where id = p_order;
  for l in select id, discount_pct from public.sales_order_lines where order_id = p_order loop
    select value into x from jsonb_array_elements(coalesce(p_lines, '[]')) where value->>'line_id' = l.id::text limit 1;
    update public.sales_order_lines set
      unit_price = nullif(x->>'unit_price', '')::numeric, -- null → priced from the list by the trigger
      discount_pct = coalesce(nullif(x->>'discount_pct', '')::numeric, case when x is null then l.discount_pct else 0 end)
    where id = l.id;
  end loop;
  perform set_config('app.sales_engine', 'off', true);
  select total into new_total from public.sales_orders where id = p_order;
  if o.channel = 'shop' and o.status = 'awaiting_payment' and new_total <> old_total then
    insert into public.customer_messages (order_id, customer_id, channel, to_address, event)
    select o.id, o.customer_id, 'email', addr, 'order_updated'
    from (select coalesce(nullif(trim(o.ship_to->>'email'), ''), (select nullif(trim(email), '') from public.customers where id = o.customer_id)) addr) a
    where addr is not null;
  end if;
  return new_total;
end $$;
revoke execute on function public.reprice_sales_order from public, anon;
grant execute on function public.reprice_sales_order to authenticated;

-- "Order updated" emails can repeat (one per repricing); every other step still sends once.
alter table public.customer_messages drop constraint customer_messages_order_id_event_channel_key;
alter table public.customer_messages drop constraint customer_messages_event_check;
alter table public.customer_messages add constraint customer_messages_event_check
  check (event in ('order_placed', 'order_updated', 'payment_confirmed', 'ready', 'dispatched', 'delivered', 'cancelled'));
create unique index customer_messages_once on public.customer_messages (order_id, event, channel) where event <> 'order_updated';

create or replace function public.queue_customer_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare ev text; addr text;
begin
  if new.channel <> 'shop' then return null; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  ev := case new.status
    when 'awaiting_payment' then 'order_placed'
    when 'confirmed' then 'payment_confirmed'
    when 'ready_for_pickup' then 'ready'
    when 'dispatched' then 'dispatched'
    when 'delivered' then 'delivered'
    when 'cancelled' then 'cancelled'
  end;
  if ev is null then return null; end if;
  addr := coalesce(nullif(trim(new.ship_to->>'email'), ''), (select nullif(trim(email), '') from public.customers where id = new.customer_id));
  if addr is null then return null; end if;
  insert into public.customer_messages (order_id, customer_id, channel, to_address, event)
  values (new.id, new.customer_id, 'email', addr, ev)
  on conflict (order_id, event, channel) where event <> 'order_updated' do nothing;
  return null;
end $$;
