"use client";

import { FormEvent, useState } from "react";

type Result = { saved: number; pages: number; keyword: string; source: string };

export default function Home() {
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setResult(null);
    setError("");
    try {
      const response = await fetch("/api/veri-avcisi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "İşlem başarısız oldu.");
      setResult(data as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-5 py-10 sm:px-8 sm:py-16">
      <div className="mb-12 inline-flex w-fit items-center gap-2 rounded-full border border-blue-400/20 bg-blue-400/10 px-3 py-1.5 text-xs text-blue-200">
        <span className="h-2 w-2 rounded-full bg-blue-400" />
        Kişisel yapay zekâ araştırma projesi
      </div>
      <section className="max-w-3xl">
        <p className="mb-4 text-sm font-semibold uppercase tracking-[.24em] text-violet-300">Kendi bilgi havuzumuzu kuruyoruz</p>
        <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">
          Bebek <span className="bg-gradient-to-r from-blue-300 to-violet-300 bg-clip-text text-transparent">AI</span>
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">
          Harici üretken yapay zekâ API’si kullanmadan, açık kaynaklardan bilgi toplayan
          ve kendi algoritmalarımızla işleyeceğimiz deneysel bir motor.
        </p>
      </section>
      <section className="mt-12 rounded-3xl border border-violet-400/20 bg-violet-400/[.06] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.2em] text-violet-300">Modül 01</p>
            <h2 className="mt-2 text-2xl font-bold">Veri Avcısı</h2>
          </div>
          <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs text-emerald-200">Wikipedia bağlantısı</span>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
          Bir konu ara. Veri Avcısı Türkçe Vikipedi’de ilgili sayfaları bulsun,
          metinleri temizleyip parçalara ayırsın ve kendi bilgi veritabanımıza kaydetsin.
        </p>
        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <input value={keyword} onChange={(event) => setKeyword(event.target.value)} minLength={2} maxLength={80} required
            placeholder="Örn. enzimler, fotosentez, Osmanlı tarihi..."
            className="min-h-12 min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-4 text-base text-white outline-none placeholder:text-slate-500 focus:border-violet-400" />
          <button disabled={loading} className="min-h-12 rounded-xl bg-violet-500 px-6 font-semibold text-white transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-60">
            {loading ? "Bilgiler toplanıyor..." : "Bilgi topla"}
          </button>
        </form>
        {loading && <p className="mt-4 text-sm text-slate-400">Wikipedia aranıyor, metinler temizleniyor ve veritabanına kaydediliyor. Biraz sürebilir.</p>}
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        {result && <div role="status" className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-100">
          <strong>İşlem tamamlandı!</strong> “{result.keyword}” araması için {result.pages} sayfa tarandı ve {result.saved} metin parçası bilgi havuzuna kaydedildi.
        </div>}
      </section>
      <section className="mt-5 grid gap-4 sm:grid-cols-2">
        <article className="rounded-2xl border border-white/10 bg-white/[.035] p-5">
          <p className="text-xs text-slate-500">MODÜL 02</p><h2 className="mt-3 text-xl font-semibold">Bebek AI sohbet motoru</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">Bilgi havuzundaki metinleri TF-IDF ve benzerlik algoritmalarıyla bulup cevap oluşturma. Sonraki aşama.</p>
        </article>
        <article className="rounded-2xl border border-white/10 bg-white/[.035] p-5">
          <p className="text-xs text-slate-500">TEMEL İLKE</p><h2 className="mt-3 text-xl font-semibold">Harici AI API yok</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">OpenAI, Anthropic veya Gemini üretim API’si kullanılmaz. Veri kaynağı bu modülde Türkçe Vikipedi API’sidir.</p>
        </article>
      </section>
      <footer className="mt-auto pt-16 text-xs text-slate-600">Bebek AI Motoru · Geliştirme sürümü</footer>
    </main>
  );
}
