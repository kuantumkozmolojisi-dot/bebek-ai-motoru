import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PAGES = 5;
const CHUNK_SIZE = 3500;
const CHUNK_OVERLAP = 250;

type WikiPage = { pageid: number; title: string; extract?: string };

function cleanText(value: string): string {
  return value.replace(/\r/g, "").replace(/[\t\u00a0 ]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function splitIntoChunks(text: string): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length && chunks.length < 20) {
    let end = Math.min(start + CHUNK_SIZE, text.length);
    if (end < text.length) {
      const paragraphBreak = text.lastIndexOf("\n\n", end);
      const sentenceBreak = text.lastIndexOf(". ", end);
      const preferred = Math.max(paragraphBreak, sentenceBreak);
      if (preferred > start + 1800) end = preferred + (preferred === sentenceBreak ? 1 : 2);
    }
    const chunk = text.slice(start, end).trim();
    if (chunk.length >= 100) chunks.push(chunk);
    if (end >= text.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }
  return chunks;
}

export async function POST(request: Request) {
  try {
    const { keyword } = await request.json();
    if (typeof keyword !== "string" || keyword.trim().length < 2 || keyword.trim().length > 80) {
      return NextResponse.json({ error: "Arama kelimesi 2-80 karakter arasında olmalı." }, { status: 400 });
    }
    const adminToken = process.env.DATA_HUNTER_ADMIN_TOKEN;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!adminToken || !url || !key) {
      return NextResponse.json({ error: "Preview ortamının Supabase ayarları eksik." }, { status: 500 });
    }

    const params = new URLSearchParams({
      action: "query", format: "json", origin: "*", generator: "search",
      gsrsearch: keyword.trim(), gsrnamespace: "0", gsrlimit: String(MAX_PAGES),
      prop: "extracts", exintro: "0", explaintext: "1", exsectionformat: "plain",
    });
    const response = await fetch(`https://tr.wikipedia.org/w/api.php?${params}`, {
      headers: { "User-Agent": "BebekAIMotoru/0.2 (educational research project)" },
      cache: "no-store",
    });
    if (!response.ok) return NextResponse.json({ error: "Türkçe Vikipedi'ye şu anda ulaşılamıyor." }, { status: 502 });

    const wikiData = await response.json();
    const pages: WikiPage[] = Object.values(wikiData.query?.pages ?? {}) as WikiPage[];
    if (!pages.length) return NextResponse.json({ error: "Bu kelime için Türkçe Vikipedi'de sonuç bulunamadı." }, { status: 404 });

    const chunks: Array<{baslik:string;icerik:string;kaynak_url:string;konu:string;parca_sirasi:number}> = [];
    for (const page of pages) {
      const body = cleanText(page.extract ?? "");
      if (body.length < 100) continue;
      const title = page.title.replace(/ /g, "_");
      const sourceUrl = `https://tr.wikipedia.org/wiki/${encodeURIComponent(title).replace(/%2F/g, "/")}`;
      splitIntoChunks(body).forEach((part, index) => {
        if (chunks.length < 20) chunks.push({ baslik: page.title, icerik: part, kaynak_url: sourceUrl, konu: keyword.trim(), parca_sirasi: index });
      });
      if (chunks.length >= 20) break;
    }
    if (!chunks.length) return NextResponse.json({ error: "Bulunan sayfalarda kaydedilecek uzunlukta metin yok." }, { status: 404 });

    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase.rpc("save_wikipedia_chunks_v2", { chunks, admin_token: adminToken });
    if (error) {
      console.error("Wikipedia ingestion RPC failed:", error.message);
      return NextResponse.json({ error: "Bilgiler veritabanına kaydedilemedi." }, { status: 500 });
    }
    return NextResponse.json({ saved: Number(data ?? chunks.length), pages: pages.length, keyword: keyword.trim(), source: "Türkçe Vikipedi" });
  } catch (error) {
    console.error("Data Hunter failed:", error);
    return NextResponse.json({ error: "Beklenmeyen bir hata oluştu. Lütfen tekrar dene." }, { status: 500 });
  }
}
