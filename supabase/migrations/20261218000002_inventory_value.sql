-- Inventory value at cost and at SRP, in total and per stock location, for CEO reports (owner request 2026-12-18:
-- "know real time how much inventory is in the warehouse"). Live from stock_balances × moving average cost / SRP.
-- Products without a cost or SRP count as 0 and are counted separately so the gap is visible.

create or replace function public.ceo_inventory_value() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  totals jsonb;
  per_loc jsonb;
begin
  perform public.require_ceo_reports();

  with stock as (
    select sb.location_id, sb.product_id, sum(sb.on_hand) as qty
    from public.stock_balances sb
    where sb.on_hand > 0
    group by sb.location_id, sb.product_id
  ), valued as (
    select s.location_id, s.product_id, s.qty,
           round(s.qty * coalesce(pc.avg_cost, 0), 2) as cost_value,
           round(s.qty * coalesce(p.srp, 0), 2) as srp_value,
           coalesce(pc.avg_cost, 0) = 0 as no_cost,
           p.srp is null or p.srp = 0 as no_srp
    from stock s
    join public.products p on p.id = s.product_id
    left join public.product_costs pc on pc.product_id = s.product_id
  )
  select
    jsonb_build_object(
      'cost', coalesce(sum(cost_value), 0),
      'srp', coalesce(sum(srp_value), 0),
      'products', count(distinct product_id),
      'no_cost', count(distinct product_id) filter (where no_cost),
      'no_srp', count(distinct product_id) filter (where no_srp)),
    coalesce((
      select jsonb_agg(jsonb_build_object('location_id', l.id, 'name', l.name, 'cost', x.cost, 'srp', x.srp, 'products', x.products) order by x.srp desc, l.name)
      from (
        select location_id, sum(cost_value) as cost, sum(srp_value) as srp, count(distinct product_id) as products
        from valued group by location_id
      ) x join public.locations l on l.id = x.location_id
    ), '[]'::jsonb)
  into totals, per_loc
  from valued;

  return totals || jsonb_build_object('locations', per_loc, 'as_of', now());
end $$;

revoke execute on function public.ceo_inventory_value() from public, anon;
grant execute on function public.ceo_inventory_value() to authenticated;
