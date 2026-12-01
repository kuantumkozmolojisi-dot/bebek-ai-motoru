import { normalizeTopicKey, titleScore, tokens, sameWord, sameTopic } from "./text";
export type WikiPage = { pageid: number; title: string; extract: string; categories: string[]; fetchedAt: string };
export type Candidate = { pageid: number; title: string };
const API = "https://tr.wikipedia.org/w/api.php";
const HEADERS = {
  "User-Agent": "BebekAIMotoru/1.0 (https://bebek-ai-motoru.vercel.app; https://github.com/kuantumkozmolojisi-dot/bebek-ai-motoru)",
  Accept: "application/json",
};
const GAP_MS = 400;
const MAX_RETRIES = 2;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type ApiPage = { pageid?: number; title: string; missing?: boolean; length?: number; extract?: string; categories?: Array<{ title: string }>; pageprops?: Record<string, string> };
type ApiResponse = { query?: { pages?: ApiPage[]; search?: Array<{ pageid: number; title: string; snippet?: string }> }; error?: { info?: string } };
function retryDelay(response: Response | null, attempt: number): number {
  const retryAfter = response?.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const dateDelay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return Math.min(10000, dateDelay);
  }
  return Math.min(8000, 500 * (2 ** attempt)) + Math.floor(Math.random() * 250);
}
function retryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}
/** Her dış istekte timeout ve sınırlı üstel bekleme uygular. */
async function call(params: Record<string, string>): Promise<ApiResponse> {
  const url = API + "?" + new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params });
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    await wait(GAP_MS);
    let response: Response | null = null;
    try {
      response = await fetch(url, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(12000) });
      if (!response.ok) {
        const error = new Error("Wikipedia HTTP " + response.status);
        if (!retryableStatus(response.status) || attempt === MAX_RETRIES) throw error;
        lastError = error; await wait(retryDelay(response, attempt)); continue;
      }
      const payload = (await response.json()) as ApiResponse;
      if (payload.error) throw new Error("Wikipedia API: " + (payload.error.info ?? "unknown error"));
      return payload;
    } catch (error) {
      lastError = error;
      const isFinal = attempt === MAX_RETRIES;
      const isAbort = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      const isNetwork = error instanceof TypeError;
      if (isFinal || (!isAbort && !isNetwork && response?.ok)) throw error;
      if (response && !retryableStatus(response.status)) throw error;
      await wait(retryDelay(response, attempt));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Wikipedia request failed.");
}
function isDisambiguation(page?: ApiPage): boolean {
  return Boolean(page?.pageprops?.disambiguation !== undefined || /anlam ayrımı|disambiguation/i.test(page?.title ?? ""));
}
/** Aranan konuyla ilişkili, normalize başlıkları tekilleştirilmiş maddeleri döndürür. */
export async function searchPages(topic: string, max = 3): Promise<Candidate[]> {
  let lookup: ApiPage | undefined;
  let lookupError: unknown;
  try {
    lookup = (await call({ titles: topic.replace(/\|/g, " "), redirects: "1", prop: "pageprops", ppprop: "disambiguation" })).query?.pages?.[0];
  } catch (error) {
    lookupError = error;
  }
  const ambiguous = isDisambiguation(lookup);
  const direct = ambiguous ? undefined : lookup;
  let results: Array<{ pageid: number; title: string; snippet?: string }> = [];
  let searchError: unknown;
  try {
    results = (await call({ list: "search", srsearch: topic, srnamespace: "0", srlimit: "15" })).query?.search ?? [];
  } catch (error) {
    searchError = error;
  }
  if (!direct?.pageid && !results?.length && lookupError && searchError) {
    throw new Error("Wikipedia arama ve doğrudan madde sorgusu başarısız: " +
      (lookupError instanceof Error ? lookupError.message : "madde sorgusu hatası") + "; " +
      (searchError instanceof Error ? searchError.message : "arama hatası"));
  }
  const found = results.filter((page) => page.pageid !== lookup?.pageid && !/anlam ayrımı/i.test(page.title));
  const ranked = found.map((page, index) => ({ pageid: page.pageid, title: page.title, score: titleScore(topic, page.title), index }))
    .filter((page) => page.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  if (direct?.pageid && !direct.missing) ranked.unshift({ pageid: direct.pageid, title: direct.title, score: 200, index: -1 });
  const unique = new Map<string, Candidate>();
  for (const page of ranked) {
    const key = normalizeTopicKey(page.title);
    if (key && !unique.has(key) && ![...unique.values()].some((item) => sameTopic(item.title, page.title))) unique.set(key, { pageid: page.pageid, title: page.title });
  }
  if (unique.size) return [...unique.values()].slice(0, max);
  const wanted = tokens(topic);
  for (const page of found.slice(0, ambiguous ? 5 : 2)) {
    const text = tokens(page.title + " " + (page.snippet ?? "").replace(/<[^>]+>/g, "").replace(/&[^;]+;/g, " "));
    const cover = wanted.filter((w) => text.some((t) => sameWord(w, t))).length / Math.max(1, wanted.length);
    if (cover >= 0.6) return [{ pageid: page.pageid, title: page.title }];
  }
  throw new Error("İlgili Türkçe Wikipedia maddesi bulunamadı; ilgisiz içerik kaydedilmedi.");
}
/** Sayfanın tam metnini getirir; özetle sınırlayan exintro parametresi kullanılmaz. */
export async function fetchPage(pageid: number): Promise<WikiPage | null> {
  const payload = await call({ pageids: String(pageid), prop: "extracts|categories|pageprops", explaintext: "1", exsectionformat: "plain", cllimit: "50", clshow: "!hidden", ppprop: "disambiguation" });
  const page = payload.query?.pages?.[0];
  if (!page?.pageid || page.missing || isDisambiguation(page)) return null;
  return { pageid: page.pageid, title: page.title, extract: page.extract ?? "", categories: (page.categories ?? []).map((c) => c.title.replace(/^Kategori:/, "")), fetchedAt: new Date().toISOString() };
}
function worthResearching(page: ApiPage, minLength: number): boolean {
  return Boolean(page.pageid) && !page.missing && !isDisambiguation(page) && (page.length ?? 0) >= minLength
    && page.title.length >= 3 && page.title.length <= 80 && !/^\d/u.test(page.title)
    && !/listesi|anlam ayrımı|kronolojisi|seçimleri|sezonu/i.test(page.title);
}
function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
  return items;
}
function candidates(pages: ApiPage[], minLength: number): Candidate[] {
  const unique = new Map<string, Candidate>();
  for (const page of shuffle(pages.filter((p) => worthResearching(p, minLength)))) {
    const key = normalizeTopicKey(page.title);
    if (key && !unique.has(key)) unique.set(key, { pageid: page.pageid as number, title: page.title });
  }
  return [...unique.values()];
}
export async function relatedPages(seedTitles: string[]): Promise<Candidate[]> {
  if (!seedTitles.length) return [];
  const payload = await call({ titles: seedTitles.join("|"), generator: "links", gplnamespace: "0", gpllimit: "max", prop: "info" });
  return candidates(payload.query?.pages ?? [], 5000);
}
export async function randomPages(): Promise<Candidate[]> {
  const payload = await call({ generator: "random", grnnamespace: "0", grnlimit: "200", prop: "info" });
  return candidates(payload.query?.pages ?? [], 7000);
}
export function pageUrl(title: string): string {
  return "https://tr.wikipedia.org/wiki/" + encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/");
}
