import "server-only";
import { logoUrlFor } from "@/lib/branding";
import { renderBlastEmail } from "@/lib/sales/blast-email";
import { createAdminClient, serviceKeyMissing } from "@/lib/supabase/server";

type Claimed = { id: string; campaign_id: string; email: string; name: string; company: string; subject: string; body: string; unsubscribe_token: string };

export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://app.jdfoods.ph").replace(/\/$/, "");
}

/** One Resend batch call (up to 100 emails). Returns an error message, or null when accepted. */
async function sendBatch(emails: { to: string; subject: string; text: string; html: string; unsubscribeUrl: string }[]): Promise<string | null> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return "Email isn't set up yet (RESEND_API_KEY / EMAIL_FROM).";
  try {
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(
        emails.map((e) => ({
          from,
          to: e.to,
          subject: e.subject,
          text: e.text,
          html: e.html,
          reply_to: process.env.EMAIL_REPLY_TO || undefined,
          headers: { "List-Unsubscribe": `<${e.unsubscribeUrl}>` },
        })),
      ),
    });
    if (!res.ok) {
      const msg = `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`;
      console.error(msg);
      return msg;
    }
    return null;
  } catch (e) {
    console.error("Email blast batch failed", e);
    return e instanceof Error ? e.message : String(e);
  }
}

async function branding(admin: ReturnType<typeof createAdminClient>) {
  const { data } = await admin.rpc("public_branding");
  const b = data as { logo_path: string | null; company_name: string | null } | null;
  return { logoUrl: logoUrlFor(b?.logo_path), companyName: b?.company_name || "JD Foods" };
}

/**
 * Sends waiting blast emails in batches of up to 100 for about `budgetMs`. Safe to run from several places at once
 * (each recipient is claimed by one sender); whatever is left is picked up by the next run (layout, cron, or the
 * blast page's "Continue sending").
 */
export async function dispatchLeadCampaigns(budgetMs = 40_000): Promise<{ sent: number; failed: number; note?: string }> {
  if (serviceKeyMissing()) return { sent: 0, failed: 0, note: "service key not set" };
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return { sent: 0, failed: 0, note: "email not configured" };
  const admin = createAdminClient();
  const started = Date.now();
  let brand: Awaited<ReturnType<typeof branding>> | null = null;
  let sent = 0;
  let failed = 0;
  while (Date.now() - started < budgetMs) {
    const { data, error } = await admin.rpc("claim_campaign_recipients", { p_limit: 100 });
    if (error) {
      console.error("claim_campaign_recipients", error.message);
      return { sent, failed, note: error.message };
    }
    const batch = (data as Claimed[] | null) ?? [];
    if (!batch.length) break;
    brand ??= await branding(admin);
    const emails = batch.map((r) => {
      const unsubscribeUrl = `${siteUrl()}/unsubscribe/${r.unsubscribe_token}`;
      return { to: r.email, unsubscribeUrl, ...renderBlastEmail({ subject: r.subject, body: r.body, name: r.name, company: r.company, unsubscribeUrl, ...brand! }) };
    });
    const err = await sendBatch(emails);
    const ids = batch.map((r) => r.id);
    const { error: fErr } = await admin.rpc("finish_campaign_recipients", { p_sent: err ? [] : ids, p_failed: err ? ids : [], p_error: err ?? "" });
    if (fErr) console.error("finish_campaign_recipients", fErr.message);
    if (err) {
      failed += ids.length;
      break; // provider problem: stop this run, retry later
    }
    sent += ids.length;
  }
  return { sent, failed };
}

/** Fire-and-forget wrapper for after(): never throws. */
export async function dispatchLeadCampaignsQuietly() {
  try {
    await dispatchLeadCampaigns();
  } catch (e) {
    console.error("dispatchLeadCampaigns", e);
  }
}

/** A single test email of a draft to the sender, without touching the blast's counts. */
export async function sendBlastTest(to: string, d: { subject: string; body: string; name: string }): Promise<string | null> {
  if (serviceKeyMissing()) return "The server key isn't set.";
  const brand = await branding(createAdminClient());
  const unsubscribeUrl = `${siteUrl()}/unsubscribe/test`;
  const e = renderBlastEmail({ subject: `[Test] ${d.subject}`, body: d.body, name: d.name, company: "Sample Store", unsubscribeUrl, ...brand });
  return sendBatch([{ to, unsubscribeUrl, ...e }]);
}
