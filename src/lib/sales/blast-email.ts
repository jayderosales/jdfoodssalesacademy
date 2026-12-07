/**
 * Email blast to leads: the message the sales head writes, personalised per lead, with the logo and an unsubscribe
 * link (required, since blasts go to every lead with an email). Pure (unit-tested).
 *
 * Placeholders: {{name}} = lead's first name ("there" if blank), {{business}} = lead's company (or blank).
 * Blank lines separate paragraphs; a line that is only a web address becomes a button.
 */

export interface BlastEmailData {
  subject: string;
  body: string;
  name: string;
  company: string;
  unsubscribeUrl: string;
  logoUrl: string | null;
  companyName: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const URL_ONLY = /^https?:\/\/\S+$/i;

export function fillPlaceholders(s: string, name: string, company: string): string {
  const first = name.trim().split(/\s+/)[0] || "there";
  return s
    .replace(/\{\{\s*name\s*\}\}/gi, first)
    .replace(/\{\{\s*business\s*\}\}/gi, company.trim())
    .replace(/[ \t]+([,.!?])/g, "$1"); // "Hi {{business}}!" with no company → "Hi!"
}

/** Paragraphs from the body: blank lines split paragraphs, single line breaks stay. */
export function paragraphs(body: string): string[] {
  return body
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function renderBlastEmail(d: BlastEmailData): { subject: string; text: string; html: string } {
  const subject = fillPlaceholders(d.subject, d.name, d.company).trim();
  const paras = paragraphs(fillPlaceholders(d.body, d.name, d.company));
  const text = [...paras, "", "—", d.companyName, `Stop these emails: ${d.unsubscribeUrl}`].join("\n\n").replace(/\n{3,}/g, "\n\n");

  const block = (p: string) =>
    URL_ONLY.test(p)
      ? `<p style="margin:20px 0;text-align:center"><a href="${esc(p)}" style="display:inline-block;background:#b91c1c;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">Open link</a></p>`
      : `<p style="margin:0 0 12px;line-height:1.5">${esc(p).replace(/\n/g, "<br>")}</p>`;
  const logo = d.logoUrl
    ? `<img src="${esc(d.logoUrl)}" alt="${esc(d.companyName)}" height="56" style="height:56px;width:auto;display:block;margin:0 auto 8px">`
    : `<p style="margin:0 0 8px;font-size:22px;font-weight:800;color:#b91c1c;text-align:center">${esc(d.companyName)}</p>`;
  const html = `<!doctype html><html><body style="margin:0;background:#faf6f2;font-family:Arial,Helvetica,sans-serif;color:#2b2420">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
  ${logo}
  <div style="background:#ffffff;border-radius:16px;padding:24px;border:1px solid #efe6de">
    ${paras.map(block).join("\n    ")}
  </div>
  <p style="text-align:center;font-size:12px;color:#8a7d73;margin:16px 0 0">${esc(d.companyName)} · Don't want these emails? <a href="${esc(d.unsubscribeUrl)}" style="color:#8a7d73">Unsubscribe</a></p>
</div></body></html>`;
  return { subject, text, html };
}
