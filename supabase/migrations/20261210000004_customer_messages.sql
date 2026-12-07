-- Customer messages: shop customers get an email when their order is placed and at each important step (payment
-- confirmed, ready for the courier, shipped, delivered, cancelled). Status changes queue one message per order and
-- step (never twice); the server renders and sends them through Resend. Email is required at checkout from now on.
-- Text messages (SMS) are planned for "order placed" and "payment confirmed" once an SMS provider is chosen, so the
-- channel column already allows it.

create table public.customer_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sales_orders(id) on delete cascade,
  customer_id uuid references public.customers(id),
  channel text not null default 'email' check (channel in ('email', 'sms')),
  to_address text not null check (length(trim(to_address)) >= 3),
  event text not null check (event in ('order_placed', 'payment_confirmed', 'ready', 'dispatched', 'delivered', 'cancelled')),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts int not null default 0,
  last_error text not null default '',
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (order_id, event, channel)
);
create index on public.customer_messages (status, created_at);
create index on public.customer_messages (customer_id);

alter table public.customer_messages enable row level security;
-- staff who can see the order can see what was sent to the customer; writes only through the functions below
create policy "customer_messages: read" on public.customer_messages for select to authenticated
  using ((select public.has_permission('sales.view_all')) or (select public.can_read_all()) or public.can_view_order(order_id));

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
  on conflict (order_id, event, channel) do nothing;
  return null;
end $$;
create trigger queue_customer_message after insert or update of status on public.sales_orders
  for each row execute function public.queue_customer_message();
revoke execute on function public.queue_customer_message from public, anon, authenticated;

-- The sender claims a batch so two senders never send the same message (stale claims are retried after 10 minutes).
-- Messages older than 3 days are skipped rather than sent late. Service role only.
create or replace function public.claim_customer_messages(p_limit int default 20) returns setof public.customer_messages
language plpgsql security definer set search_path = public as $$
begin
  update public.customer_messages set status = 'skipped', last_error = 'Not sent within 3 days (email not set up?)'
  where status in ('pending', 'sending') and created_at < now() - interval '3 days';
  return query
    update public.customer_messages m set status = 'sending', claimed_at = now(), attempts = m.attempts + 1
    where m.id in (
      select id from public.customer_messages
      where status = 'pending' or (status = 'sending' and claimed_at < now() - interval '10 minutes')
      order by created_at limit greatest(1, least(p_limit, 100))
      for update skip locked)
    returning m.*;
end $$;
revoke execute on function public.claim_customer_messages from public, anon, authenticated;

create or replace function public.finish_customer_message(p_id uuid, p_ok boolean, p_error text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.customer_messages set
    status = case when p_ok then 'sent' when attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() end,
    last_error = case when p_ok then '' else left(coalesce(p_error, ''), 500) end
  where id = p_id and status = 'sending';
end $$;
revoke execute on function public.finish_customer_message from public, anon, authenticated;

-- Put a message back to pending (e.g. email isn't configured yet), without counting it as an attempt.
create or replace function public.release_customer_message(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.customer_messages set status = 'pending', attempts = greatest(attempts - 1, 0), claimed_at = null where id = p_id and status = 'sending'
$$;
revoke execute on function public.release_customer_message from public, anon, authenticated;

insert into public.audit_exempt (table_name, reason) values
  ('customer_messages', 'Delivery log of customer emails; the order itself is audited.')
on conflict do nothing;

-- Logo and company name for public pages and customer emails (Settings → Branding). Nothing private.
create or replace function public.public_branding() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('logo_path', s.logo_path, 'company_name', s.company_name) from public.app_settings s limit 1
$$;
revoke execute on function public.public_branding from public;
grant execute on function public.public_branding to anon, authenticated;
