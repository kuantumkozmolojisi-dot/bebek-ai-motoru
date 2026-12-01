import { NextResponse } from "next/server";
import { dashboard, runAutonomous } from "@/lib/research/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  try {
    const { settings } = await dashboard();
    if (!settings.enabled) return NextResponse.json({ skipped: true, reason: "Otomatik araştırma kapalı." });
    const outcome = await runAutonomous(settings.batch_size, started + 240_000);
    console.info(JSON.stringify({ event: "autonomous_research_cron_finished", duration_ms: Date.now() - started, ...outcome }));
    if (outcome.busy) return NextResponse.json({ ok: false, ...outcome }, { status: 409 });
    return NextResponse.json({ ok: true, ...outcome });
  } catch (error) {
    console.error(JSON.stringify({ event: "scheduled_autonomous_research_failed", duration_ms: Date.now() - started, reason: error instanceof Error ? error.message : "unknown" }));
    return NextResponse.json({ error: "Otomatik araştırma turu başarısız." }, { status: 500 });
  }
}
