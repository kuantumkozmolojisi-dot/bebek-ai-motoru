import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { consumePublicLimit } from "@/lib/public-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type KnowledgeRow = { id: string; baslik: string; icerik: string; kaynak_url: string | null; konu: string | null; created_at: string; topic_id: string | null; topics: { category: string; topic: string } | null };

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase environment is missing.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function GET() {
  try {
    const supabase = db();
    const [{ data, error }, { count, error: countError }] = await Promise.all([
      supabase.from("bilgiler")
        .select("id,baslik,icerik,kaynak_url,konu,created_at,topic_id,topics!bilgiler_topic_id_fkey(category,topic)")
        .order("created_at", { ascending: false })
        .limit(500),
      supabase.from("bilgiler").select("id", { count: "exact", head: true }),
    ]);
    if (error || countError) throw error ?? countError;
    const items = ((data ?? []) as unknown as KnowledgeRow[]).map((row) => ({
      id: row.id,
      baslik: row.baslik,
      icerik: row.icerik,
      kaynak_url: row.kaynak_url,
      konu: row.konu,
      created_at: row.created_at,
      topic_id: row.topic_id,
      kategori: row.topics?.category ?? null,
      topic_name: row.topics?.topic ?? row.konu ?? "Diğer kayıtlar",
      ozet: row.icerik.length > 260 ? `${row.icerik.slice(0, 257).trimEnd()}…` : row.icerik,
    }));
    return NextResponse.json({ total: count ?? 0, items, has_more: (count ?? 0) > items.length });
  } catch (error) {
    console.error("Knowledge listing failed:", error);
    return NextResponse.json({ error: "Bilgi havuzu şu anda yüklenemedi." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const adminToken = process.env.DATA_HUNTER_ADMIN_TOKEN;
    if (!adminToken) return NextResponse.json({ error: "Bilgi silme servisi henüz yapılandırılmadı." }, { status: 503 });
    if (!await consumePublicLimit(request, adminToken, "knowledge_delete", 3, 3600)) return NextResponse.json({ error: "Bu IP için saatlik silme sınırına ulaşıldı." }, { status: 429 });
    const { id } = await request.json();
    if (typeof id !== "string" || id.length > 100) {
      return NextResponse.json({ error: "Silme isteği geçersiz." }, { status: 400 });
    }
    const supabase = db();
    const { data, error } = await supabase.rpc("delete_knowledge_row", { row_id: id, admin_token: adminToken });
    if (error || !data) return NextResponse.json({ error: "Kayıt silinemedi veya yetki doğrulanamadı." }, { status: 403 });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("Knowledge deletion failed:", error);
    return NextResponse.json({ error: "Kayıt silinirken hata oluştu." }, { status: 500 });
  }
}
