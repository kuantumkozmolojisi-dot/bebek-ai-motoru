"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Dashboard, ResearchResult } from "@/lib/research/engine";
import { api, message } from "./api";
import { card, errorBox, input, okBox, primary, secondary } from "./ui";

const FOLDERS = ["Biyoloji", "Sağlık", "Kimya", "Fizik", "Matematik", "Astronomi", "Edebiyat", "Tarih", "Coğrafya", "Spor", "Sanat", "Teknoloji", "Genel Bilgiler"];
const STATUS: Record<string, [string, string]> = {
  pending: ["Bekliyor", "bg-slate-700/70 text-slate-300"],
  running: ["Araştırılıyor", "bg-cyan-400/10 text-cyan-200"],
  completed: ["Tamamlandı", "bg-emerald-400/10 text-emerald-200"],
  failed: ["Hata", "bg-rose-400/10 text-rose-200"],
};
type Claim = { status: "busy" | "already"; topic?: string; total?: number; category?: string };

const summary = (r: ResearchResult) =>
  r.status === "completed"
    ? `${r.category} / ${r.topic}: ${r.inserted ?? 0} yeni, ${r.updated ?? 0} güncellenen, ${r.existing ?? 0} zaten kayıtlı parça (klasörde ${r.total ?? 0}).`
    : `${r.topic}: ${r.error}`;

