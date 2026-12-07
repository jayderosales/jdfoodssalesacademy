import { NextResponse, type NextRequest } from "next/server";
import { dispatchCustomerMessages } from "@/lib/customer-messages";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Daily backup run for customer emails (vercel.json cron). Emails normally go out right after the action that queued
 * them; this catches anything left over. Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const r = await dispatchCustomerMessages(100);
  return NextResponse.json(r);
}
