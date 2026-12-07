import { describe, expect, it } from "vitest";
import { fillPlaceholders, paragraphs, renderBlastEmail } from "./blast-email";

const base = { subject: "New sauces for {{business}}", body: "", name: "Ana Reyes", company: "Ana's Wings", unsubscribeUrl: "https://app.jdfoods.ph/unsubscribe/t1", logoUrl: null, companyName: "JD Foods" };

describe("blast email", () => {
  it("fills placeholders, with sensible blanks", () => {
    expect(fillPlaceholders("Hi {{name}} of {{ business }}!", "Ana Reyes", "Ana's Wings")).toBe("Hi Ana of Ana's Wings!");
    expect(fillPlaceholders("Hi {{name}}, hello {{business}}!", "", "")).toBe("Hi there, hello!");
  });

  it("splits paragraphs on blank lines", () => {
    expect(paragraphs("One\r\nline two\r\n\r\n\r\nTwo\n \nThree")).toEqual(["One\nline two", "Two", "Three"]);
  });

  it("renders escaped HTML, a link button and the unsubscribe link in both versions", () => {
    const e = renderBlastEmail({ ...base, body: "Hi {{name}},\n\n<b>Promo</b> this week\n\nhttps://jdfoods.ph/shop" });
    expect(e.subject).toBe("New sauces for Ana's Wings");
    expect(e.html).toContain("Hi Ana,");
    expect(e.html).toContain("&lt;b&gt;Promo&lt;/b&gt;");
    expect(e.html).toContain('href="https://jdfoods.ph/shop"');
    expect(e.html).toContain('href="https://app.jdfoods.ph/unsubscribe/t1"');
    expect(e.text).toContain("Stop these emails: https://app.jdfoods.ph/unsubscribe/t1");
    expect(e.text).toContain("<b>Promo</b> this week"); // plain text stays as typed
  });
});
