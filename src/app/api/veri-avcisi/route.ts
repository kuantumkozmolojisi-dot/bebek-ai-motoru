import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cleanWikipediaText, findRelevantWikipediaPages, splitWikipediaChunks, wikipediaPageUrl } from "@/lib/research/wikipedia";
import { consumePublicLimit } from "@/lib/public-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const adminToken = process.env.DATA_HUNTER_ADMIN_TOKEN;
    if (!adminToken) return NextResponse.json({ error: "Veri Avcısı henüz yapılandırılmadı." }, { status: 503 });
    if (!await consumePublicLimit(request, adminToken, "wikipedia_ingest", 20, 3600)) {
      return NextResponse.json({ error: "Bu IP için saatlik bilgi toplama sınırına ulaşıldı. Biraz sonra tekrar deneyebilirsin." }, { status: 429 });
    }

    const body = await request.json().catch(() => null);
    const keyword = typeof body?.keyword === "string" ? body.keyword.trim() : "";
    const category = body?.kategori;
    if (keyword.length < 2 || keyword.length > 120) {
      return NextResponse.json({ error: "Konu adı 2-120 karakter arasında olmalı.", code: "INVALID_KEYWORD" }, { status: 400 });
    }
    if (!["Biyoloji", "Tarih", "Edebiyat"].includes(category)) {
      return NextResponse.json({ error: "Bir konu klasörü seçmelisin: Biyoloji, Tarih veya Edebiyat.", code: "INVALID_CATEGORY" }, { status: 400 });
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return NextResponse.json({ error: "Preview ortamının Supabase ayarları eksik.", code: "CONFIG_MISSING" }, { status: 500 });

    const pages = await findRelevantWikipediaPages(keyword, 3);
    const chunks: Array<{ baslik: string; icerik: string; kaynak_url: string; konu: string; parca_sirasi: number; topic_id: string }> = [];
    for (const page of pages) {
      const text = cleanWikipediaText(page.extract ?? "");
      if (text.length < 100) continue;
      for (const part of splitWikipediaChunks(text, 20 - chunks.length)) {
        chunks.push({
          baslik: page.title, icerik: part, kaynak_url: wikipediaPageUrl(page.title),
          konu: keyword, parca_sirasi: chunks.length, topic_id: "",
        });
        if (chunks.length >= 20) break;
      }
      if (chunks.length >= 20) break;
    }
    if (!chunks.length) return NextResponse.json({ error: "Eşleşen sayfalarda kaydedilebilecek uzunlukta metin yok.", code: "NO_TEXT" }, { status: 404 });

    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: topicId, error: topicError } = await supabase.rpc("register_knowledge_topic", {
      admin_token: adminToken, topic_name: keyword, category_name: category,
    });
    if (topicError || typeof topicId !== "string") {
      console.error("Knowledge folder registration failed:", topicError?.message);
      return NextResponse.json({ error: "Konu klasörü oluşturulamadı; hiçbir bilgi kaydedilmedi.", code: "TOPIC_REGISTRATION_FAILED" }, { status: 500 });
    }
    const linkedChunks = chunks.map(chunk => ({ ...chunk, topic_id: topicId }));
    const { data, error } = await supabase.rpc("save_wikipedia_chunks_v3", { chunks: linkedChunks, admin_token: adminToken });
    if (error) {
      console.error("Wikipedia ingestion RPC failed:", { code: error.code, message: error.message, hint: error.hint });
      return NextResponse.json({ error: "Bilgiler seçilen konu klasörüne kaydedilemedi.", code: "DATABASE_WRITE_FAILED" }, { status: 500 });
    }

    const outcome = data as { inserted: number; linked: number; total_for_topic: number };
    if (!outcome || Number(outcome.total_for_topic) < 1) {
      return NextResponse.json({ error: "Veritabanı kaydı doğrulanamadı; konu tamamlanmış sayılmadı.", code: "SAVE_NOT_VERIFIED" }, { status: 500 });
    }
    return NextResponse.json({
      saved: Number(outcome.inserted ?? 0),
      linked: Number(outcome.linked ?? 0),
      skipped: Math.max(0, chunks.length - Number(outcome.inserted ?? 0) - Number(outcome.linked ?? 0)),
      scannedPages: pages.length,
      preparedChunks: chunks.length,
      totalForTopic: Number(outcome.total_for_topic),
      keyword, category, folder: `${category} / ${keyword}`,
      source: "Türkçe Wikipedia",
      attribution: "Wikipedia içerikleri CC BY-SA lisansı kapsamındadır; içerikler editoryal inceleme gerektirir.",
    });
  } catch (error) {
    console.error("Data Hunter failed:", error);
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    const message = error instanceof Error ? error.message : "Beklenmeyen bir hata oluştu.";
    const isNoRelevantPage = message.includes("yeterince örtüşen");
    return NextResponse.json({
      error: isTimeout ? "Wikipedia araması zaman aşımına uğradı. Tekrar deneyebilirsin." : message,
      code: isTimeout ? "WIKIPEDIA_TIMEOUT" : isNoRelevantPage ? "NO_RELEVANT_RESULTS" : "UNEXPECTED_ERROR",
    }, { status: isTimeout ? 504 : isNoRelevantPage ? 404 : 500 });
  }
}
