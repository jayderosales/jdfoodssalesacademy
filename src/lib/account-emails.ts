/**
 * Invite and password-setup emails for staff accounts. Pure (unit-tested): account-email-sender.ts makes the link
 * with Supabase's admin API (which sends nothing) and mails it through our own provider (Brevo), so these emails
 * don't count against Supabase's built-in email limit (a few an hour).
 */

export type AccountEmailKind = "invite" | "recovery";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The link in the email: our own /auth/callback verifies the token, then sends them to set a password. */
export function accountLink(siteUrl: string, hashedToken: string, kind: AccountEmailKind): string {
  const q = new URLSearchParams({ token_hash: hashedToken, type: kind, next: "/account" });
  return `${siteUrl.replace(/\/+$/, "")}/auth/callback?${q.toString()}`;
}

export function accountEmail(kind: AccountEmailKind, link: string, name?: string | null, companyName = "JD Foods") {
  const hello = name?.trim() ? `Hi ${name.trim().split(/\s+/)[0]},` : "Hi,";
  const subject = kind === "invite" ? `You're invited to ${companyName} OS` : `Set your ${companyName} OS password`;
  const intro =
    kind === "invite"
      ? `An account has been made for you in ${companyName} OS. Click the button below to set your password and sign in.`
      : `Click the button below to set a new password for your ${companyName} OS account.`;
  const button = kind === "invite" ? "Accept invite" : "Set my password";
  const outro = "The link works once and expires in 24 hours. If you didn't expect this email, you can ignore it.";

  const text = `${hello}\n\n${intro}\n\n${button}: ${link}\n\n${outro}\n\n${companyName}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f6f6f4;font-family:Arial,Helvetica,sans-serif;color:#222">
<div style="max-width:520px;margin:0 auto;padding:24px">
<div style="background:#fff;border-radius:8px;padding:24px">
<p style="margin:0 0 12px">${esc(hello)}</p>
<p style="margin:0 0 20px;line-height:1.5">${esc(intro)}</p>
<p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:#b91c1c;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold">${esc(button)}</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#555;line-height:1.5">If the button doesn't work, copy this link into your browser:<br><a href="${esc(link)}" style="color:#b91c1c;word-break:break-all">${esc(link)}</a></p>
<p style="margin:16px 0 0;font-size:13px;color:#555">${esc(outro)}</p>
</div>
<p style="margin:12px 0 0;font-size:12px;color:#888;text-align:center">${esc(companyName)}</p>
</div></body></html>`;
  return { subject, text, html };
}
