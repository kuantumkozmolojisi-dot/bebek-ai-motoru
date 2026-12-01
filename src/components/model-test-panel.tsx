"use client";

import { FormEvent, useRef, useState } from "react";
import { card, errorBox, input, primary } from "./ui";
import { ByteBpeTokenizer, TokenizerJson } from "@/lib/tokenizer";

type Ort = typeof import("onnxruntime-web");

export function ModelTestPanel() {
  const [prompt, setPrompt] = useState("Enzimler ne işe yarar?");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("Model dosyaları ilk kullanımda tarayıcıya yüklenir.");
  const [error, setError] = useState("");
  const sessionRef = useRef<import("onnxruntime-web").InferenceSession | null>(null);
  const tokenizerRef = useRef<ByteBpeTokenizer | null>(null);
  const ortRef = useRef<Ort | null>(null);

  async function loadModel() {
    if (sessionRef.current && tokenizerRef.current && ortRef.current) return;
    setStatus("Model ve tokenizer yükleniyor…");
    const ort = await import("onnxruntime-web");
    ort.env.wasm.numThreads = 1;
    const [session, tokenizerResponse] = await Promise.all([
      ort.InferenceSession.create("/model/model.onnx", { executionProviders: ["wasm"] }),
      fetch("/model/tokenizer.json"),
    ]);
    if (!tokenizerResponse.ok) throw new Error("Tokenizer dosyası henüz yayınlanmamış.");
    const json = await tokenizerResponse.json() as TokenizerJson;
    sessionRef.current = session;
    tokenizerRef.current = new ByteBpeTokenizer(json);
    ortRef.current = ort;
    setStatus("Model hazır. Çıkarım cihazının tarayıcında çalışır.");
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    setLoading(true); setError(""); setAnswer("");
    try {
      await loadModel();
      const session = sessionRef.current!;
      const tokenizer = tokenizerRef.current!;
      const ort = ortRef.current!;
      const promptIds = tokenizer.encode("Soru: " + prompt.trim() + "\nCevap:");
      if (!promptIds.length) throw new Error("Metin tokenlara dönüştürülemedi.");
      const generated = [...promptIds].slice(-120);
      const maxNew = 72;
      for (let i = 0; i < maxNew; i++) {
        const tensor = new ort.Tensor("int64", BigInt64Array.from(generated, (x) => BigInt(x)), [1, generated.length]);
        const result = await session.run({ [session.inputNames[0]]: tensor });
        const logits = result[session.outputNames[0]].data as Float32Array;
        const vocab = logits.length / generated.length;
        const offset = (generated.length - 1) * vocab;
        let best = 0, bestScore = -Infinity;
        // Greedy decoding is deterministic and makes this early model easier to inspect.
        for (let j = 0; j < vocab; j++) {
          const score = logits[offset + j];
          if (score > bestScore) { bestScore = score; best = j; }
        }
        if (best === 3) break;
        generated.push(best);
        if (generated.length >= 128) break;
      }
      const completion = tokenizer.decode(generated.slice(promptIds.length)).trim();
      setAnswer(completion || "Model bu denemede boş çıktı üretti.");
      setStatus("Deneysel model çalıştı · " + (generated.length - promptIds.length) + " yeni token");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Model çalıştırılamadı.");
      setStatus("Model yükleme/çalıştırma hatası.");
    } finally { setLoading(false); }
  }

  return (
    <section className={card}>
      <h2 className="text-lg font-bold">Eğitilmiş modeli dene</h2>
      <p className="mt-1 text-sm text-slate-400">Bu alan kendi eğittiğimiz küçük Transformer ağırlıklarını kullanır. Wikipedia sohbetinden ayrıdır; model cevabı kaynaklı veya doğru olmak zorunda değildir.</p>
      <form onSubmit={ask} className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input className={input} value={prompt} onChange={(e) => setPrompt(e.target.value)} minLength={2} maxLength={300} required placeholder="Modele bir soru sor…" />
        <button className={primary} disabled={loading}>{loading ? "Model düşünüyor…" : "Modeli çalıştır"}</button>
      </form>
      <p className="mt-3 text-xs text-slate-500">{status}</p>
      {error && <p role="alert" className={errorBox}>{error}</p>}
      {answer && <div className="mt-4 whitespace-pre-wrap rounded-xl border border-violet-400/20 bg-slate-950/50 p-4 text-sm leading-7">{answer}</div>}
    </section>
  );
}
