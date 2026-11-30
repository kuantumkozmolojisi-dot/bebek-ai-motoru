import { createClient, SupabaseClient } from "@supabase/supabase-js";

type ResearchJob = { id: string; konu: string; kategori: string; deneme_sayisi: number; topic_id: string | null };
type WikiSearchResult = { pageid: number; title: string };
type WikiPage = { pageid: number; title: string; extract?: string };

function db(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase ortam ayarları eksik.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function cleanText(value: string): string {
  return value.replace(/\r/g, "").replace(/[\t\u00a0 ]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function splitIntoChunks(value: string): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < value.length && chunks.length < 20) {
    let end = Math.min(start + 3500, value.length);
    if (end < value.length) {
      const paragraphBreak = value.lastIndexOf("\n\n", end);
      const sentenceBreak = value.lastIndexOf(". ", end);
      const preferred = Math.max(paragraphBreak, sentenceBreak);
      if (preferred > start + 1800) end = preferred + (preferred === sentenceBreak ? 1 : 2);
    }
    const part = value.slice(start, end).trim();
    if (part.length >= 100) chunks.push(part);
    if (end >= value.length) break;
    start = Math.max(start + 1, end - 250);
  }
  return chunks;
}

function topicTokens(value: string): string[] {
  const stopWords = new Set(["ve", "ile", "ya", "veya", "icin", "için", "bir", "bu", "da", "de"]);
  const normalized = value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return normalized.split(/[^a-z0-9]+/).filter(token => token.length > 2 && !stopWords.has(token)).map(token => {
    const suffixes = ["larindan", "lerinden", "larinin", "lerinin", "larina", "lerine", "lari", "leri", "lardan", "lerden", "larda", "lerde", "lar", "ler", "nin", "nın", "nun", "nün", "dan", "den", "tan", "ten", "dır", "dir", "dur", "dür", "tir", "tır", "tur", "tür", "in", "ın", "un", "ün", "ı", "i", "u", "ü"];
    for (const suffix of suffixes) {
      if (token.length > suffix.length + 3 && token.endsWith(suffix)) return token.slice(0, -suffix.length);
    }
    return token;
  });
}

function titleRelevance(topic: string, title: string): number {
  const wanted = topicTokens(topic);
  const candidate = topicTokens(title);
  if (!wanted.length || !candidate.length) return 0;
  const matches = wanted.filter(word => candidate.some(other => word === other || (Math.min(word.length, other.length) >= 5 && (word.startsWith(other) || other.startsWith(word)))));
  return matches.length / wanted.length;
}

async function researchOne(client: SupabaseClient, adminToken: string, job: ResearchJob) {
  if (!job.topic_id) throw new Error("Konu kaydı ile araştırma kuyruğu arasında bağlantı bulunamadı.");

  const searchParams = new URLSearchParams({
    action: "query", list: "search", format: "json", srsearch: job.konu,
    srnamespace: "0", srlimit: "12",
  });
  const headers = {
    "User-Agent": "BebekAIMotoru/0.6 (curriculum-focused educational research; Turkish Wikipedia API)",
    "Accept": "application/json",
  };
  const searchResponse = await fetch(`https://tr.wikipedia.org/w/api.php?${searchParams}`, {
    headers, cache: "no-store", signal: AbortSignal.timeout(18000),
  });
  if (!searchResponse.ok) throw new Error(`Wikipedia konu araması başarısız (HTTP ${searchResponse.status}).`);
  const searchPayload: { query?: { search?: WikiSearchResult[] } } = await searchResponse.json();
  const allResults = searchPayload.query?.search ?? [];
  const threshold = topicTokens(job.konu).length <= 1 ? 0.75 : 0.5;
  const relevantPages = allResults
    .map(page => ({ ...page, relevance: titleRelevance(job.konu, page.title) }))
    .filter(page => page.relevance >= threshold)
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, 3);

  if (!relevantPages.length) {
    throw new Error("Konu adıyla yeterince örtüşen Türkçe Wikipedia sayfası bulunamadı; ilgisiz içerik kaydedilmedi.");
  }

  const pageIds = relevantPages.map(page => page.pageid).join("|");
  const contentParams = new URLSearchParams({
    action: "query", format: "json", prop: "extracts", exintro: "0",
    explaintext: "1", exsectionformat: "plain", pageids: pageIds,
  });
  const contentResponse = await fetch(`https://tr.wikipedia.org/w/api.php?${contentParams}`, {
    headers, cache: "no-store", signal: AbortSignal.timeout(18000),
  });
  if (!contentResponse.ok) throw new Error(`Wikipedia içerik isteği başarısız (HTTP ${contentResponse.status}).`);
  const contentPayload: { query?: { pages?: Record<string, WikiPage> } } = await contentResponse.json();
  const pageMap = contentPayload.query?.pages ?? {};
  const orderedPages = relevantPages.map(result => pageMap[String(result.pageid)]).filter((page): page is WikiPage => Boolean(page));

  const chunks: Array<{ baslik: string; icerik: string; kaynak_url: string; konu: string; parca_sirasi: number; topic_id: string }> = [];
  for (const page of orderedPages) {
    const body = cleanText(page.extract ?? "");
    if (body.length < 100) continue;
    const source = `https://tr.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_")).replace(/%2F/g, "/")}`;
    for (const part of splitIntoChunks(body)) {
      if (chunks.length >= 20) break;
      chunks.push({
        baslik: page.title, icerik: part, kaynak_url: source,
        konu: job.konu, parca_sirasi: chunks.length, topic_id: job.topic_id,
      });
    }
    if (chunks.length >= 20) break;
  }

  if (!chunks.length) throw new Error("Eşleşen sayfalarda kaydedilebilir metin bulunamadı.");
  const { data, error } = await client.rpc("save_wikipedia_chunks_v3", { chunks, admin_token: adminToken });
  if (error) throw new Error(error.message.includes("Unauthorized") ? "Araştırma yetkilendirmesi geçersiz." : "Bilgiler ana havuza kaydedilemedi.");

  const outcome = data as { inserted: number; linked: number; total_for_topic: number };
  if (!outcome || Number(outcome.total_for_topic) < 1) throw new Error("Bilgi havuzuna yazma doğrulaması başarısız; görev tamamlanmadı.");
  return {
    scannedPages: orderedPages.length, preparedChunks: chunks.length,
    saved: Number(outcome.inserted ?? 0), linked: Number(outcome.linked ?? 0),
    totalForTopic: Number(outcome.total_for_topic),
  };
}

