-- Cost of goods sold by product for CEO reports (owner request 2026-12-18: "where can I find the total cost of goods
-- sold… shown in the CEO report that can be extracted"). From the stock ledger: each sale dispatch carries the moving
-- average cost at that moment (stock_movement_costs); customer returns put cost back. Sales are the released orders'
-- line totals in the same dates (same basis as the other CEO sales figures). The books' cost-of-sales accounts are
-- shown beside it on the page from trial_balance.

create or replace function public.ceo_cogs(p_from date, p_to date)
returns table (product_id uuid, sku text, name text, brand text, unit text, qty_sold numeric, sales numeric, cogs numeric, no_cost boolean)
language plpgsql stable security invoker set search_path = public as $$
begin
  perform public.require_ceo_reports();
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose a valid date range.'; end if;
  return query
    with moves as (
      select m.product_id,
             -sum(m.qty) as qty,
             -sum(coalesce(c.value, 0)) as cost,
             bool_or(coalesce(c.unit_cost, 0) = 0 and m.movement_type = 'sale_dispatch') as zero_cost
      from public.stock_movements m
      left join public.stock_movement_costs c on c.movement_id = m.id
      where m.movement_type in ('sale_dispatch', 'return_in') and m.doc_table = 'sales_orders'
        and (m.created_at at time zone 'Asia/Manila')::date between p_from and p_to
      group by m.product_id
    ), sold as (
      select l.product_id, sum(l.line_total) as amount
      from public.ceo_released_orders o join public.sales_order_lines l on l.order_id = o.id
      where o.sale_date between p_from and p_to
      group by l.product_id
    )
    select p.id, p.sku, p.name, coalesce(b.name, ''), p.base_unit,
           coalesce(mv.qty, 0), coalesce(s.amount, 0), round(coalesce(mv.cost, 0), 2), coalesce(mv.zero_cost, false)
    from (select x.product_id from moves x union select y.product_id from sold y) k
    join public.products p on p.id = k.product_id
    left join public.brands b on b.id = p.brand_id
    left join moves mv on mv.product_id = k.product_id
    left join sold s on s.product_id = k.product_id
    order by round(coalesce(mv.cost, 0), 2) desc, coalesce(s.amount, 0) desc, p.sku;
end $$;

revoke execute on function public.ceo_cogs(date, date) from public, anon;
grant execute on function public.ceo_cogs(date, date) to authenticated;
