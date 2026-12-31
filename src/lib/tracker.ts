export const FOCUS_AREAS = [
  "Genel paragraf",
  "Ana düşünce",
  "Yardımcı düşünce",
  "Çıkarım / yorum",
  "Paragraf tamamlama",
  "Paragrafın akışı",
  "Anlatım teknikleri",
  "Sözcük / cümle anlamı",
] as const;

export type FocusArea = (typeof FOCUS_AREAS)[number];

export function normalizeFocus(value: unknown): FocusArea {
  return FOCUS_AREAS.includes(value as FocusArea) ? (value as FocusArea) : FOCUS_AREAS[0];
}

export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
}