export function ResearchPanel({ admin, onSaved }: { admin: boolean; onSaved: () => void }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [konu, setKonu] = useState("");
  const [kategori, setKategori] = useState("");
  const [busy, setBusy] = useState<"" | "search" | "auto" | "other">("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [repeat, setRepeat] = useState("");
  const [log, setLog] = useState<ResearchResult[]>([]);
  const [progress, setProgress] = useState("");
  const stop = useRef(false);

  const refresh = useCallback(async () => {
    try { setData(await api<Dashboard>("/api/arastirma")); }
    catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function run(kind: "search" | "auto" | "other", task: () => Promise<void>) {
    setBusy(kind); setError(""); setNotice("");
    try { await task(); }
    catch (e) { setError(message(e)); }
    finally { setBusy(""); setProgress(""); await refresh(); onSaved(); }
  }

  const post = <T,>(body: Record<string, unknown>) => api<T>("/api/arastirma", { method: "POST", body });

  const search = (topic: string, force = false) => run("search", async () => {
    setRepeat("");
    const reply = await post<{ result?: ResearchResult; claim?: Claim }>({ action: "ara", konu: topic, kategori, force });
    if (reply.claim?.status === "already") {
      setRepeat(topic);
      setNotice(`“${reply.claim.topic}” daha önce araştırılmış: ${reply.claim.category} klasöründe ${reply.claim.total} parça var.`);
    } else if (reply.claim) setNotice("Bu konu şu anda araştırılıyor.");
    else if (reply.result?.status === "completed") { setNotice(summary(reply.result)); setKonu(""); }
    else if (reply.result) setError(summary(reply.result));
  });

  const queue = () => run("other", async () => {
    const reply = await post<{ added: number }>({ action: "ekle", konu, kategori });
    setNotice(reply.added ? "Konu kuyruğa eklendi." : "Bu konu daha önce eklenmiş.");
    if (reply.added) setKonu("");
  });

  const autonomous = (count: number) => run("auto", async () => {
    stop.current = false; setLog([]);
    setProgress("Yeni konular keşfediliyor…");
    await post({ action: "hazirla", count });
    for (let i = 0; i < count && !stop.current; i += 1) {
      setProgress(`${i + 1} / ${count}. konu araştırılıyor… (sayfayı açık tut)`);
      const { result } = await post<{ result: ResearchResult | null }>({ action: "sonraki" });
      if (!result) break;
      setLog((old) => [...old, result]);
      await refresh();
    }
    setNotice(stop.current ? "Tur durduruldu." : "Araştırma turu bitti.");
  });

  const settings = (enabled: boolean, batchSize: number) => run("other", async () => {
    await post({ action: "ayarlar", enabled, batchSize });
  });

  const count = data?.settings.batch_size ?? 10;
  const stats: Array<[string, number | undefined]> = [["Bekleyen", data?.stats.pending], ["Tamamlanan", data?.stats.completed], ["Bilgi parçası", data?.stats.chunks]];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{value ?? "–"}</p>
          </div>
        ))}
      </div>

      {admin && (
        <>
          <section className={card}>
            <h2 className="text-lg font-bold">Otonom araştırma</h2>
            <p className="mt-1 text-sm text-slate-400">Sistem sıradaki konuları işler; konu kalmadıysa kendisi yenilerini bulur. Daha önce arananlar atlanır.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className={primary} disabled={Boolean(busy)} onClick={() => void autonomous(count)}>Şimdi {count} konu araştır</button>
              {busy === "auto" && <button className={secondary} onClick={() => { stop.current = true; }}>Bu konudan sonra durdur</button>}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-white/10 pt-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" className="h-5 w-5" checked={data?.settings.enabled ?? false} disabled={!data || Boolean(busy)} onChange={(e) => void settings(e.target.checked, count)} />
                Her gün otomatik çalışsın
              </label>
              <select aria-label="Tur başına konu sayısı" className="min-h-10 rounded-lg border border-white/10 bg-slate-900 px-2" value={count} disabled={!data || Boolean(busy)} onChange={(e) => void settings(data?.settings.enabled ?? false, Number(e.target.value))}>
                {[1, 3, 5, 10].map((n) => <option key={n} value={n}>{n} konu</option>)}
              </select>
              <span className="text-xs text-slate-500">Günlük tur 06:00–07:00 arasında (TSİ) başlar.</span>
            </div>
            {progress && <p role="status" className="mt-3 text-sm text-cyan-200">{progress}</p>}
            {log.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">
                {log.map((r, i) => <li key={i} className={r.status === "completed" ? "text-emerald-200" : "text-rose-300"}>{r.status === "completed" ? "✓" : "✕"} {summary(r)}</li>)}
              </ul>
            )}
          </section>

          <section className={card}>
            <h2 className="text-lg font-bold">Belirli bir konuyu araştır</h2>
            <form className="mt-3 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); void search(konu); }}>
              <input className={input} value={konu} onChange={(e) => setKonu(e.target.value)} minLength={2} maxLength={120} required placeholder="Herhangi bir konu: kara delikler, fotosentez…" />
              <div className="flex flex-wrap gap-2">
                <select aria-label="Klasör" className="min-h-12 rounded-xl border border-white/10 bg-slate-950/70 px-3 text-sm" value={kategori} onChange={(e) => setKategori(e.target.value)}>
                  <option value="">Klasör: otomatik</option>
                  {FOLDERS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <button className={primary} disabled={Boolean(busy)}>{busy === "search" ? "Araştırılıyor…" : "Şimdi araştır"}</button>
                <button type="button" className={secondary} disabled={Boolean(busy) || konu.trim().length < 2} onClick={() => void queue()}>Kuyruğa ekle</button>
              </div>
            </form>
          </section>
        </>
      )}

      {error && <p role="alert" className={errorBox}>{error}</p>}
      {notice && <div role="status" className={okBox}>{notice}{repeat && <button className="ml-2 underline" disabled={Boolean(busy)} onClick={() => void search(repeat, true)}>Yine de yeniden tara</button>}</div>}

      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Son görevler</h2>
          <button className={secondary} onClick={() => void refresh()}>Yenile</button>
        </div>
        {!data?.jobs.length ? <p className="py-4 text-sm text-slate-500">{data ? "Henüz görev yok." : "Yükleniyor…"}</p> : (
          <ul className="mt-2 divide-y divide-white/[.07]">
            {data.jobs.map((job) => (
              <li key={job.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words text-sm">{job.konu}</p>
                  <p className="mt-1 text-xs text-slate-500">{job.kategori} · {job.kaydedilen_parca} parça</p>
                  {job.son_hata && <p className="mt-1 text-xs text-rose-300">{job.son_hata}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${STATUS[job.durum]?.[1] ?? ""}`}>{STATUS[job.durum]?.[0] ?? job.durum}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
