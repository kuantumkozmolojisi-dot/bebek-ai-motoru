import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { consumePublicLimit } from "@/lib/public-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PAGES = 5;
const MAX_CHUNKS = 20;
const CHUNK_SIZE = 3500;
const CHUNK_OVERLAP = 250;
const MIN_CHUNK_SIZE = 100;

type WikiPage = { pageid: number; title: string; extract?: string };

function cleanText(value: string): string {
  return value
    .replace(/\r/g, "")
    .replace(/[\t\u00a0 ]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitIntoChunks(text: string): string[] {
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length && chunks.length < MAX_CHUNKS) {
    let end = Math.min(start + CHUNK_SIZE, text.length);

    if (end < text.length) {
      const paragraphBreak = text.lastIndexOf("\n\n", end);
      const sentenceBreak = text.lastIndexOf(". ", end);
      const preferred = Math.max(paragraphBreak, sentenceBreak);
      if (preferred > start + 1800) {
        end = preferred + (preferred === sentenceBreak ? 1 : 2);
      }
    }

    const chunk = text.slice(start, end).trim();
    if (chunk.length >= MIN_CHUNK_SIZE) chunks.push(chunk);
    if (end >= text.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }

  return chunks;
}

export async function POST(request: Request) {
  try {
    const adminToken = process.env.DATA_HUNTER_ADMIN_TOKEN;
    if (!adminToken) return NextResponse.json({ error: "Veri Avcısı henüz yapılandırılmadı." }, { status: 503 });
    if (!await consumePublicLimit(request, adminToken, "wikipedia_ingest", 4, 3600)) return NextResponse.json({ error: "Bu IP için saatlik bilgi toplama sınırına ulaşıldı." }, { status: 429 });
    const body = await request.json().catch(() => null);
    const keyword = body?.keyword;

    if (typeof keyword !== "string" || keyword.trim().length < 2 || keyword.trim().length > 80) {
      return NextResponse.json(
        { error: "Arama kelimesi 2-80 karakter arasında olmalı.", code: "INVALID_KEYWORD" },
        { status: 400 },
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (!url || !key) {
      return NextResponse.json(
        { error: "Preview ortamının Supabase ayarları eksik.", code: "CONFIG_MISSING" },
        { status: 500 },
      );
    }

    const params = new URLSearchParams({
      action: "query",
      format: "json",
      generator: "search",
      gsrsearch: keyword.trim(),
      gsrnamespace: "0",
      gsrlimit: String(MAX_PAGES),
      prop: "extracts",
      exintro: "0",
      explaintext: "1",
      exsectionformat: "plain",
    });

    const response = await fetch(`https://tr.wikipedia.org/w/api.php?${params}`, {
      headers: {
        "User-Agent": "BebekAIMotoru/0.3 (educational research project)",
        "Accept": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      console.error("Wikipedia API returned non-OK status:", response.status);
      return NextResponse.json(
        { error: "Türkçe Wikipedia şu anda yanıt vermiyor. Biraz sonra tekrar dene.", code: "WIKIPEDIA_UNAVAILABLE" },
        { status: 502 },
      );
    }

    const wikiData: { query?: { pages?: Record<string, WikiPage> } } = await response.json();
    const pages = Object.values(wikiData.query?.pages ?? {})
      .filter((page) => Boolean(page && typeof page.title === "string"))
      .sort((a, b) => a.pageid - b.pageid);

    if (!pages.length) {
      return NextResponse.json(
        { error: "Bu kelime için Türkçe Wikipedia'da sonuç bulunamadı.", code: "NO_RESULTS" },
        { status: 404 },
      );
    }

    const chunks: Array<{
      baslik: string;
      icerik: string;
      kaynak_url: string;
      konu: string;
      parca_sirasi: number;
    }> = [];

    for (const page of pages) {
      const extractedText = cleanText(page.extract ?? "");
      if (extractedText.length < MIN_CHUNK_SIZE) continue;

      const title = page.title.replace(/ /g, "_");
      const sourceUrl = `https://tr.wikipedia.org/wiki/${encodeURIComponent(title).replace(/%2F/g, "/")}`;

      splitIntoChunks(extractedText).forEach((part, index) => {
        if (chunks.length < MAX_CHUNKS) {
          chunks.push({
            baslik: page.title,
            icerik: part,
            kaynak_url: sourceUrl,
            konu: keyword.trim(),
            parca_sirasi: index,
          });
        }
      });

      if (chunks.length >= MAX_CHUNKS) break;
    }

    if (!chunks.length) {
      return NextResponse.json(
        { error: "Bulunan sayfalarda kaydedilebilecek uzunlukta metin yok.", code: "NO_TEXT" },
        { status: 404 },
      );
    }

    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await supabase.rpc("save_wikipedia_chunks_v2", {
      chunks,
      admin_token: adminToken,
    });

    if (error) {
      console.error("Wikipedia ingestion RPC failed:", {
        code: error.code,
        message: error.message,
        hint: error.hint,
      });

      if (error.message?.includes("Unauthorized")) {
        return NextResponse.json(
          { error: "Veri Avcısı yetkilendirmesi geçersiz. Yönetici ayarı kontrol edilmeli.", code: "INGESTION_UNAUTHORIZED" },
          { status: 503 },
        );
      }

      return NextResponse.json(
        { error: "Bilgiler veritabanına kaydedilemedi. İşlem kayda alındı; tekrar deneyebilirsin.", code: "DATABASE_WRITE_FAILED" },
        { status: 500 },
      );
    }

    const saved = Number(data ?? 0);
    return NextResponse.json({
      saved,
      skipped: chunks.length - saved,
      scannedPages: pages.length,
      preparedChunks: chunks.length,
      keyword: keyword.trim(),
      source: "Türkçe Wikipedia",
      attribution: "Wikipedia içerikleri CC BY-SA lisansı kapsamındadır; kaynak sayfasını ziyaret ederek lisans ve katkı geçmişini inceleyebilirsin.",
    });
  } catch (error) {
    console.error("Data Hunter failed:", error);
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    return NextResponse.json(
      {
        error: isTimeout
          ? "Wikipedia araması zaman aşımına uğradı. Tekrar deneyebilirsin."
          : "Beklenmeyen bir hata oluştu. Lütfen tekrar dene.",
        code: isTimeout ? "WIKIPEDIA_TIMEOUT" : "UNEXPECTED_ERROR",
      },
      { status: 500 },
    );
  }
}
