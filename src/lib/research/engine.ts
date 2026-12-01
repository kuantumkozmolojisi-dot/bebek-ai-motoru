import { adminRpc } from "@/lib/db";
import { classify } from "./classify";
import { assessContentQuality, cleanText, splitChunks } from "./text";
import { Candidate, fetchPage, pageUrl, randomPages, relatedPages, searchPages } from "./wikipedia";

export type Job = { id: string; konu: string; kategori: string; wiki_page_id: number | null };
export type ResearchResult = {
  topic: string;
  status: "completed" | "skipped" | "failed";
  error?: string;
  reason?: string;
  inserted?: number;
  updated?: number;
  existing?: number;
  total?: number;
  category?: string;
  sourceUrl?: string;
  fetchedAt?: string;
  qualityStatus?: string;
  durationMs?: number;
};
export type Dashboard = {
  settings: { enabled: boolean; batch_size: number; last_run_at: string | null };
  stats: { pending: number; running: number; completed: number; chunks: number };
  jobs: Array<{ id: string; konu: string; kategori: string; durum: string; deneme_sayisi: number; kaydedilen_parca: number; son_hata: string | null; updated_at: string }>;
};
type RunStart = { status: "started"; run_id: string } | { status: "busy"; run_id?: string | null };
type RunSummary = { requested: number; discovered: number; completed: number; skipped: number; failed: number; durationMs: number; error?: string };

export const dashboard = () => adminRpc<Dashboard>("research_dashboard");

async function recordTopic(runId: string | undefined, job: Job, result: ResearchResult): Promise<void> {
  const log = {
    event: "research_topic",
    topic: job.konu,
    job_id: job.id,
    status: result.status,
    reason: result.reason ?? result.error ?? null,
    duration_ms: result.durationMs ?? 0,
    source_url: result.sourceUrl ?? null,
    fetched_at: result.fetchedAt ?? null,
    quality_status: result.qualityStatus ?? null,
  };
  console.info(JSON.stringify(log));
  if (!runId) return;
  try {
    await adminRpc("research_record_topic_result", {
      p_run_id: runId,
      p_job_id: job.id,
      p_topic: job.konu,
      p_status: result.status,
      p_reason: result.reason ?? result.error ?? null,
      p_duration_ms: result.durationMs ?? 0,
      p_source_url: result.sourceUrl ?? null,
      p_fetched_at: result.fetchedAt ?? null,
      p_quality_status: result.qualityStatus ?? null,
    });
  } catch (error) {
    console.error(JSON.stringify({ event: "research_topic_result_persist_failed", topic: job.konu, error: error instanceof Error ? error.message : "unknown" }));
  }
}

async function failJob(job: Job, reason: string): Promise<void> {
  try {
    await adminRpc("research_fail", { p_job_id: job.id, p_message: reason });
  } catch (error) {
    console.error(JSON.stringify({ event: "research_job_failure_persist_failed", topic: job.konu, error: error instanceof Error ? error.message : "unknown" }));
  }
}

