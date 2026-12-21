-- Sales reports for CEO reports (owner request 2026-12-21: sales summary, by item, by category, by employee, by payment
-- type, receipts and discounts, like a POS back office). Same basis as the other CEO sales figures: an order counts as a
-- sale on the day it's released for delivery (Ready for pickup), amounts VAT-inclusive as invoiced.
--   gross    = qty × price-list price (never below what was charged)
--   net      = line total (what the customer pays for the line)
--   discount = gross − net, with a plain-English kind
--   cogs     = cost of the lots picked for the line, at the average cost when the order was released
-- Payment types come from confirmed payments by the date received (money in, not sales).

create or replace function public.sales_report_lines(p_from date, p_to date)
returns table (
  order_id uuid, number text, sale_date date, released_at timestamptz, customer_id uuid, customer_name text, channel text,
  rep_name text, payment_mode text, order_total numeric, order_paid numeric, order_discount numeric,
  product_id uuid, sku text, product_name text, category text, brand text, qty numeric,
  gross numeric, net numeric, discount numeric, discount_kind text, cogs numeric, no_cost boolean)
language plpgsql stable security invoker set search_path = public as $$
begin
  perform public.require_ceo_reports();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid date range.'; end if;
  return query
    select o.id, so.number, o.sale_date, so.ready_at, o.customer_id, c.name, so.channel,
           coalesce(nullif(pr.full_name, ''), 'No rep (shop / office)'), so.payment_mode, so.total, so.paid_amount, so.discount_total,
           p.id, p.sku, p.name, coalesce(pc.name, 'No category'), coalesce(b.name, 'No brand'), l.qty,
           greatest(round(l.qty * l.list_price, 2), l.line_total), l.line_total,
           greatest(round(l.qty * l.list_price, 2), l.line_total) - l.line_total,
           case
             when l.discount_pct > 0 then 'Discount ' || trim(to_char(l.discount_pct, 'FM990.##')) || '%'
             when round(l.qty * l.list_price, 2) <= l.line_total then null
             when l.price_source = 'manual' then 'Price changed on the order'
             when l.price_source = '' then 'Lower price'
             else initcap(replace(l.price_source, '_', ' ')) || ' price'
           end,
           coalesce(k.cost, 0), coalesce(k.zero_cost, true)
    from public.ceo_released_orders o
    join public.sales_orders so on so.id = o.id
    join public.customers c on c.id = o.customer_id
    left join public.profiles pr on pr.id = o.rep_id
    join public.sales_order_lines l on l.order_id = o.id
    join public.products p on p.id = l.product_id
    left join public.product_categories pc on pc.id = p.category_id
    left join public.brands b on b.id = p.brand_id
    left join lateral (
      select -sum(coalesce(mc.value, 0)) as cost, bool_or(coalesce(mc.unit_cost, 0) = 0) as zero_cost
      from public.sales_order_allocations a
      left join public.stock_movement_costs mc on mc.movement_id = a.movement_id
      where a.line_id = l.id
    ) k on true
    where o.sale_date between p_from and p_to
    order by so.ready_at, so.number, p.sku;
end $$;

create or replace function public.sales_report_payments(p_from date, p_to date)
returns table (method text, payments bigint, amount numeric)
language plpgsql stable security invoker set search_path = public as $$
begin
  perform public.require_ceo_reports();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid date range.'; end if;
  return query
    select py.method, count(*), sum(py.amount)
    from public.payments py
    where py.status = 'confirmed' and py.paid_on between p_from and p_to
    group by py.method
    order by sum(py.amount) desc;
end $$;

revoke execute on function public.sales_report_lines(date, date), public.sales_report_payments(date, date) from public, anon;
grant execute on function public.sales_report_lines(date, date), public.sales_report_payments(date, date) to authenticated;
