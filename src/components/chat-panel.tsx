"use client";

import { FormEvent, useState } from "react";
import { api, message } from "./api";
import { card, errorBox, input, primary } from "./ui";

type Chat = { answer: string; sources: Array<{ title: string; url: string | null }>; method?: string; matchedSentences?: number };

export function ChatPanel() {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [chat, setChat] = useState<Chat | null>(null);
  const [error, setError] = useState("");

  async function ask(event: FormEvent) {
    event.preventDefault(); setLoading(true); setChat(null); setError("");
    try { setChat(await api<Chat>("/api/sohbet", { method: "POST", body: { question } })); }
    catch (e) { setError(message(e)); }
    finally { setLoading(false); }
  }

  return (
    <section className={card}>
      <h2 className="text-lg font-bold">Bebek AI sohbet</h2>
      <p className="mt-1 text-sm text-slate-400">Havuzdaki cümleler arasından soruna en yakın olanları bulur. Dış yapay zekâ API’si kullanmaz.</p>
      <form onSubmit={ask} className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input className={input} value={question} onChange={(e) => setQuestion(e.target.value)} minLength={3} maxLength={500} required placeholder="Örn. Enzimler ne işe yarar?" />
        <button className={primary} disabled={loading}>{loading ? "Aranıyor…" : "Sor"}</button>
      </form>
      {error && <p role="alert" className={errorBox}>{error}</p>}
      {chat && (
        <div className="mt-4 rounded-xl border border-emerald-400/20 bg-slate-950/50 p-4">
          <p className="text-sm leading-7">{chat.answer}</p>
          {chat.sources.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-white/10 pt-3 text-sm">
              {chat.sources.map((s, i) => <li key={i}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="text-blue-300 underline">{s.title}</a> : s.title}</li>)}
            </ul>
          )}
          {chat.method && <p className="mt-3 text-xs text-slate-500">{chat.method} · {chat.matchedSentences ?? 0} eşleşen cümle</p>}
        </div>
      )}
    </section>
  );
}
