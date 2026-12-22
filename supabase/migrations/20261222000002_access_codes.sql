-- Owner decision 2026-12-22: no emailed codes. An admin registers the person's email and assigns a 4-digit access
-- code; the person signs in once with email + code and then sets their own password. login_codes (20261222000001)
-- now holds these admin-assigned codes:
--   * one-time: used once, then they set a password (setting a new code cancels the old one)
--   * valid 7 days
--   * 5 wrong tries kill the code (the admin sets a new one); 10 wrong tries in an hour for one email, or 30 from
--     one internet address, block code sign-in for the rest of the hour (counted from login_events)
alter table public.login_codes add column created_by uuid references public.profiles(id) on delete set null;
create index on public.login_codes (created_by);
create index on public.login_events (ip, at desc) where method = 'email_code' and not success;
create index on public.login_events (email, at desc) where method = 'email_code' and not success;
