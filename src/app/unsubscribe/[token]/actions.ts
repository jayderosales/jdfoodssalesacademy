"use server";

import { createClient } from "@/lib/supabase/server";

/** Public: stop email blasts to the address behind this unsubscribe link. */
export async function unsubscribe(token: string): Promise<{ ok: boolean; error?: string }> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return { ok: false, error: "This unsubscribe link isn't valid." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("unsubscribe_lead", { p_token: token });
  if (error) {
    console.error("unsubscribe_lead", error.message);
    return { ok: false, error: "Something went wrong. Please try again, or reply to the email and ask us to stop." };
  }
  return data ? { ok: true } : { ok: false, error: "This unsubscribe link isn't valid (it may be from a test email)." };
}
