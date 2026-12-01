import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const checkedAt = new Date().toISOString();
  try {
    const { error } = await db().from("topics").select("id", { head: true }).limit(1);
    if (error) throw error;
    return NextResponse.json({ ok: true, application: "ok", supabase: "ok", checkedAt });
  } catch {
    return NextResponse.json({ ok: false, application: "ok", supabase: "unavailable", checkedAt }, { status: 503 });
  }
}
