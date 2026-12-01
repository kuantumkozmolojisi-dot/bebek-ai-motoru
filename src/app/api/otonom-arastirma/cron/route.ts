import { NextResponse } from "next/server";
import { dashboard, runAutonomous } from "@/lib/research/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  try {
    const { settings } = await dashboard();
    if (!settings.enabled) return NextResponse.json({ skipped: true, reason: "Otomatik araştırma kapalı." });
    const outcome = await runAutonomous(settings.batch_size, started + 240_000);
    console.log("Autonomous research finished:", JSON.stringify(outcome));
    return NextResponse.json({ ok: true, ...outcome });
  } catch (error) {
    console.error("Scheduled autonomous research failed:", error);
    return NextResponse.json({ error: "Otomatik araştırma turu başarısız." }, { status: 500 });
  }
}
