import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { cleanWikipediaText, findRelevantWikipediaPages, splitWikipediaChunks, wikipediaPageUrl } from "@/lib/research/wikipedia";

type ResearchJob = { id: string; konu: string; kategori: string; deneme_sayisi: number; topic_id: string | null };

function db(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase ortam ayarları eksik.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function researchOne(client: SupabaseClient, adminToken: string, job: ResearchJob) {
  if (!job.topic_id) throw new Error("Konu kaydı ile araştırma kuyruğu arasında bağlantı bulunamadı.");
  const pages = await findRelevantWikipediaPages(job.konu, 3);
  const chunks: Array<{ baslik: string; icerik: string; kaynak_url: string; konu: string; parca_sirasi: number; topic_id: string }> = [];

  for (const page of pages) {
    const body = cleanWikipediaText(page.extract ?? "");
    if (body.length < 100) continue;
    for (const part of splitWikipediaChunks(body, 20 - chunks.length)) {
      chunks.push({
        baslik: page.title, icerik: part, kaynak_url: wikipediaPageUrl(page.title),
        konu: job.konu, parca_sirasi: chunks.length, topic_id: job.topic_id,
      });
      if (chunks.length >= 20) break;
    }
    if (chunks.length >= 20) break;
  }

  if (!chunks.length) throw new Error("Eşleşen sayfalarda kaydedilebilir metin bulunamadı.");
  const { data, error } = await client.rpc("save_wikipedia_chunks_v3", { chunks, admin_token: adminToken });
  if (error) throw new Error(error.message.includes("Unauthorized") ? "Araştırma yetkilendirmesi geçersiz." : "Bilgiler ana havuza kaydedilemedi.");

  const outcome = data as { inserted: number; linked: number; total_for_topic: number };
  if (!outcome || Number(outcome.total_for_topic) < 1) throw new Error("Bilgi havuzuna yazma doğrulaması başarısız; görev tamamlanmadı.");
  return {
    scannedPages: pages.length, preparedChunks: chunks.length,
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
