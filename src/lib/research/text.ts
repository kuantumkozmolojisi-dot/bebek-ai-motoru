const STOP = new Set(["ve", "ile", "ya", "veya", "icin", "bir", "bu", "da", "de", "nedir", "nasil", "hakkinda", "bilgi", "bilgisi"]);
const NUMBERS: Record<string, string> = { i: "1", ii: "2", iii: "3", birinci: "1", ikinci: "2", ucuncu: "3" };

/** Türkçe karakterleri sadeleştirir; karşılaştırma ve sınıflandırma için kullanılır. */
export function fold(value: string): string {
  return value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function tokens(value: string): string[] {
  return fold(value)
    .split(/[^a-z0-9]+/)
    .map((word) => NUMBERS[word] ?? word)
    .filter((word) => (word.length > 1 || /^\d$/.test(word)) && !STOP.has(word));
}

/** Basit ek toleransı: "bileşikler" ile "bileşik" aynı kabul edilir. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.length - short.length <= 5 && long.startsWith(short);
}

/** Sayfa başlığının aranan konuyla uyum puanı. 0 = ilgisiz. */
export function titleScore(topic: string, title: string): number {
  const wanted = tokens(topic);
  const found = tokens(title);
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
  // Kaynakça ve bağlantı bölümleri bilgi içermez; ilkinden itibaren kesilir.
  const tail = /\n(Kaynakça|Kaynaklar|Dış bağlantılar|Ayrıca bakınız|Notlar|Konuyla ilgili yayınlar)\s*(\n|$)/.exec(text);
  return tail && tail.index > 200 ? text.slice(0, tail.index).trim() : text;
}

export function splitChunks(value: string, maxChunks = 12): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < value.length && chunks.length < maxChunks) {
    let end = Math.min(start + 3500, value.length);
    if (end < value.length) {
      const paragraph = value.lastIndexOf("\n\n", end);
      const sentence = value.lastIndexOf(". ", end);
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
