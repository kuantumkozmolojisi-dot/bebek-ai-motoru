"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, message } from "@/components/api";
import { ChatPanel } from "@/components/chat-panel";
import { KnowledgePanel } from "@/components/knowledge-panel";
import { ResearchPanel } from "@/components/research-panel";
import { ModelTestPanel } from "@/components/model-test-panel";
import { card, errorBox, input, primary, secondary } from "@/components/ui";

const TABS = [["arastir", "Araştır"], ["havuz", "Bilgi Havuzu"], ["sohbet", "Sohbet"], ["model", "GPT Modeli"]] as const;
type Tab = (typeof TABS)[number][0];

export default function Home() {
  const [tab, setTab] = useState<Tab>("arastir");
  const [admin, setAdmin] = useState(false);
  const [authDisabled, setAuthDisabled] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const saved = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api<{ admin: boolean; authDisabled?: boolean }>("/api/oturum")
      .then((s) => { setAdmin(s.admin); setAuthDisabled(s.authDisabled === true); })
      .catch(() => setAdmin(false));
  }, []);

  async function login(event: FormEvent) {
    event.preventDefault(); setError("");
    try {
      await api("/api/oturum", { method: "POST", body: { password } });
      setAdmin(true); setShowLogin(false); setPassword("");
    } catch (e) { setError(message(e)); }
  }
  async function logout() {
    try { await api("/api/oturum", { method: "DELETE" }); setAdmin(false); }
    catch (e) { setError(message(e)); }
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Bebek <span className="bg-gradient-to-r from-blue-300 to-violet-300 bg-clip-text text-transparent">AI</span></h1>
        {!authDisabled && <button className={secondary} onClick={() => (admin ? void logout() : setShowLogin((v) => !v))}>{admin ? "Çıkış yap" : "Yönetici girişi"}</button>}
      </header>

      {showLogin && !admin && !authDisabled && (
        <form onSubmit={login} className={card}>
          <label htmlFor="password" className="text-sm text-slate-300">Yönetici şifresi (araştırma başlatmak ve silmek için)</label>
          <div className="mt-2 flex gap-2">
            <input id="password" type="password" autoComplete="current-password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} required />
            <button className={primary}>Giriş</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className={errorBox}>{error}</p>}

      <nav className="grid grid-cols-4 gap-1 rounded-xl border border-white/10 bg-slate-950/50 p-1">
        {TABS.map(([id, label]) => (
          <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)} className={`min-h-11 rounded-lg px-1 text-xs font-semibold sm:text-sm ${tab === id ? "bg-violet-500 text-white" : "text-slate-300"}`}>{label}</button>
        ))}
      </nav>

      <div hidden={tab !== "arastir"}><ResearchPanel admin={admin} onSaved={saved} /></div>
      <div hidden={tab !== "havuz"}><KnowledgePanel admin={admin} version={version} /></div>
      <div hidden={tab !== "sohbet"}><ChatPanel /></div>
      <div hidden={tab !== "model"}><ModelTestPanel /></div>
      <footer className="py-4 text-xs text-slate-600">Bebek AI Motoru · Kaynak: Türkçe Vikipedi (CC BY-SA). Deneysel model çıktıları doğruluk garantisi taşımaz.</footer>
    </main>
  );
}
