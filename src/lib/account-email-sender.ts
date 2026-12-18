import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deliver } from "@/lib/email";
import { siteUrl } from "@/lib/safe-redirect";
import { accountEmail, accountLink, type AccountEmailKind } from "@/lib/account-emails";

type Result = { userId?: string; sent: boolean; error?: string };

/**
 * Makes an invite or password-setup link with the admin API (no email from Supabase) and mails it through Brevo.
 * Call only after checking the caller may manage users. An invite creates the account (like inviteUserByEmail).
 */
export async function sendAccountEmail(
  admin: SupabaseClient,
  kind: AccountEmailKind,
  email: string,
  name?: string | null,
): Promise<Result> {
  const { data, error } = await admin.auth.admin.generateLink({ type: kind, email });
  if (error) return { sent: false, error: error.message };
  const hashed = data.properties?.hashed_token;
  if (!hashed) return { userId: data.user?.id, sent: false, error: "No sign-in link was returned." };
  const link = accountLink(siteUrl(), hashed, kind);
  const mail = accountEmail(kind, link, name);
  const r = await deliver({ to: email, ...mail });
  return { userId: data.user?.id, sent: r.sent, error: r.error };
}
