import { describe, expect, it } from "vitest";
import { accountEmail, accountLink } from "./account-emails";

describe("accountLink", () => {
  it("points at our own callback with the token, type and next page", () => {
    const url = new URL(accountLink("https://app.jdfoods.ph/", "abc123", "invite"));
    expect(url.origin + url.pathname).toBe("https://app.jdfoods.ph/auth/callback");
    expect(url.searchParams.get("token_hash")).toBe("abc123");
    expect(url.searchParams.get("type")).toBe("invite");
    expect(url.searchParams.get("next")).toBe("/account");
  });

  it("uses the recovery type for password setup", () => {
    expect(new URL(accountLink("https://x.test", "t", "recovery")).searchParams.get("type")).toBe("recovery");
  });
});

describe("accountEmail", () => {
  const link = "https://app.jdfoods.ph/auth/callback?token_hash=t&type=invite&next=%2Faccount";

  it("invites by first name and carries the link in text and HTML", () => {
    const e = accountEmail("invite", link, "Maria Santos");
    expect(e.subject).toBe("You're invited to JD Foods OS");
    expect(e.text).toContain("Hi Maria,");
    expect(e.text).toContain(link);
    expect(e.html).toContain("Accept invite");
    expect(e.html).toContain(link.replace(/&/g, "&amp;"));
  });

  it("words the password email differently and works without a name", () => {
    const e = accountEmail("recovery", link, null);
    expect(e.subject).toBe("Set your JD Foods OS password");
    expect(e.text.startsWith("Hi,")).toBe(true);
    expect(e.html).toContain("Set my password");
  });

  it("escapes names in the HTML", () => {
    expect(accountEmail("invite", link, "<b>Evil</b>").html).not.toContain("<b>Evil");
  });
});