export async function runResearchBatch(adminToken: string, requestedBatch = 1) {
  const client = db();
  const batch = Math.max(1, Math.min(5, requestedBatch));

  const worker = async (): Promise<{ topic: string; status: string; saved?: number; linked?: number; totalForTopic?: number; error?: string }> => {
    const { data, error } = await client.rpc("autonomous_research_claim", { admin_token: adminToken });
    if (error) throw new Error("Araştırma kuyruğu okunamadı veya yetki doğrulanamadı.");
    const job = data as ResearchJob | null;
    if (!job) return { topic: "", status: "queue-empty-or-paused" };

    try {
      const outcome = await researchOne(client, adminToken, job);
      const { data: finished, error: finishError } = await client.rpc("autonomous_research_finish", {
        admin_token: adminToken, job_id: job.id, succeeded: true,
        scanned_pages: outcome.scannedPages, saved_chunks: outcome.saved + outcome.linked, error_message: null,
      });
      if (finishError || finished !== true) throw new Error("Bilgi havuzu doğrulaması tamamlanamadı; görev başarıyla kapatılmadı.");
      return { topic: job.konu, status: "completed", saved: outcome.saved, linked: outcome.linked, totalForTopic: outcome.totalForTopic };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Bilinmeyen araştırma hatası.";
      await client.rpc("autonomous_research_finish", {
        admin_token: adminToken, job_id: job.id, succeeded: false,
        scanned_pages: 0, saved_chunks: 0, error_message: message,
      });
      return { topic: job.konu, status: "failed", error: message };
    }
  };

  return Promise.all(Array.from({ length: batch }, () => worker()));
}
