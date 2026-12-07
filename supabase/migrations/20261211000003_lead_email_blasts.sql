-- Email blasts to leads: to all leads with an email address, or only leads in chosen stages. Owner's answers
-- 2026-12-07: filter by stage; send to every lead with an email (not only consented), so every email carries an
-- unsubscribe link and unsubscribed addresses are never emailed again. Sent through Resend in batches by the server.

insert into public.permissions (code, module, description, is_restricted) values
  ('sales.campaigns.send', 'sales', 'Write and send email blasts to leads', false)
on conflict (code) do nothing;
insert into public.role_permissions (role_id, permission_code)
select r.id, 'sales.campaigns.send' from public.roles r where r.code in ('sales_head', 'cmo')
on conflict do nothing;

alter table public.leads
  add column email_unsubscribed_at timestamptz,
  add column unsubscribe_token uuid not null default gen_random_uuid();
create unique index leads_unsubscribe_token on public.leads (unsubscribe_token);

create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) >= 2),
  subject text not null default '' check (length(subject) <= 200),
  body text not null default '' check (length(body) <= 20000),
  stages text[] not null default '{}', -- empty = all leads; else lead stages
  status text not null default 'draft' check (status in ('draft', 'sending', 'sent', 'cancelled')),
  recipients_count int not null default 0,
  sent_count int not null default 0,
  failed_count int not null default 0,
  test_sent_at timestamptz,
  queued_at timestamptz,
  finished_at timestamptz,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stages_valid check (stages <@ array['new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'])
);
create index on public.email_campaigns (status, created_at desc);

create table public.email_campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.email_campaigns(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  email text not null,
  name text not null default '',
  company text not null default '',
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts int not null default 0,
  last_error text not null default '',
  claimed_at timestamptz,
  sent_at timestamptz
);
create unique index email_campaign_recipients_once on public.email_campaign_recipients (campaign_id, lower(email));
create index on public.email_campaign_recipients (status, campaign_id);
create index on public.email_campaign_recipients (lead_id);

create trigger touch_email_campaigns before update on public.email_campaigns for each row execute function public.touch_updated_at();

-- Drafts are edited directly (RLS); status moves only through the functions below.
create or replace function public.email_campaign_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'draft'; new.created_by := coalesce(auth.uid(), new.created_by);
    new.recipients_count := 0; new.sent_count := 0; new.failed_count := 0; new.queued_at := null; new.finished_at := null;
    return new;
  end if;
  if coalesce(current_setting('app.campaign_engine', true), 'off') <> 'on' then
    if old.status <> 'draft' then raise exception 'This blast was already sent; it can''t be edited.'; end if;
    if new.status is distinct from old.status or new.recipients_count <> old.recipients_count or new.sent_count <> old.sent_count
       or new.failed_count <> old.failed_count then
      raise exception 'Use Send to send the blast.';
    end if;
  end if;
  return new;
end $$;
create trigger email_campaign_guard before insert or update on public.email_campaigns for each row execute function public.email_campaign_guard();
revoke execute on function public.email_campaign_guard from public, anon, authenticated;

alter table public.email_campaigns enable row level security;
alter table public.email_campaign_recipients enable row level security;
create policy "email_campaigns: senders" on public.email_campaigns for all to authenticated
  using ((select public.has_permission('sales.campaigns.send')) or (select public.can_read_all()))
  with check ((select public.has_permission('sales.campaigns.send')));
create policy "email_campaign_recipients: senders read" on public.email_campaign_recipients for select to authenticated
  using ((select public.has_permission('sales.campaigns.send')) or (select public.can_read_all()));

-- Who would get it: every lead with an email address, not unsubscribed, in the chosen stages (all when none chosen),
-- one email per address.
create or replace function public.campaign_audience_count(p_stages text[]) returns int
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_permission('sales.campaigns.send') then raise exception 'You can''t send email blasts.'; end if;
  return (select count(distinct lower(trim(email))) from public.leads
          where trim(email) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and email_unsubscribed_at is null
            and (coalesce(cardinality(p_stages), 0) = 0 or stage::text = any(p_stages)));
end $$;
revoke execute on function public.campaign_audience_count from public, anon;
grant execute on function public.campaign_audience_count to authenticated;

