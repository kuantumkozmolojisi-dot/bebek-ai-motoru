const STOP = new Set(["ve", "ile", "ya", "veya", "icin", "bir", "bu", "da", "de", "nedir", "nasil", "hakkinda", "bilgi", "bilgisi"]);
const NUMBERS: Record<string, string> = { i: "1", ii: "2", iii: "3", birinci: "1", ikinci: "2", ucuncu: "3" };

/** Unicode/Türkçe uyumlu karşılaştırma anahtarı; özgün başlığı değiştirmez. */
export function fold(value: string): string {
  return value.normalize("NFKD").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/\p{M}/gu, "").normalize("NFC");
}
export function normalizeTopicKey(value: string): string { return fold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((word) => NUMBERS[word] ?? word).join("-"); }
export function tokens(value: string): string[] {
  return fold(value).split(/[^\p{L}\p{N}]+/u).map((word) => NUMBERS[word] ?? word)
    .filter((word) => (word.length > 1 || /^\d$/u.test(word)) && !STOP.has(word));
}
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.length - short.length <= 5 && long.startsWith(short);
}
export function sameTopic(a: string, b: string): boolean {
  const left = tokens(a); const right = tokens(b);
  if (!left.length || !right.length) return false;
  const covered = left.filter((word) => right.some((other) => sameWord(word, other))).length;
  const reverse = right.filter((word) => left.some((other) => sameWord(word, other))).length;
  return covered / left.length >= 0.8 && reverse / right.length >= 0.8;
}
export function titleScore(topic: string, title: string): number {
  const wanted = tokens(topic); const found = tokens(title);
  if (!wanted.length || !found.length) return 0;
  const topicCover = wanted.filter((w) => found.some((f) => sameWord(w, f))).length / wanted.length;
  const titleCover = found.filter((f) => wanted.some((w) => sameWord(w, f))).length / found.length;
  let score = 0;
  if (topicCover === 1 && titleCover === 1) score = 100;
  else if (topicCover === 1) score = 70 + titleCover * 10;
  else if (titleCover === 1 && topicCover >= 0.5) score = 50 + topicCover * 10;
  if (score && /listesi|kronolojisi|anlam ayrımı/i.test(title) && !/listesi|kronolojisi/i.test(topic)) score -= 30;
  return score;
}
export function cleanText(value: string): string {
  const text = value.replace(/\r/g, "").replace(/[\t  ]+/g, " ").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const tail = /\n(Kaynakça|Kaynaklar|Dış bağlantılar|Ayrıca bakınız|Notlar|Konuyla ilgili yayınlar)\s*(\n|$)/.exec(text);
  return tail && tail.index > 200 ? text.slice(0, tail.index).trim() : text;
}
export function assessContentQuality(value: string): { acceptable: boolean; qualityStatus: "good" | "low_content" | "too_short"; reason?: string; words: number } {
  const words = value.split(/\s+/u).filter(Boolean).length;
  if (value.length < 280 || words < 35) return { acceptable: false, qualityStatus: "too_short", reason: "İçerik çok kısa (" + value.length + " karakter, " + words + " kelime).", words };
  if (value.length < 700 || words < 90) return { acceptable: true, qualityStatus: "low_content", reason: "İçerik uzunluğu düşük; editoryal inceleme önerilir.", words };
  return { acceptable: true, qualityStatus: "good", words };
}
export function splitChunks(value: string, maxChunks = 12): string[] {
  const chunks: string[] = []; let start = 0;
  while (start < value.length && chunks.length < maxChunks) {
    let end = Math.min(start + 3500, value.length);
    if (end < value.length) {
      const paragraph = value.lastIndexOf("\n\n", end); const sentence = value.lastIndexOf(". ", end);
      const preferred = Math.max(paragraph, sentence);
      if (preferred > start + 1800) end = preferred + (preferred === sentence ? 1 : 2);
    }
    const part = value.slice(start, end).trim();
    if (part.length >= 100) chunks.push(part);
    if (end >= value.length) break;
    start = Math.max(start + 1, end - 250);
  }
  return chunks;
}
