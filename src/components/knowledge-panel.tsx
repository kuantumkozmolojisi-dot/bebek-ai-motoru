"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, message } from "./api";
import { card, errorBox, input, secondary } from "./ui";

type Folder = { id: string; topic: string; category: string; count: number; updated_at: string };
type Item = { id: string; baslik: string; icerik: string; kaynak_url: string | null; created_at: string };

function Items({ items, admin, onDelete }: { items: Item[]; admin: boolean; onDelete: (item: Item) => void }) {
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <details key={item.id} className="rounded-lg border border-white/[.07] bg-slate-950/60">
          <summary className="cursor-pointer px-3 py-3 text-sm">
            <span className="font-medium">{item.baslik}</span>
            <span className="mt-1 block text-xs text-slate-500">{item.icerik.slice(0, 120)}…</span>
          </summary>
          <div className="border-t border-white/[.07] p-3">
            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-300">{item.icerik}</p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              {item.kaynak_url && <a href={item.kaynak_url} target="_blank" rel="noreferrer" className="text-blue-300 underline">Kaynağı aç (Türkçe Vikipedi, CC BY-SA) ↗</a>}
              <span className="text-slate-500">{new Date(item.created_at).toLocaleDateString("tr-TR")}</span>
              {admin && <button onClick={() => onDelete(item)} className="rounded-lg border border-red-400/30 px-3 py-1.5 text-red-300">Sil</button>}
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}

export function KnowledgePanel({ admin, version }: { admin: boolean; version: number }) {
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState<Record<string, Item[]>>({});
  const [query, setQuery] = useState("");
  const [list, setList] = useState<{ title: string; items: Item[] } | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setError("");
    try {
      const data = await api<{ total: number; folders: Folder[] }>("/api/bilgiler");
      setFolders(data.folders); setTotal(data.total); setOpen({});
    } catch (e) { setError(message(e)); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh, version]);

  async function loadFolder(id: string) {
    if (open[id]) return;
    try {
      const { items } = await api<{ items: Item[] }>(`/api/bilgiler?konu=${id}`);
      setOpen((old) => ({ ...old, [id]: items }));
    } catch (e) { setError(message(e)); }
  }

  async function show(title: string, url: string) {
    setError("");
    try { setList({ title, items: (await api<{ items: Item[] }>(url)).items }); }
    catch (e) { setError(message(e)); }
  }

  async function remove(item: Item) {
    if (!window.confirm(`“${item.baslik}” parçasını kalıcı olarak silmek istiyor musun?`)) return;
    try {
      await api("/api/bilgiler", { method: "DELETE", body: { id: item.id } });
      setList((old) => old && { ...old, items: old.items.filter((i) => i.id !== item.id) });
      await refresh();
    } catch (e) { setError(message(e)); }
  }

  const categories = [...new Set((folders ?? []).map((f) => f.category))].sort((a, b) => a.localeCompare(b, "tr"));

  return (
    <div className="space-y-4">
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Bilgi havuzu <span className="text-sm font-normal text-slate-400">({total} parça)</span></h2>
          <button className={secondary} onClick={() => { setList(null); void refresh(); }}>Yenile</button>
        </div>
        <form className="mt-3 flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); void show(`“${query}” araması`, `/api/bilgiler?ara=${encodeURIComponent(query)}`); }}>
          <input className={input} value={query} onChange={(e) => setQuery(e.target.value)} minLength={2} required placeholder="Havuzda ara…" />
          <button className={secondary}>Ara</button>
        </form>
        <button className="mt-3 text-sm text-blue-300 underline" onClick={() => void show("Son eklenen 20 kayıt", "/api/bilgiler?son=1")}>Son eklenenleri göster</button>
      </section>

      {error && <p role="alert" className={errorBox}>{error}</p>}

      {list && (
        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="font-semibold">{list.title} ({list.items.length})</h3>
            <button className={secondary} onClick={() => setList(null)}>Kapat</button>
          </div>
          {list.items.length ? <Items items={list.items} admin={admin} onDelete={remove} /> : <p className="text-sm text-slate-500">Kayıt bulunamadı.</p>}
        </section>
      )}

      {folders === null ? <p className="text-sm text-slate-400">Klasörler yükleniyor…</p> : folders.length === 0 ? <p className="text-sm text-slate-400">Henüz kayıt yok.</p> : categories.map((category) => {
        const inside = folders.filter((f) => f.category === category);
        return (
          <details key={category} className={card}>
            <summary className="cursor-pointer font-semibold">📁 {category} <span className="text-sm font-normal text-slate-400">· {inside.length} konu</span></summary>
            <div className="mt-3 space-y-2">
              {inside.map((folder) => (
                <details key={folder.id} className="rounded-xl border border-white/[.07] bg-slate-900/60" onToggle={(e) => { if (e.currentTarget.open) void loadFolder(folder.id); }}>
                  <summary className="cursor-pointer px-3 py-3 text-sm">{folder.topic} <span className="text-slate-500">· {folder.count} parça</span></summary>
                  <div className="border-t border-white/[.07] p-2">
                    {open[folder.id] ? <Items items={open[folder.id]} admin={admin} onDelete={remove} /> : <p className="p-2 text-sm text-slate-500">Yükleniyor…</p>}
                  </div>
                </details>
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}
