import { NextResponse, type NextRequest } from "next/server";
import { dispatchCustomerMessages } from "@/lib/customer-messages";
import { dispatchLeadCampaigns } from "@/lib/lead-campaigns";
import { dispatchNotificationEmails } from "@/lib/notification-emails";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Daily backup run for customer emails (vercel.json cron). Emails normally go out right after the action that queued
 * them; this catches anything left over, including email blasts to leads. Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = await dispatchCustomerMessages(100);
  const blasts = await dispatchLeadCampaigns(30_000); // email blasts left over
  const staff = await dispatchNotificationEmails(100); // staff notification emails left over
  return NextResponse.json({ ...r, blasts, staff });
}
