import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { parseSender, emailProvider } = await import("./email");

describe("parseSender", () => {
  it("splits a display name and address", () => {
    expect(parseSender("JD Foods <orders@jdfoods.ph>")).toEqual({ name: "JD Foods", email: "orders@jdfoods.ph" });
    expect(parseSender('"JD Foods OS" <noreply@jdfoods.ph>')).toEqual({ name: "JD Foods OS", email: "noreply@jdfoods.ph" });
  });
  it("accepts a bare address", () => {
    expect(parseSender(" orders@jdfoods.ph ")).toEqual({ email: "orders@jdfoods.ph" });
    expect(parseSender("<orders@jdfoods.ph>")).toEqual({ name: undefined, email: "orders@jdfoods.ph" });
  });
});

describe("emailProvider", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("needs a sender and a key, and prefers Brevo", () => {
    vi.stubEnv("EMAIL_FROM", "");
    vi.stubEnv("BREVO_API_KEY", "x");
    expect(emailProvider()).toBeNull();
    vi.stubEnv("EMAIL_FROM", "a@b.ph");
    vi.stubEnv("RESEND_API_KEY", "y");
    expect(emailProvider()).toBe("brevo");
    vi.stubEnv("BREVO_API_KEY", "");
    expect(emailProvider()).toBe("resend");
    vi.stubEnv("RESEND_API_KEY", "");
    expect(emailProvider()).toBeNull();
  });
});
