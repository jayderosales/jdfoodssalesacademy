-- Customer emails for every order, not only online-shop orders (owner's request 2026-12-07: "also send notification
-- to customer email"). Staff-entered orders (phone, field, walk-in…) now email the customer at each step too, using
-- the order's email or the customer's email on file. Credit orders, which skip "waiting for payment", get an
-- "order confirmed" email instead of "payment confirmed".

alter table public.customer_messages drop constraint customer_messages_event_check;
alter table public.customer_messages add constraint customer_messages_event_check
  check (event in ('order_placed', 'order_confirmed', 'order_updated', 'payment_confirmed', 'ready', 'dispatched', 'delivered', 'cancelled'));

create or replace function public.queue_customer_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare ev text; addr text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
  ev := case new.status
    when 'awaiting_payment' then 'order_placed'
    when 'confirmed' then
      case when new.payment_mode <> 'prepaid' and (tg_op = 'INSERT' or old.status in ('draft', 'credit_review')) then 'order_confirmed'
           else 'payment_confirmed' end
    when 'ready_for_pickup' then 'ready'
    when 'dispatched' then 'dispatched'
    when 'delivered' then 'delivered'
    when 'cancelled' then 'cancelled'
  end;
  if ev is null then return null; end if;
  addr := coalesce(nullif(trim(new.ship_to->>'email'), ''), (select nullif(trim(email), '') from public.customers where id = new.customer_id));
  if addr is null or addr !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return null; end if;
  insert into public.customer_messages (order_id, customer_id, channel, to_address, event)
  values (new.id, new.customer_id, 'email', addr, ev)
  on conflict (order_id, event, channel) where event <> 'order_updated' do nothing;
  return null;
end $$;
