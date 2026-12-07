import "server-only";

/**
 * Outgoing email through Brevo (BREVO_API_KEY, owner's choice 2026-12-07) or Resend (RESEND_API_KEY), whichever is
 * set; Brevo wins if both are. EMAIL_FROM is the sender, e.g. "JD Foods <orders@jdfoods.ph>" (the address must be a
 * verified sender or domain in the provider). Without a provider, emails are skipped and logged, and the queues keep
 * them waiting.
 */

export type OutgoingEmail = { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> };
type Result = { sent: boolean; error?: string };

/** "JD Foods <orders@jdfoods.ph>" → { name, email }; a bare address has no name. */
export function parseSender(from: string): { name?: string; email: string } {
  const m = from.trim().match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || undefined, email: m[2].trim() };
  return { email: from.trim() };
}

export function emailProvider(): "brevo" | "resend" | null {
  if (!process.env.EMAIL_FROM) return null;
  if (process.env.BREVO_API_KEY) return "brevo";
  if (process.env.RESEND_API_KEY) return "resend";
  return null;
}

export const emailConfigured = () => emailProvider() !== null;

async function viaBrevo(e: OutgoingEmail): Promise<Result> {
  const sender = parseSender(process.env.EMAIL_FROM!);
  const reply = process.env.EMAIL_REPLY_TO ? parseSender(process.env.EMAIL_REPLY_TO) : undefined;
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY!, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      sender,
      to: [{ email: e.to }],
      subject: e.subject,
      textContent: e.text,
      htmlContent: e.html,
      replyTo: reply,
      headers: e.headers,
    }),
  });
  if (!res.ok) return { sent: false, error: `Brevo ${res.status}: ${(await res.text()).slice(0, 300)}` };
  return { sent: true };
}

async function viaResend(e: OutgoingEmail): Promise<Result> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: e.to,
      subject: e.subject,
      text: e.text,
      html: e.html,
      reply_to: process.env.EMAIL_REPLY_TO || undefined,
      headers: e.headers,
    }),
  });
  if (!res.ok) return { sent: false, error: `Resend ${res.status}: ${(await res.text()).slice(0, 300)}` };
  return { sent: true };
}

export async function deliver(e: OutgoingEmail): Promise<Result> {
  const provider = emailProvider();
  if (!provider) {
    console.info(`[email skipped: no BREVO_API_KEY/RESEND_API_KEY + EMAIL_FROM] to=${e.to} subject=${e.subject}`);
    return { sent: false, error: "not configured" };
  }
  try {
    const r = provider === "brevo" ? await viaBrevo(e) : await viaResend(e);
    if (!r.sent) console.error(r.error);
    return r;
  } catch (err) {
    console.error("Email failed", err);
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function sendEmail(to: string, subject: string, text: string, html?: string): Promise<Result> {
  return deliver({ to, subject, text, html });
}

/** Many emails, a few at a time (provider rate limits). Results are in the same order as the input. */
export async function deliverMany(emails: OutgoingEmail[], concurrency = 5): Promise<Result[]> {
  const out: Result[] = new Array(emails.length);
  let next = 0;
  async function worker() {
    while (next < emails.length) {
      const i = next++;
      out[i] = await deliver(emails[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, emails.length) }, worker));
  return out;
}
