import { fold } from "./text";

/** Yapay zekâ kullanmadan, anahtar kelimeyle klasör seçimi. Hata yapabilir. */
const RULES: Array<[string, RegExp]> = [
  ["Biyoloji", /\b(biyoloji|hucre|protein|enzim|canli|bitki|hayvan|genetik|bakteri|mantar|memeli|kuslar|bocek|ekoloji|organizma|fotosentez|metabolizma)/g],
  ["Sağlık", /\b(hastalik|tip bilimi|saglik|tedavi|anatomi|ilaclar|cerrahi|sendrom|enfeksiyon)/g],
  ["Kimya", /\b(kimya|bilesik|element|molekul|asit|mineral|polimer)/g],
  ["Fizik", /\b(fizik|kuantum|enerji|parcacik|elektromanyet|termodinamik|mekanik|optik)/g],
  ["Matematik", /\b(matematik|geometri|cebir|teorem|sayilar teorisi|istatistik|kalkulus)/g],
  ["Astronomi", /\b(astronomi|astrofizik|gokbilim|kara delik|gezegen|yildiz|galaksi|takimyildiz|asteroit|uzay)/g],
  ["Edebiyat", /\b(edebiyat|edebi|sair|siir|roman|yazar|destan|oyku|hikaye|nazim)/g],
  ["Tarih", /\b(tarihi|savas|imparatorlu|antlasma|hanedan|sultan|osmanli|selcuklu|uygarlik|devrim|ihtilal|antik)/g],
  ["Coğrafya", /\b(cografya|sehir|ilce|ulke|nehir|gol|dag|ada|koy|belde|yerlesim|iklim)(lar|ler|i|u)?\b/g],
  ["Spor", /\b(spor|futbol|basketbol|voleybol|olimpiyat|sampiyona|atletizm|kulubu)/g],
  ["Sanat", /\b(sanat|muzik|film|ressam|resim|heykel|mimari|album|tiyatro|sinema|sarki)/g],
  ["Teknoloji", /\b(teknoloji|bilgisayar|yazilim|internet|elektronik|muhendislik|programlama|robot|yapay zeka)/g],
];

export const CATEGORIES = [...RULES.map(([name]) => name), "Genel Bilgiler"];

export function classify(title: string, categories: string[], text: string): string {
  const strong = fold(`${title} ${categories.join(" ")}`);
  const weak = fold(text.slice(0, 600));
  let best = "Genel Bilgiler";
  let bestScore = 2;
  for (const [name, rule] of RULES) {
    const score = (strong.match(rule)?.length ?? 0) * 3 + (weak.match(rule)?.length ?? 0);
    if (score > bestScore) { best = name; bestScore = score; }
  }
  return best;
}
