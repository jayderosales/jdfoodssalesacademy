-- Every placed order (online shop or staff, prepaid or credit) alerts the top executives (CEO, COO, CFO, CMO) in the
-- app and by email. Owner's request 2026-12-07: "I don't receive notifications of orders; send them to top executive
-- emails". Until now only the sales head and operations manager were told, in the app only, and nothing sent the
-- notification emails that rules asked for. This adds the email sender's database side and switches email on.

-- ---------------------------------------------------------------- who the executives are (config, not code)
alter table public.app_settings
  add column executive_roles text[] not null default array['ceo', 'coo', 'cfo', 'cmo'];

create or replace function public.executive_user_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct ur.user_id), array[]::uuid[])
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id and r.active
  join public.profiles p on p.id = ur.user_id and p.status = 'active'
  where r.code = any (coalesce((select executive_roles from public.app_settings limit 1), array['ceo']))
$$;
revoke execute on function public.executive_user_ids from public, anon, authenticated;

-- ---------------------------------------------------------------- the alert
insert into public.notification_rules (event_type, label, title_template, body_template, href_template, email, priority) values
  ('sales.order_received', 'New order received (executives)', 'New order {{number}}: ₱{{total}}',
   '{{customer}} ordered ₱{{total}} ({{channel}}). Status: {{status}}.', '{{href}}', true, 'normal')
on conflict (event_type) do nothing;

create or replace function public.alert_executives_new_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare cust text;
begin
  if old.placed_at is null and new.placed_at is not null then
    select name into cust from public.customers where id = new.customer_id;
    perform public.emit_event('sales.order_received', 'sales_orders', new.id::text,
      jsonb_build_object('recipients', to_jsonb(public.executive_user_ids()),
                         'number', new.number, 'customer', coalesce(cust, 'A customer'),
                         'total', to_char(new.total, 'FM999,999,990.00'),
                         'channel', case new.channel::text when 'shop' then 'online shop' else new.channel::text end,
                         'status', 'placed',
                         'href', '/sales/orders/' || new.id));
  end if;
  return null;
end $$;
revoke execute on function public.alert_executives_new_order from public, anon, authenticated;
create trigger alert_executives_new_order after update of placed_at on public.sales_orders
  for each row execute function public.alert_executives_new_order();

-- ---------------------------------------------------------------- notification email sender (server side)
alter table public.notifications drop constraint if exists notifications_email_status_check;
alter table public.notifications add constraint notifications_email_status_check
  check (email_status in ('none', 'pending', 'sending', 'sent', 'failed', 'skipped'));
alter table public.notifications
  add column email_attempts int not null default 0,
  add column email_claimed_at timestamptz;

-- The server claims waiting emails (one sender each). Older than 3 days: skipped (stale news).
create or replace function public.claim_notification_emails(p_limit int default 50)
returns table (id uuid, email text, full_name text, title text, body text, href text)
language plpgsql security definer set search_path = public as $$
begin
  update public.notifications set email_status = 'skipped', email_error = 'Too old to email'
  where email_status = 'pending' and created_at < now() - interval '3 days';
  return query
    with c as (
      update public.notifications n set email_status = 'sending', email_claimed_at = now(), email_attempts = n.email_attempts + 1
      where n.id in (
        select x.id from public.notifications x
        where x.email_status = 'pending' or (x.email_status = 'sending' and x.email_claimed_at < now() - interval '10 minutes')
        order by x.created_at limit greatest(1, least(p_limit, 100))
        for update skip locked)
      returning n.*
    )
    select c.id, p.email, p.full_name, c.payload->>'title', c.payload->>'body', c.href
    from c join public.profiles p on p.id = c.user_id;
end $$;
revoke execute on function public.claim_notification_emails from public, anon, authenticated;

create or replace function public.finish_notification_email(p_id uuid, p_ok boolean, p_error text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.notifications set
    email_status = case when p_ok then 'sent' when email_attempts >= 3 then 'failed' else 'pending' end,
    email_error = case when p_ok then '' else left(coalesce(p_error, ''), 500) end
  where id = p_id and email_status = 'sending';
end $$;
revoke execute on function public.finish_notification_email from public, anon, authenticated;

-- Email on: the server only sends once Resend is set up; until then emails wait (and lapse after 3 days).
update public.app_settings set email_enabled = true;
