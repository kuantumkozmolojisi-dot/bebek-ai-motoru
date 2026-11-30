export type WikiPage = { pageid: number; title: string; extract?: string };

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

/** Returns only search results whose titles materially overlap the requested curriculum topic. */
export async function findRelevantWikipediaPages(topic: string, maxPages = 3): Promise<WikiPage[]> {
  const headers = {
    "User-Agent": "BebekAIMotoru/0.7 (curriculum-focused educational research; Turkish Wikipedia API)",
    "Accept": "application/json",
  };
  const searchParams = new URLSearchParams({
    action: "query", list: "search", format: "json", srsearch: topic,
    srnamespace: "0", srlimit: "12",
  });
  const searchResponse = await fetch(`https://tr.wikipedia.org/w/api.php?${searchParams}`, {
    headers, cache: "no-store", signal: AbortSignal.timeout(18000),
  });
  if (!searchResponse.ok) throw new Error(`Wikipedia konu araması başarısız (HTTP ${searchResponse.status}).`);
  const searchPayload: { query?: { search?: Array<{ pageid: number; title: string }> } } = await searchResponse.json();
  const threshold = topicTokens(topic).length <= 1 ? 0.75 : 0.5;
  const relevant = (searchPayload.query?.search ?? [])
    .map(page => ({ ...page, relevance: titleRelevance(topic, page.title) }))
    .filter(page => page.relevance >= threshold)
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, Math.max(1, Math.min(5, maxPages)));
  if (!relevant.length) {
    throw new Error("Konu adıyla yeterince örtüşen Türkçe Wikipedia sayfası bulunamadı; ilgisiz içerik kaydedilmedi.");
  }

  const contentParams = new URLSearchParams({
    action: "query", format: "json", prop: "extracts", exintro: "0",
    explaintext: "1", exsectionformat: "plain",
    pageids: relevant.map(page => page.pageid).join("|"),
  });
  const contentResponse = await fetch(`https://tr.wikipedia.org/w/api.php?${contentParams}`, {
    headers, cache: "no-store", signal: AbortSignal.timeout(18000),
  });
  if (!contentResponse.ok) throw new Error(`Wikipedia içerik isteği başarısız (HTTP ${contentResponse.status}).`);
  const contentPayload: { query?: { pages?: Record<string, WikiPage> } } = await contentResponse.json();
  const pageMap = contentPayload.query?.pages ?? {};
  return relevant.map(result => pageMap[String(result.pageid)]).filter((page): page is WikiPage => Boolean(page));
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
