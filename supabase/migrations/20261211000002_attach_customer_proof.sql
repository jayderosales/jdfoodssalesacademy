-- A customer who already sent a payment (e.g. a reference number) can still upload the proof photo while it's being
-- checked: the photo attaches to their waiting payment instead of creating a second payment. With no waiting payment,
-- a new pending payment is recorded as before. Finance is notified either way.
create or replace function public.submit_shop_payment_proof(p_number text, p_mobile text, p_path text, p_reference text, p_amount numeric,
                                                             p_method text default 'bank_transfer')
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  st jsonb := public.shop_order_status(p_number, p_mobile);
  o public.sales_orders;
  pid uuid;
  attached boolean := false;
begin
  if st is null then raise exception 'Order not found. Check the order number and mobile number.'; end if;
  select * into o from public.sales_orders where number = upper(trim(p_number));
  if o.status <> 'awaiting_payment' then raise exception 'This order isn''t waiting for payment.'; end if;
  if p_path is null or p_path not like o.number || '/%' then raise exception 'The proof of payment doesn''t belong to this order.'; end if;
  if coalesce(p_method, '') not in ('bank_transfer', 'gcash', 'maya') then raise exception 'Choose bank transfer, GCash or Maya.'; end if;

  -- the customer's waiting payment, newest first: attach (or replace) the photo there
  select id into pid from public.payments
  where order_id = o.id and status = 'pending' and from_customer
  order by created_at desc limit 1;
  if pid is not null then
    perform set_config('app.sales_engine', 'on', true);
    update public.payments set proof_path = p_path,
      reference = case when coalesce(trim(p_reference), '') <> '' and reference in ('', 'Proof photo') then left(trim(p_reference), 60) else reference end
    where id = pid;
    perform set_config('app.sales_engine', 'off', true);
    attached := true;
  else
    if p_amount is null or p_amount <= 0 or p_amount > o.total * 2 then raise exception 'Enter the amount you paid.'; end if;
    if (select count(*) from public.payments where order_id = o.id and status = 'pending') >= 3 then
      raise exception 'We already have payments to check for this order. We''ll update you soon.';
    end if;
    insert into public.payments (number, customer_id, order_id, method, amount, reference, from_customer, proof_path)
    values ('', o.customer_id, o.id, p_method, p_amount, coalesce(nullif(left(trim(coalesce(p_reference, '')), 60), ''), 'Proof photo'), true, p_path)
    returning id into pid;
  end if;
  perform public.emit_event('payment.submitted', 'payments', pid::text,
    jsonb_build_object('recipients', to_jsonb(public.users_with_role('accounting_officer') || public.users_with_role('cfo')),
                       'amount', to_char(coalesce((select amount from public.payments where id = pid), 0), 'FM999,999,990.00'),
                       'method', case when attached then 'proof photo added' else p_method || ' (proof photo)' end, 'href', '/sales/payments'));
  return pid;
end $$;
revoke execute on function public.submit_shop_payment_proof from public, anon, authenticated;

-- Staff attach a receipt photo (stored by the server under staff/<payment id>/) to a payment still waiting to be
-- confirmed: whoever can record or confirm payments and can see the payment.
create or replace function public.attach_payment_proof(p_payment uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare p public.payments;
begin
  if not (public.has_permission('sales.payments.record') or public.has_permission('sales.payments.confirm')) then
    raise exception 'You can''t add proof to payments.';
  end if;
  select * into p from public.payments where id = p_payment for update;
  if p.id is null or not (public.has_permission('sales.payments.confirm') or public.has_permission('sales.view_all') or p.received_by = auth.uid()
                          or (p.order_id is not null and public.can_view_order(p.order_id))) then
    raise exception 'Payment not found.';
  end if;
  if p.status <> 'pending' then raise exception 'Proof can only be added while the payment is waiting to be confirmed.'; end if;
  if p_path is null or p_path not like 'staff/' || p_payment::text || '/%' then raise exception 'That file doesn''t belong to this payment.'; end if;
  perform set_config('app.sales_engine', 'on', true);
  update public.payments set proof_path = p_path where id = p_payment;
  perform set_config('app.sales_engine', 'off', true);
end $$;
revoke execute on function public.attach_payment_proof from public, anon;
grant execute on function public.attach_payment_proof to authenticated;
