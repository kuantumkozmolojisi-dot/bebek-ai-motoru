import { NextResponse } from "next/server";
import { denyUnlessAdmin } from "@/lib/auth/session";
import { adminRpc, db } from "@/lib/db";
import { consumePublicLimit } from "@/lib/public-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUMNS = "id,baslik,icerik,kaynak_url,parca_sirasi,created_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Row = { id: string; baslik: string; icerik: string; kaynak_url: string | null; parca_sirasi: number; created_at: string };

/**
 * ?konu=<id>  bir klasörün içeriği
 * ?ara=<metin> tüm havuzda arama
 * ?son=1      son eklenen 20 kayıt
 * (parametresiz) klasör listesi
 */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const supabase = db();
    const topic = params.get("konu");
    const search = params.get("ara")?.replace(/[,()%*\\"_:.]/g, " ").trim().slice(0, 80);

    if (topic) {
      if (!UUID.test(topic)) return NextResponse.json({ error: "Geçersiz konu." }, { status: 400 });
      const { data, error } = await supabase.from("topic_chunks").select(`bilgiler(${COLUMNS})`).eq("topic_id", topic).limit(200);
      if (error) throw error;
      const items = ((data ?? []) as unknown as Array<{ bilgiler: Row }>)
        .map((row) => row.bilgiler)
        .sort((a, b) => a.baslik.localeCompare(b.baslik, "tr") || a.parca_sirasi - b.parca_sirasi);
      return NextResponse.json({ items });
    }
    if (search || params.get("son")) {
      let query = supabase.from("bilgiler").select(COLUMNS).order("created_at", { ascending: false });
      if (search) query = query.or(`baslik.ilike.%${search}%,icerik.ilike.%${search}%`);
      const { data, error } = await query.limit(search ? 30 : 20);
      if (error) throw error;
      return NextResponse.json({ items: data ?? [] });
    }
    const { data, error } = await supabase.rpc("knowledge_folders");
    if (error) throw error;
    return NextResponse.json(data);
  } catch (error) {
    console.error("Knowledge listing failed:", error);
    return NextResponse.json({ error: "Bilgi havuzu şu anda yüklenemedi." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;
  try {
    const token = process.env.DATA_HUNTER_ADMIN_TOKEN;
    if (!token) return NextResponse.json({ error: "Araştırma servisi yapılandırılmamış." }, { status: 503 });
    const allowed = await consumePublicLimit(request, token, "knowledge_admin_delete", 10, 60);
    if (!allowed) return NextResponse.json({ error: "Dakikalık yönetim isteği sınırına ulaşıldı." }, { status: 429 });
    const body = await request.json().catch(() => null);
    if (typeof body?.id !== "string" || !UUID.test(body.id)) return NextResponse.json({ error: "Silme isteği geçersiz." }, { status: 400 });
    const deleted = await adminRpc<boolean>("delete_knowledge_row", { row_id: body.id });
    if (!deleted) return NextResponse.json({ error: "Kayıt bulunamadı." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("Knowledge deletion failed:", error);
    return NextResponse.json({ error: "Kayıt silinirken hata oluştu." }, { status: 500 });
  }
}
