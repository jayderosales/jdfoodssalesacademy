-- Sign in with email + a 4-digit code (owner request 2026-12-22: "easily log in to account using email and 4 digit
-- code"). The code is emailed through our own provider (Brevo), not Supabase's limited built-in mailer.
-- A 4-digit code is short, so the limits do the protecting (enforced in src/lib/login-code.ts, counted here):
--   * a code lasts 10 minutes and allows 5 wrong tries, then it's dead
--   * at most 1 code a minute and 5 an hour per email; at most 20 codes an hour per IP address
--   * 10 wrong tries in an hour for one email blocks code sign-in for that email for the rest of the hour
-- Two-step sign-in (authenticator app) still applies after the code, like after a password.
-- Codes are stored only as an HMAC (keyed with a server secret), never in plain text. Service role only: no
-- policies, so signed-in users and the public can't read or write this table.

create table public.login_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz,
  ip text not null default '',
  created_at timestamptz not null default now()
);
create index on public.login_codes (email, created_at desc);
create index on public.login_codes (ip, created_at desc);
create index on public.login_codes (user_id);
alter table public.login_codes enable row level security;
revoke all on public.login_codes from anon, authenticated;

-- Sign-in log: allow the new method.
alter table public.login_events drop constraint login_events_method_check;
alter table public.login_events add constraint login_events_method_check
  check (method in ('password', 'magic_link', 'email_code', 'invite', 'mfa', 'signout', 'idle_timeout'));

-- Not audited: short-lived secrets (hashed codes); every sign-in attempt is already in login_events.
insert into public.audit_exempt (table_name, reason) values
  ('login_codes', 'Short-lived sign-in codes (hashed); attempts are logged in login_events.');
