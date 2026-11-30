export type WikiPage = { pageid: number; title: string; extract?: string };

const WIKIPEDIA_API = "https://tr.wikipedia.org/w/api.php";
const WIKIPEDIA_HEADERS = {
  "User-Agent": "BebekAIMotoru/1.0 (https://bebek-ai-motoru.vercel.app; educational research project)",
  "Accept": "application/json",
};

function wait(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function fetchWikipediaJson<T>(params: URLSearchParams, requestLabel: string): Promise<T> {
  const url = `${WIKIPEDIA_API}?${params.toString()}`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(url, {
      headers: WIKIPEDIA_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(18000),
    });

    if (response.status === 429 && attempt === 0) {
      await wait(2000);
      continue;
    }
    if (!response.ok) {
      throw new Error(`Wikipedia ${requestLabel} başarısız (HTTP ${response.status}).`);
    }
    return await response.json() as T;
  }

  throw new Error(`Wikipedia ${requestLabel} başarısız (HTTP 429; tekrar denemesi de başarısız).`);
}

function topicTokens(value: string): string[] {
  const stopWords = new Set(["ve", "ile", "ya", "veya", "icin", "bir", "bu", "da", "de"]);
  const normalized = value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return normalized.split(/[^a-z0-9]+/).filter(token => token.length > 2 && !stopWords.has(token)).map(token => {
    const suffixes = ["larindan", "lerinden", "larinin", "lerinin", "larina", "lerine", "lari", "leri", "lardan", "lerden", "larda", "lerde", "lar", "ler", "nin", "nın", "nun", "nün", "dan", "den", "tan", "ten", "in", "ın", "un", "ün", "ı", "i", "u", "ü"];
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
  const matches = wanted.filter(word => candidate.some(other =>
    word === other || (Math.min(word.length, other.length) >= 5 && (word.startsWith(other) || other.startsWith(word)))
  ));
  return matches.length / wanted.length;
}

/** Fetches Wikipedia search and page extracts sequentially, with explicit API identification and 429 retry. */
export async function findRelevantWikipediaPages(topic: string, maxPages = 3): Promise<WikiPage[]> {
  const searchParams = new URLSearchParams({
    action: "query", list: "search", format: "json", srsearch: topic,
    srnamespace: "0", srlimit: "12",
  });
  const searchPayload = await fetchWikipediaJson<{ query?: { search?: Array<{ pageid: number; title: string }> } }>(
    searchParams,
    "konu araması",
  );

  const threshold = topicTokens(topic).length <= 1 ? 0.75 : 0.5;
  const relevant = (searchPayload.query?.search ?? [])
    .map(page => ({ ...page, relevance: titleRelevance(topic, page.title) }))
    .filter(page => page.relevance >= threshold)
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, Math.max(1, Math.min(5, maxPages)));

  if (!relevant.length) {
    throw new Error("Konu adıyla yeterince örtüşen Türkçe Wikipedia sayfası bulunamadı; ilgisiz içerik kaydedilmedi.");
  }

  const pages: WikiPage[] = [];
  for (let index = 0; index < relevant.length; index += 1) {
    // Keep at least 500 ms between successful API calls; never request page extracts in parallel.
    await wait(500);
    const contentParams = new URLSearchParams({
      action: "query", format: "json", prop: "extracts", exintro: "0",
      explaintext: "1", exsectionformat: "plain",
      pageids: String(relevant[index].pageid),
    });
    const payload = await fetchWikipediaJson<{ query?: { pages?: Record<string, WikiPage> } }>(
      contentParams,
      `sayfa içeriği (${relevant[index].title})`,
    );
    const page = payload.query?.pages?.[String(relevant[index].pageid)];
    if (page) pages.push(page);
  }

  return pages;
}

export function cleanWikipediaText(value: string): string {
  return value.replace(/\r/g, "").replace(/[\t\u00a0 ]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function splitWikipediaChunks(value: string, maxChunks = 20): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < value.length && chunks.length < maxChunks) {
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

export function wikipediaPageUrl(title: string): string {
  return `https://tr.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/")}`;
}