create or replace function public.send_email_campaign(p_campaign uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c public.email_campaigns; n int;
begin
  if not public.has_permission('sales.campaigns.send') then raise exception 'You can''t send email blasts.'; end if;
  select * into c from public.email_campaigns where id = p_campaign for update;
  if c.id is null then raise exception 'Blast not found.'; end if;
  if c.status <> 'draft' then raise exception 'This blast was already sent.'; end if;
  if length(trim(c.subject)) < 3 or length(trim(c.body)) < 10 then raise exception 'Write the subject and the message first.'; end if;
  insert into public.email_campaign_recipients (campaign_id, lead_id, email, name, company)
  select distinct on (lower(trim(l.email))) p_campaign, l.id, trim(l.email), l.name, l.company
  from public.leads l
  where trim(l.email) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and l.email_unsubscribed_at is null
    and (coalesce(cardinality(c.stages), 0) = 0 or l.stage::text = any(c.stages))
  order by lower(trim(l.email)), l.created_at desc;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'No leads to send to (no email addresses in these stages, or all unsubscribed).'; end if;
  perform set_config('app.campaign_engine', 'on', true);
  update public.email_campaigns set status = 'sending', recipients_count = n, queued_at = now() where id = p_campaign;
  perform set_config('app.campaign_engine', 'off', true);
  return n;
end $$;
revoke execute on function public.send_email_campaign from public, anon;
grant execute on function public.send_email_campaign to authenticated;

create or replace function public.cancel_email_campaign(p_campaign uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_permission('sales.campaigns.send') then raise exception 'You can''t send email blasts.'; end if;
  update public.email_campaign_recipients set status = 'skipped', last_error = 'Blast stopped'
  where campaign_id = p_campaign and status = 'pending';
  perform set_config('app.campaign_engine', 'on', true);
  update public.email_campaigns set status = case when status in ('draft', 'sending') then 'cancelled' else status end,
    finished_at = coalesce(finished_at, now()) where id = p_campaign;
  perform public.refresh_campaign_counts(p_campaign);
  perform set_config('app.campaign_engine', 'off', true);
end $$;

-- Counts and "sent" status from the recipients.
create or replace function public.refresh_campaign_counts(p_campaign uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s int; f int; open int;
begin
  select count(*) filter (where status = 'sent'), count(*) filter (where status = 'failed'), count(*) filter (where status in ('pending', 'sending'))
  into s, f, open from public.email_campaign_recipients where campaign_id = p_campaign;
  perform set_config('app.campaign_engine', 'on', true);
  update public.email_campaigns set sent_count = s, failed_count = f,
    status = case when status = 'sending' and open = 0 then 'sent' else status end,
    finished_at = case when status = 'sending' and open = 0 then now() else finished_at end
  where id = p_campaign;
  perform set_config('app.campaign_engine', 'off', true);
end $$;
revoke execute on function public.refresh_campaign_counts from public, anon, authenticated;
revoke execute on function public.cancel_email_campaign from public, anon;
grant execute on function public.cancel_email_campaign to authenticated;

-- The server sender claims a batch (one sender per recipient), with what it needs to render the email.
create or replace function public.claim_campaign_recipients(p_limit int default 100)
returns table (id uuid, campaign_id uuid, email text, name text, company text, subject text, body text, unsubscribe_token uuid)
language plpgsql security definer set search_path = public as $$
begin
  return query
    with c as (
      update public.email_campaign_recipients r set status = 'sending', claimed_at = now(), attempts = r.attempts + 1
      where r.id in (
        select x.id from public.email_campaign_recipients x join public.email_campaigns k on k.id = x.campaign_id
        where k.status = 'sending' and (x.status = 'pending' or (x.status = 'sending' and x.claimed_at < now() - interval '10 minutes'))
        order by x.campaign_id, x.id limit greatest(1, least(p_limit, 100))
        for update of x skip locked)
      returning r.*
    )
    select c.id, c.campaign_id, c.email, c.name, c.company, k.subject, k.body, coalesce(l.unsubscribe_token, gen_random_uuid())
    from c join public.email_campaigns k on k.id = c.campaign_id left join public.leads l on l.id = c.lead_id;
end $$;
revoke execute on function public.claim_campaign_recipients from public, anon, authenticated;

create or replace function public.finish_campaign_recipients(p_sent uuid[], p_failed uuid[], p_error text default '') returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  update public.email_campaign_recipients set status = 'sent', sent_at = now(), last_error = '' where id = any(coalesce(p_sent, '{}')) and status = 'sending';
  update public.email_campaign_recipients set status = case when attempts >= 3 then 'failed' else 'pending' end, last_error = left(coalesce(p_error, ''), 500)
  where id = any(coalesce(p_failed, '{}')) and status = 'sending';
  for cid in select distinct campaign_id from public.email_campaign_recipients where id = any(coalesce(p_sent, '{}') || coalesce(p_failed, '{}')) loop
    perform public.refresh_campaign_counts(cid);
  end loop;
end $$;
revoke execute on function public.finish_campaign_recipients from public, anon, authenticated;

-- Unsubscribe link (anyone with the link): stops all future blasts to that address.
create or replace function public.unsubscribe_lead(p_token uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare addr text;
begin
  select lower(trim(email)) into addr from public.leads where unsubscribe_token = p_token;
  if addr is null then return false; end if;
  update public.leads set email_unsubscribed_at = coalesce(email_unsubscribed_at, now()) where lower(trim(email)) = addr;
  update public.email_campaign_recipients set status = 'skipped', last_error = 'Unsubscribed' where lower(email) = addr and status = 'pending';
  return true;
end $$;
revoke execute on function public.unsubscribe_lead from public;
grant execute on function public.unsubscribe_lead to anon, authenticated;

select public.enable_audit('email_campaigns', false, array['updated_at', 'sent_count', 'failed_count']);
insert into public.audit_exempt (table_name, reason) values
  ('email_campaign_recipients', 'Delivery log of a blast; the blast itself is audited.')
on conflict do nothing;
