import { NextResponse } from "next/server";
import { denyUnlessAdmin } from "@/lib/auth/session";
import { adminRpc } from "@/lib/db";
import { consumePublicLimit } from "@/lib/public-rate-limit";
import { CATEGORIES } from "@/lib/research/classify";
import { dashboard, fillQueue, Job, processJob, runAutonomous, runNext } from "@/lib/research/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const fail = (error: unknown, status = 500) =>
  NextResponse.json({ error: error instanceof Error ? error.message : "İşlem tamamlanamadı." }, { status });

async function authorizeAndLimit(request: Request): Promise<NextResponse | null> {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;
  const token = process.env.DATA_HUNTER_ADMIN_TOKEN;
  if (!token) return fail(new Error("Araştırma servisi yapılandırılmamış."), 503);
  try {
    const allowed = await consumePublicLimit(request, token, "research_admin_api", 30, 60);
    if (!allowed) return fail(new Error("Dakikalık yönetim isteği sınırına ulaşıldı."), 429);
  } catch {
    return fail(new Error("İstek güvenlik sınırı doğrulanamadı."), 503);
  }
  return null;
}

export async function GET(request: Request) {
  const denied = await authorizeAndLimit(request);
  if (denied) return denied;
  try {
    return NextResponse.json(await dashboard());
  } catch (error) {
    console.error(JSON.stringify({ event: "research_dashboard_failed", reason: error instanceof Error ? error.message : "unknown" }));
    return fail(error, 503);
  }
}

type Claim =
  | { status: "claimed"; job: Job }
  | { status: "busy" }
  | { status: "already"; topic: string; total: number; category: string; topic_id: string };

export async function POST(request: Request) {
  const denied = await authorizeAndLimit(request);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const action = body?.action;
  const konu = typeof body?.konu === "string" ? body.konu.trim() : "";
  const kategori = CATEGORIES.includes(body?.kategori) ? (body.kategori as string) : null;

  try {
    if (action === "ara" || action === "ekle") {
      if (konu.length < 2 || konu.length > 120) return fail(new Error("Konu adı 2-120 karakter arasında olmalı."), 400);
      if (action === "ekle") {
        const added = await adminRpc<number>("research_enqueue", { items: [{ konu, kategori, oncelik: 1 }] });
        return NextResponse.json({ added });
      }
      const claim = await adminRpc<Claim>("research_request", { p_konu: konu, p_kategori: kategori, p_force: body?.force === true });
      if (claim.status !== "claimed") return NextResponse.json({ claim });
      return NextResponse.json({ result: await processJob(claim.job) });
    }
    if (action === "tur") {
      const count = Math.max(1, Math.min(10, Number(body?.count) || 5));
      const outcome = await runAutonomous(count, Date.now() + 90_000);
      return NextResponse.json(outcome, { status: outcome.busy ? 409 : 200 });
    }
    if (action === "hazirla") {
      const count = Math.max(1, Math.min(10, Number(body?.count) || 10));
      return NextResponse.json({ discovered: await fillQueue(count) });
    }
    if (action === "sonraki") return NextResponse.json({ result: await runNext() });
    if (action === "ayarlar") {
      await adminRpc("research_set_settings", { p_enabled: body?.enabled === true, p_batch_size: Number(body?.batchSize) || 10 });
      return NextResponse.json({ ok: true });
    }
    return fail(new Error("Bilinmeyen işlem."), 400);
  } catch (error) {
    console.error(JSON.stringify({ event: "research_admin_api_failed", action: String(action ?? "unknown"), reason: error instanceof Error ? error.message : "unknown" }));
    return fail(error);
  }
}
