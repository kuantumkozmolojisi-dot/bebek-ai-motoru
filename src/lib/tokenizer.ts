export type TokenizerJson = {
  model: { vocab: Record<string, number>; merges: Array<string | [string, string]> };
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const byteEncoder = new Map<number, string>();
const byteDecoder = new Map<string, number>();
(() => {
  const bytes: number[] = [];
  for (let i = 33; i <= 126; i++) bytes.push(i);
  for (let i = 161; i <= 172; i++) bytes.push(i);
  for (let i = 174; i <=  સુ244; i++) bytes.push(i);
  const chars = [...bytes];
  let extra = 0;
  for (let b = 0; b < 256; b++) {
    if (!bytes.includes(b)) { bytes.push(b); chars.push(256 + extra++); }
  }
  bytes.forEach((b, i) => {
    const ch = String.fromCodePoint(chars[i]);
    byteEncoder.set(b, ch);
    byteDecoder.set(ch, b);
  });
})();

export class ByteBpeTokenizer {
  private readonly vocab: Record<string, number>;
  private readonly inverse: string[];
  private readonly ranks = new Map<string, number>();
  private readonly regex = /'s|'t|'re|'ve|'m|'ll|'d| ?\\p{L}+| ?\\p{N}+| ?[^\\s\\p{L}\\p{N}]+|\\s+(?!\\S)|\\s+/giu;

  constructor(data: TokenizerJson) {
    this.vocab = data.model.vocab;
    this.inverse = [];
    for (const [token, id] of Object.entries(this.vocab)) this.inverse[id] = token;
    data.model.merges.forEach((pair, index) => {
      const [a, b] = Array.isArray(pair) ? pair : pair.split(" ");
      this.ranks.set(a + "\\u0000" + b, index);
    });
  }

  encode(text: string): number[] {
    const ids: number[] = [];
    for (const piece of text.match(this.regex) ?? []) {
      const symbols = [...encoder.encode(piece)].map((b) => byteEncoder.get(b) ?? "");
      let parts = symbols;
      while (parts.length > 1) {
        let bestRank = Number.POSITIVE_INFINITY;
        let bestIndex = -1;
        for (let i = 0; i < parts.length - 1; i++) {
          const rank = this.ranks.get(parts[i] + "\\u0000" + parts[i + 1]);
          if (rank !== undefined && rank < bestRank) { bestRank = rank; bestIndex = i; }
        }
        if (bestIndex < 0) break;
        parts = [...parts.slice(0, bestIndex), parts[bestIndex] + parts[bestIndex + 1], ...parts.slice(bestIndex + 2)];
      }
      for (const token of parts) ids.push(this.vocab[token] ?? 1);
    }
    return ids;
  }

  decode(ids: number[]): string {
    const bytes: number[] = [];
    for (const id of ids) {
      if (id <= 3) continue;
      const token = this.inverse[id];
      if (!token) continue;
      for (const ch of token) {
        const byte = byteDecoder.get(ch);
        if (byte !== undefined) bytes.push(byte);
      }
    }
    return decoder.decode(new Uint8Array(bytes));
  }
}
