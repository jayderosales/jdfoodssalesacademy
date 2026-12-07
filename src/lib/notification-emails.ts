import "server-only";
import { sendEmail } from "@/lib/email";
import { createAdminClient, serviceKeyMissing } from "@/lib/supabase/server";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Staff notification email: the bell item's title, body and a link into the app. Pure. */
export function renderNotificationEmail(n: { title: string; body: string; href: string; name: string }, site: string) {
  const url = n.href ? (/^https?:\/\//.test(n.href) ? n.href : `${site}${n.href.startsWith("/") ? "" : "/"}${n.href}`) : `${site}/notifications`;
  const first = n.name.trim().split(/\s+/)[0] || "there";
  const text = [`Hi ${first},`, "", n.title, n.body, "", `Open: ${url}`, "", "JD FOODS OS · change which emails you get under Notifications in the app."].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#faf6f2;font-family:Arial,Helvetica,sans-serif;color:#2b2420">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
  <div style="background:#ffffff;border-radius:16px;padding:24px;border:1px solid #efe6de">
    <p style="margin:0 0 8px;color:#6b5f57">Hi ${esc(first)},</p>
    <h1 style="margin:0 0 8px;font-size:20px">${esc(n.title)}</h1>
    ${n.body ? `<p style="margin:0 0 16px;line-height:1.5">${esc(n.body)}</p>` : ""}
    <p style="margin:0"><a href="${esc(url)}" style="display:inline-block;background:#b91c1c;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px">Open in JD FOODS OS</a></p>
  </div>
  <p style="text-align:center;font-size:12px;color:#8a7d73;margin:16px 0 0">JD FOODS OS · change which emails you get under Notifications in the app.</p>
</div></body></html>`;
  return { subject: n.title, text, html };
}

/**
 * Emails staff notifications that their rule marks "also email" (e.g. new orders to the executives). Safe to run from
 * several places at once: each email is claimed by one sender. Without Resend configured they wait (lapse after 3 days).
 */
export async function dispatchNotificationEmails(limit = 50): Promise<{ sent: number; failed: number; note?: string }> {
  if (serviceKeyMissing()) return { sent: 0, failed: 0, note: "service key not set" };
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return { sent: 0, failed: 0, note: "email not configured" };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_notification_emails", { p_limit: limit });
  if (error) {
    console.error("claim_notification_emails", error.message);
    return { sent: 0, failed: 0, note: error.message };
  }
  const rows = (data as { id: string; email: string | null; full_name: string | null; title: string | null; body: string | null; href: string | null }[] | null) ?? [];
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://app.jdfoods.ph").replace(/\/$/, "");
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    let ok = false;
    let err = "";
    if (!r.email) err = "No email address on the account";
    else {
      const e = renderNotificationEmail({ title: r.title ?? "Notification", body: r.body ?? "", href: r.href ?? "", name: r.full_name ?? "" }, site);
      const res = await sendEmail(r.email, e.subject, e.text, e.html);
      ok = res.sent;
      err = res.error ?? "";
    }
    await admin.rpc("finish_notification_email", { p_id: r.id, p_ok: ok, p_error: err });
    if (ok) sent++;
    else failed++;
  }
  return { sent, failed };
}
