"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient, createClient, serviceKeyMissing } from "@/lib/supabase/server";
import { emailConfigured } from "@/lib/email";
import { sendAccountEmail } from "@/lib/account-email-sender";
import { safeNext, siteUrl } from "@/lib/safe-redirect";
import { afterSignIn, recordLogin } from "@/lib/security";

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
