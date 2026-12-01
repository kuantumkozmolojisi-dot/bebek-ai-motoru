import { adminRpc } from "@/lib/db";
import { classify } from "./classify";
import { cleanText, splitChunks } from "./text";
import { Candidate, fetchPage, pageUrl, randomPages, relatedPages, searchPages } from "./wikipedia";

export type Job = { id: string; konu: string; kategori: string; wiki_page_id: number | null };
export type ResearchResult = {
  topic: string; status: "completed" | "failed"; error?: string;
  inserted?: number; updated?: number; existing?: number; total?: number; category?: string;
};
export type Dashboard = {
  settings: { enabled: boolean; batch_size: number; last_run_at: string | null };
  stats: { pending: number; running: number; completed: number; chunks: number };
  jobs: Array<{ id: string; konu: string; kategori: string; durum: string; deneme_sayisi: number; kaydedilen_parca: number; son_hata: string | null; updated_at: string }>;
};

export const dashboard = () => adminRpc<Dashboard>("research_dashboard");

/** Tek bir görevi uçtan uca işler: sayfa bul, tam metni al, parçala, kaydet. */
export async function processJob(job: Job): Promise<ResearchResult> {
  try {
    const targets = job.wiki_page_id ? [{ pageid: Number(job.wiki_page_id) }] : await searchPages(job.konu, 3);
    const pages: Array<{ page_id: number; title: string; url: string; chunks: string[] }> = [];
    let category = "";
    for (const target of targets) {
      const page = await fetchPage(target.pageid);
      if (!page) continue;
      const chunks = splitChunks(cleanText(page.extract));
      if (!chunks.length) continue;
      category ||= classify(page.title, page.categories, page.extract);
      pages.push({ page_id: page.pageid, title: page.title, url: pageUrl(page.title), chunks });
    }
    if (!pages.length) throw new Error("Sayfalarda kaydedilebilir metin bulunamadı.");
    const saved = await adminRpc<{ inserted: number; updated: number; existing: number; total: number; category: string }>(
      "research_complete", { p_job_id: job.id, p_category: category, pages },
    );
    return { topic: job.konu, status: "completed", ...saved };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen araştırma hatası.";
    await adminRpc("research_fail", { p_job_id: job.id, p_message: message });
    return { topic: job.konu, status: "failed", error: message };
  }
}

export async function runNext(): Promise<ResearchResult | null> {
  const job = await adminRpc<Job | null>("research_claim");
  return job ? processJob(job) : null;
}

async function enqueue(found: Candidate[], limit: number): Promise<number> {
  if (limit < 1 || !found.length) return 0;
  const items = found.slice(0, 100).map((c) => ({ konu: c.title, page_id: c.pageid, oncelik: 50, limit }));
  return adminRpc<number>("research_enqueue", { items });
}

/**
 * Kuyrukta `target` kadar bekleyen konu yoksa yenilerini keşfeder.
 * Yarısı havuzdaki sayfaların bağlantılarından, kalanı rastgele uzun maddelerden gelir.
 * Daha önce aranan konu ve sayfalar veritabanı tarafından elenir.
 */
export async function fillQueue(target: number): Promise<number> {
  const missing = target - (await dashboard()).stats.pending;
  if (missing <= 0) return 0;
  const seeds = await adminRpc<string[]>("research_seeds", { p_count: 3 });
  const related = await relatedPages(seeds);
  let added = await enqueue(related, Math.ceil(missing / 2));
  for (let round = 0; round < 3 && added < missing; round += 1) {
    added += await enqueue(await randomPages(), missing - added);
  }
  if (added < missing) added += await enqueue(related, missing - added);
  return added;
}

/** Zamanlanmış tur: `count` farklı konuyu süre sınırı içinde sırayla araştırır. */
export async function runAutonomous(count: number, deadline: number) {
  const discovered = await fillQueue(count);
  const results: ResearchResult[] = [];
  while (results.length < count && Date.now() < deadline) {
    const result = await runNext();
    if (!result) break;
    results.push(result);
  }
  return { discovered, results };
}
