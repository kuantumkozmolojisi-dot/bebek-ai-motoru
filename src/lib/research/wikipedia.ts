import { titleScore, tokens, sameWord } from "./text";

export type WikiPage = { pageid: number; title: string; extract: string; categories: string[] };
export type Candidate = { pageid: number; title: string };

const API = "https://tr.wikipedia.org/w/api.php";
const HEADERS = {
  "User-Agent": "BebekAIMotoru/1.0 (https://bebek-ai-motoru.vercel.app; https://github.com/kuantumkozmolojisi-dot/bebek-ai-motoru)",
  Accept: "application/json",
};
const GAP_MS = 400;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type ApiPage = {
  pageid?: number; title: string; missing?: boolean; length?: number; extract?: string;
  categories?: Array<{ title: string }>; pageprops?: Record<string, string>;
};
type ApiResponse = { query?: { pages?: ApiPage[]; search?: Array<{ pageid: number; title: string; snippet?: string }> }; error?: { info?: string } };

/** Tek tek ve aralıklı istek atar; Vikipedi yavaşlamamızı isterse bekleyip yeniden dener. */
async function call(params: Record<string, string>): Promise<ApiResponse> {
  const url = `${API}?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params })}`;
  for (let attempt = 0; ; attempt += 1) {
    await wait(GAP_MS);
    const response = await fetch(url, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(15000) });
    if ((response.status === 429 || response.status === 503) && attempt < 2) {
      const retryAfter = Number(response.headers.get("retry-after")) || 0;
      await wait(Math.min(10000, retryAfter * 1000 || 2000 * (attempt + 1)));
      continue;
    }
    if (!response.ok) throw new Error(`Vikipedi isteği başarısız (HTTP ${response.status}).`);
    const payload = (await response.json()) as ApiResponse;
    if (payload.error) throw new Error(`Vikipedi hatası: ${payload.error.info ?? "bilinmiyor"}`);
    return payload;
  }
}

/** Aranan konuyla gerçekten ilişkili en fazla `max` sayfayı döndürür. */
export async function searchPages(topic: string, max = 3): Promise<Candidate[]> {
  const lookup = (await call({
    titles: topic.replace(/\|/g, " "), redirects: "1", prop: "pageprops", ppprop: "disambiguation",
  })).query?.pages?.[0];
  // Anlam ayrımı sayfasında kaydedilecek bilgi yoktur; asıl maddeler arama sonuçlarından seçilir.
  const ambiguous = lookup?.pageprops?.disambiguation !== undefined;
  const direct = ambiguous ? undefined : lookup;
  const results = (await call({ list: "search", srsearch: topic, srnamespace: "0", srlimit: "10" })).query?.search ?? [];
  const found = ambiguous ? results.filter((page) => page.pageid !== lookup?.pageid) : results;

  const ranked = found
    .map((page, index) => ({ pageid: page.pageid, title: page.title, score: titleScore(topic, page.title), index }))
    .filter((page) => page.score > 0);
  if (direct?.pageid && !direct.missing) {
    const others = ranked.filter((page) => page.pageid !== direct.pageid);
    ranked.splice(0, ranked.length, { pageid: direct.pageid, title: direct.title, score: 200, index: -1 }, ...others);
  }
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  if (ranked.length) return ranked.slice(0, max).map(({ pageid, title }) => ({ pageid, title }));

  // Başlıkta eşleşme yoksa: ilk arama sonucu (anlam ayrımında ilk üçü), kelimelerin çoğunu içeriyorsa kabul edilir.
  const wanted = tokens(topic);
  for (const page of found.slice(0, ambiguous ? 3 : 1)) {
    const text = tokens(`${page.title} ${(page.snippet ?? "").replace(/<[^>]+>/g, "").replace(/&[^;]+;/g, " ")}`);
    const cover = wanted.filter((w) => text.some((t) => sameWord(w, t))).length / Math.max(1, wanted.length);
    if (cover >= 0.6) return [{ pageid: page.pageid, title: page.title }];
  }
  throw new Error("Bu konuyla ilişkili Türkçe Vikipedi sayfası bulunamadı; ilgisiz içerik kaydedilmedi.");
}

/** Sayfanın TAM metnini getirir. Not: exintro parametresi hiç gönderilmemelidir. */
export async function fetchPage(pageid: number): Promise<WikiPage | null> {
  const payload = await call({
    pageids: String(pageid), prop: "extracts|categories|pageprops", explaintext: "1", exsectionformat: "plain",
    cllimit: "50", clshow: "!hidden", ppprop: "disambiguation",
  });
  const page = payload.query?.pages?.[0];
  if (!page?.pageid || page.missing || page.pageprops?.disambiguation !== undefined) return null;
  return {
    pageid: page.pageid, title: page.title, extract: page.extract ?? "",
    categories: (page.categories ?? []).map((c) => c.title.replace(/^Kategori:/, "")),
  };
}

function worthResearching(page: ApiPage, minLength: number): boolean {
  return Boolean(page.pageid) && !page.missing && (page.length ?? 0) >= minLength
    && page.title.length >= 3 && page.title.length <= 80 && !/^\d/.test(page.title)
    && !/listesi|anlam ayrımı|kronolojisi|seçimleri|sezonu/i.test(page.title);
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function candidates(pages: ApiPage[], minLength: number): Candidate[] {
  return shuffle(pages.filter((p) => worthResearching(p, minLength)).map((p) => ({ pageid: p.pageid as number, title: p.title })));
}

/** Havuzdaki sayfaların bağlantı verdiği maddeler (ilgili yeni konular). */
export async function relatedPages(seedTitles: string[]): Promise<Candidate[]> {
  if (!seedTitles.length) return [];
  const payload = await call({ titles: seedTitles.join("|"), generator: "links", gplnamespace: "0", gpllimit: "max", prop: "info" });
  return candidates(payload.query?.pages ?? [], 5000);
}

/** Rastgele ama yeterince uzun maddeler (herhangi bir konu). */
export async function randomPages(): Promise<Candidate[]> {
  const payload = await call({ generator: "random", grnnamespace: "0", grnlimit: "200", prop: "info" });
  return candidates(payload.query?.pages ?? [], 7000);
}

export function pageUrl(title: string): string {
  return `https://tr.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/")}`;
}