/** Tek bir görevi uçtan uca işler; sayfa hataları diğer adayları durdurmaz. */
export async function processJob(job: Job, runId?: string): Promise<ResearchResult> {
  const started = Date.now();
  let sourceUrl: string | undefined;
  let fetchedAt: string | undefined;
  let qualityStatus: string | undefined;
  try {
    const targets = job.wiki_page_id ? [{ pageid: Number(job.wiki_page_id) }] : await searchPages(job.konu, 3);
    const pages: Array<{ page_id: number; title: string; url: string; fetched_at: string; quality_status: string; chunks: string[] }> = [];
    const pageErrors: string[] = [];
    let category = "";
    let skippedReason: string | undefined;

    for (const target of targets) {
      try {
        const page = await fetchPage(target.pageid);
        if (!page) {
          skippedReason = "Sayfa eksik veya anlam ayrımı maddesi.";
          continue;
        }
        const cleaned = cleanText(page.extract);
        const quality = assessContentQuality(cleaned);
        if (!quality.acceptable) {
          skippedReason = quality.reason;
          continue;
        }
        const chunks = splitChunks(cleaned);
        if (!chunks.length) {
          skippedReason = "Sayfa metni anlamlı parçalara ayrılamadı.";
          continue;
        }
        const url = pageUrl(page.title);
        sourceUrl ??= url;
        fetchedAt ??= page.fetchedAt;
        if (quality.qualityStatus !== "good") qualityStatus = quality.qualityStatus;
        else qualityStatus ??= "good";
        category ||= classify(page.title, page.categories, cleaned);
        pages.push({
          page_id: page.pageid,
          title: page.title,
          url,
          fetched_at: page.fetchedAt,
          quality_status: quality.qualityStatus,
          chunks,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Bilinmeyen kaynak hatası.";
        pageErrors.push(message);
        console.warn(JSON.stringify({ event: "research_source_skipped", topic: job.konu, page_id: target.pageid, reason: message }));
      }
    }

    if (!pages.length) {
      const reason = skippedReason ?? pageErrors.join("; ") ?? "Kaydedilebilir kaynak bulunamadı.";
      await failJob(job, reason);
      const result: ResearchResult = { topic: job.konu, status: skippedReason ? "skipped" : "failed", reason, error: skippedReason ? undefined : reason, sourceUrl, fetchedAt, qualityStatus, durationMs: Date.now() - started };
      await recordTopic(runId, job, result);
      return result;
    }

    const saved = await adminRpc<{ inserted: number; updated: number; existing: number; total: number; category: string }>(
      "research_complete", { p_job_id: job.id, p_category: category, pages },
    );
    try {
      await adminRpc("research_update_source_metadata", {
        p_pages: pages.map((page) => ({
          page_id: page.page_id,
          url: page.url,
          fetched_at: page.fetched_at,
          quality_status: page.quality_status,
        })),
      });
    } catch (error) {
      console.warn(JSON.stringify({ event: "research_source_metadata_warning", topic: job.konu, reason: error instanceof Error ? error.message : "unknown" }));
    }
    const result: ResearchResult = {
      topic: job.konu,
      status: "completed",
      ...saved,
      sourceUrl,
      fetchedAt,
      qualityStatus,
      durationMs: Date.now() - started,
      ...(pageErrors.length ? { reason: pageErrors.length + " kaynak adayı atlandı." } : {}),
    };
    await recordTopic(runId, job, result);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bilinmeyen araştırma hatası.";
    await failJob(job, message);
    const result: ResearchResult = { topic: job.konu, status: "failed", error: message, sourceUrl, fetchedAt, qualityStatus, durationMs: Date.now() - started };
    await recordTopic(runId, job, result);
    return result;
  }
}

export async function runNext(runId?: string): Promise<ResearchResult | null> {
  const job = await adminRpc<Job | null>("research_claim");
  return job ? processJob(job, runId) : null;
}

async function enqueue(found: Candidate[], limit: number): Promise<number> {
  if (limit < 1 || !found.length) return 0;
  const items = found.slice(0, 100).map((candidate) => ({ konu: candidate.title, page_id: candidate.pageid, oncelik: 50, limit }));
  return adminRpc<number>("research_enqueue", { items });
}

/** Kaynaklardan biri çalışmazsa diğer keşif yöntemi denenmeye devam eder. */
export async function fillQueue(target: number): Promise<number> {
  const missing = target - (await dashboard()).stats.pending;
  if (missing <= 0) return 0;
  let added = 0;
  let related: Candidate[] = [];
  try {
    const seeds = await adminRpc<string[]>("research_seeds", { p_count: 3 });
    related = await relatedPages(seeds);
    added += await enqueue(related, Math.ceil(missing / 2));
  } catch (error) {
    console.warn(JSON.stringify({ event: "research_discovery_source_failed", source: "related", reason: error instanceof Error ? error.message : "unknown" }));
  }
  for (let round = 0; round < 3 && added < missing; round += 1) {
    try {
      added += await enqueue(await randomPages(), missing - added);
    } catch (error) {
      console.warn(JSON.stringify({ event: "research_discovery_source_failed", source: "random", round, reason: error instanceof Error ? error.message : "unknown" }));
    }
  }
  if (added < missing && related.length) {
    try { added += await enqueue(related, missing - added); } catch (error) {
      console.warn(JSON.stringify({ event: "research_discovery_source_failed", source: "related_fallback", reason: error instanceof Error ? error.message : "unknown" }));
    }
  }
  return added;
}

/** Aynı anda yalnızca bir otonom tur çalıştırır ve tur sonuçlarını veritabanında saklar. */
export async function runAutonomous(count: number, deadline: number) {
  const startedAt = Date.now();
  const lock = await adminRpc<RunStart>("research_run_start", { p_requested: count });
  if (lock.status === "busy") {
    return { busy: true, runId: lock.run_id ?? null, discovered: 0, results: [] as ResearchResult[], summary: { requested: count, discovered: 0, completed: 0, skipped: 0, failed: 0, durationMs: 0 } };
  }

  const runId = lock.run_id;
  let discovered = 0;
  const results: ResearchResult[] = [];
  let runError: string | undefined;
  try {
    try {
      discovered = await fillQueue(count);
    } catch (error) {
      runError = error instanceof Error ? error.message : "Kuyruk keşfi başarısız.";
      console.error(JSON.stringify({ event: "research_queue_fill_failed", reason: runError }));
    }
    while (results.length < count && Date.now() < deadline) {
      try {
        const result = await runNext(runId);
        if (!result) break;
        results.push(result);
      } catch (error) {
        runError = error instanceof Error ? error.message : "Araştırma kuyruğu okunamadı.";
        console.error(JSON.stringify({ event: "research_run_loop_failed", run_id: runId, reason: runError }));
        break;
      }
    }
  } finally {
    const summary: RunSummary = {
      requested: count,
      discovered,
      completed: results.filter((item) => item.status === "completed").length,
      skipped: results.filter((item) => item.status === "skipped").length,
      failed: results.filter((item) => item.status === "failed").length,
      durationMs: Date.now() - startedAt,
      ...(runError ? { error: runError } : {}),
    };
    try {
      await adminRpc("research_run_finish", { p_run_id: runId, p_status: runError ? "failed" : "completed", p_summary: summary });
    } catch (error) {
      console.error(JSON.stringify({ event: "research_run_finish_failed", run_id: runId, reason: error instanceof Error ? error.message : "unknown" }));
    }
    console.info(JSON.stringify({ event: "research_run_finished", run_id: runId, ...summary }));
    return { busy: false, runId, discovered, results, summary };
  }
}
