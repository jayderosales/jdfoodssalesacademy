"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient, createClient, serviceKeyMissing } from "@/lib/supabase/server";
import { emailConfigured } from "@/lib/email";
import { CODE_LENGTH, MAX_TRIES_PER_CODE, canTryCode, checkAttempt, cleanCode, codeMatches } from "@/lib/login-code";
import { sendAccountEmail } from "@/lib/account-email-sender";
import { safeNext, siteUrl } from "@/lib/safe-redirect";
import { afterSignIn, recordLogin, requestInfo } from "@/lib/security";

export type FormState = { error?: string; message?: string };

const email = z.string().trim().toLowerCase().email("Enter a valid email address.");

export async function signInWithPassword(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z.object({ email, password: z.string().min(1, "Enter your password.") }).safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) {
    await recordLogin({ userId: null, email: parsed.data.email, method: "password", success: false, reason: error?.code ?? "invalid_credentials" });
    return { error: "Wrong email or password." };
  }
  await recordLogin({ userId: data.user.id, email: parsed.data.email, method: "password", success: true });
  await afterSignIn(data.user.id, parsed.data.email);

  redirect(safeNext(form.get("next") as string | null));
}

export async function sendMagicLink(_: FormState, form: FormData): Promise<FormState> {
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const next = safeNext(form.get("next") as string | null);
  const supabase = await createClient();
  await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: false, emailRedirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  // Same message whether or not the account exists (don't reveal who has accounts).
  return { message: "If that email has an account, a sign-in link is on its way. Check your inbox." };
}

export async function sendPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const parsed = email.safeParse(form.get("email"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  if (emailConfigured() && !serviceKeyMissing()) {
    // Through our own email (Brevo), not Supabase's built-in sender (a few emails an hour). Only for an existing
    // account; the reply is the same either way so it doesn't reveal who has one.
    const admin = createAdminClient();
    const { data: prof } = await admin.from("profiles").select("full_name").eq("email", parsed.data).maybeSingle();
    if (prof) {
      const r = await sendAccountEmail(admin, "recovery", parsed.data, (prof as { full_name?: string }).full_name);
      if (!r.sent) console.error(`Password reset email to ${parsed.data} failed: ${r.error}`);
    }
    return { message: "If that email has an account, a password reset link is on its way." };
  }
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${siteUrl()}/auth/callback?next=/account`,
  });
  return { message: "If that email has an account, a password reset link is on its way." };
}

// ---------------------------------------------------------------- email + 4-digit access code (set by an admin)
/**
 * Sign in once with the email and the 4-digit access code an admin assigned (Admin → Users), then set a password.
 * Nothing is emailed. Two-step sign-in (if set up) still applies, as after a password.
 */
export async function signInWithCode(_: FormState, form: FormData): Promise<FormState> {
  const parsedEmail = email.safeParse(form.get("email"));
  if (!parsedEmail.success) return { error: parsedEmail.error.issues[0].message };
  const addr = parsedEmail.data;
  const code = cleanCode(form.get("code"));
  if (!code) return { error: `Enter the ${CODE_LENGTH}-digit code your admin gave you.` };
  if (serviceKeyMissing()) return { error: "Access codes aren't available right now. Ask your admin for help." };
  const admin = createAdminClient();
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const { ip } = await requestInfo();
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();

  const failedQuery = (col: "email" | "ip", v: string) =>
    admin.from("login_events").select("id", { count: "exact", head: true }).eq("method", "email_code").eq("success", false).eq(col, v).gte("at", hourAgo);
  const [byEmail, byIp] = await Promise.all([failedQuery("email", addr), ip ? failedQuery("ip", ip) : Promise.resolve({ count: 0 })]);
  const allowed = canTryCode({ emailLastHour: byEmail.count ?? 0, ipLastHour: byIp.count ?? 0 });
  if (!allowed.ok) return { error: allowed.reason };

  const { data: latest } = await admin
    .from("login_codes")
    .select("id, user_id, code_hash, expires_at, attempts, used_at")
    .eq("email", addr)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = latest as { id: string; user_id: string; code_hash: string; expires_at: string; attempts: number; used_at: string | null } | null;
  const result = checkAttempt(row, new Date(), !!row && codeMatches(code, row.id, secret, row.code_hash));
  if (result !== "ok") {
    if (row && result === "wrong") await admin.from("login_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
    await recordLogin({ userId: row?.user_id ?? null, email: addr, method: "email_code", success: false, reason: result });
    // Same message for a wrong email or a wrong code, so it doesn't reveal who has an account.
    if (result === "wrong" && MAX_TRIES_PER_CODE - (row!.attempts + 1) <= 0) return { error: "Wrong email or code. This code can't be used any more; ask your admin for a new one." };
    return { error: result === "used_up" ? "This code can't be used any more. Ask your admin for a new one." : "Wrong email or code, or the code has expired. Check with your admin." };
  }

  const { data: prof } = await admin.from("profiles").select("status").eq("id", row!.user_id).maybeSingle();
  if ((prof as { status?: string } | null)?.status !== "active") return { error: "This account isn't active. Ask your admin." };

  // One-time: mark it used (the used_at check stops two tabs using it at the same time).
  const { data: used } = await admin.from("login_codes").update({ used_at: new Date().toISOString() }).eq("id", row!.id).is("used_at", null).select("id");
  if (!used?.length) return { error: "This code was already used. Sign in with your password, or ask your admin for a new code." };

  // Turn it into a normal Supabase session (cookies) through a one-time sign-in token; nothing is emailed by this.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: addr });
  const supabase = await createClient();
  const verified = link?.properties?.hashed_token ? await supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" }) : null;
  if (linkError || !verified || verified.error || !verified.data.user) {
    console.error("access code session", linkError?.message ?? verified?.error?.message);
    return { error: "Couldn't sign you in. Try again, or ask your admin for help." };
  }
  await recordLogin({ userId: verified.data.user.id, email: addr, method: "email_code", success: true });
  await afterSignIn(verified.data.user.id, addr);
  redirect("/account?setPassword=1");
}
