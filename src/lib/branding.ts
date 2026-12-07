import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** Public URL of the logo uploaded in Settings → Branding (public "branding" bucket), or null for the placeholder. */
export function logoUrlFor(path: string | null | undefined): string | null {
  return path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/branding/${path}` : null;
}

/** Logo and company name for public pages (works for guests too). */
export const getPublicBranding = cache(async (): Promise<{ logoUrl: string | null; companyName: string }> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("public_branding");
  const b = (data as { logo_path: string | null; company_name: string | null } | null) ?? null;
  return { logoUrl: logoUrlFor(b?.logo_path), companyName: b?.company_name || "JD Foods" };
});
