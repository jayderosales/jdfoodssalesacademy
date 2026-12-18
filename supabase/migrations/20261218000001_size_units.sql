-- Package-size units (owner request 2026-12-18): gallon, liter, 500ml, 350ml, 60ml.
-- Each sauce size is its own product counted in bottles (P1-GAL, P1-1L, P1-500ML…), so a "gallon" of P1-GAL is
-- one bottle. Unit codes may now contain digits (500ml); each new unit is linked to the matching bottle products
-- with factor 1 so production reports, receipts and counts accept it.

alter table public.units drop constraint units_code_check;
alter table public.units add constraint units_code_check check (code ~ '^[a-z0-9]{1,12}$' and code ~ '[a-z]');

insert into public.units (code, name, kind, whole_only) values
  ('gallon', 'gallon (1 gal bottle)', 'count', true),
  ('liter', 'liter (1 L bottle)', 'count', true),
  ('500ml', '500 ml bottle', 'count', true),
  ('350ml', '350 ml bottle', 'count', true),
  ('60ml', '60 ml bottle', 'count', true)
on conflict (code) do nothing;

insert into public.product_units (product_id, unit_code, factor)
select p.id, s.unit, 1
from public.products p
join (values
  ('gallon', '-GAL$', '\m1 ?gal'),
  ('liter', '-1L$', '\m1 ?(l|liter|litre)\M'),
  ('500ml', '-500ML$', '\m500 ?ml'),
  ('350ml', '-350ML$', '\m350 ?ml'),
  ('60ml', '-60ML$', '\m60 ?ml')
) as s(unit, sku_re, name_re) on p.sku ~ s.sku_re or p.name ~* s.name_re
where p.base_unit = 'bottle'
on conflict (product_id, unit_code) do nothing;
