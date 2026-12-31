"use client";

import { useEffect, useState } from "react";
import type { Dispatch, FormEvent, SetStateAction } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "../lib/supabase";

type Entry = {
  id: string;
  date: string;
  questions: number;
  correct: number;
  wrong: number;
  blank: number;
  durationSeconds: number;
  note: string;
  source?: string;
  updatedAt?: string;
};

type Props = {
  entries: Entry[];
  setEntries: Dispatch<SetStateAction<Entry[]>>;
  dailyGoal: number;
  setDailyGoal: Dispatch<SetStateAction<number>>;
  ready: boolean;
};

function cleanCloudEntries(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value): Entry[] => {
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    const questions = Number(item.questions);
    const correct = Number(item.correct);
    const wrong = Number(item.wrong);
    const durationSeconds = Number(item.durationSeconds);
    const date = typeof item.date === "string" ? item.date : "";
    const validDate = date.length === 10 && date[4] === "-" && date[7] === "-";
    if (
      typeof item.id !== "string" || !validDate ||
      !Number.isInteger(questions) || questions < 1 ||
      !Number.isInteger(correct) || correct < 0 ||
      !Number.isInteger(wrong) || wrong < 0 ||
      correct + wrong > questions ||
      !Number.isFinite(durationSeconds) || durationSeconds <= 0
    ) return [];
    return [{
      id: item.id,
      date,
      questions,
      correct,
      wrong,
      blank: questions - correct - wrong,
      durationSeconds: Math.round(durationSeconds),
      note: typeof item.note === "string" ? item.note.slice(0, 500) : "",
      source: typeof item.source === "string" ? item.source.slice(0, 80) : "",
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : ""
    }];
  });
}

function mergeEntries(local: Entry[], remote: Entry[]) {
  const byId = new Map(local.map((entry) => [entry.id, entry]));
  for (const incoming of remote) {
    const current = byId.get(incoming.id);
    const currentTime = current?.updatedAt ? Date.parse(current.updatedAt) || 0 : 0;
    const incomingTime = incoming.updatedAt ? Date.parse(incoming.updatedAt) || 0 : 0;
    if (!current || incomingTime >= currentTime) byId.set(incoming.id, incoming);
  }
  return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

export default function CloudSyncPanel({ entries, setEntries, dailyGoal, setDailyGoal, ready }: Props) {
  const client = getSupabaseBrowserClient();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [busy, setBusy] = useState(false);
  const [cloudReadyFor, setCloudReadyFor] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState("Cihazında saklanıyor.");
  const [statusKind, setStatusKind] = useState<"neutral" | "success" | "error">("neutral");

  useEffect(() => {
    if (!client) {
      setAuthReady(true);
      return;
    }
    let active = true;
    client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setStatus("Oturum bilgisi alınamadı. Tekrar giriş yapabilirsin.");
        setStatusKind("error");
      }
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    });
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setCloudReadyFor(null);
      if (!session) {
        setStatus("Çıkış yapıldı. Kayıtların bu cihazda kalır.");
        setStatusKind("neutral");
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!client || !ready || !userId) return;
    let active = true;
    setCloudReadyFor(null);
    setStatus("Bulut kayıtların kontrol ediliyor…");
    setStatusKind("neutral");

    async function loadCloud() {
      const { data, error } = await client!
        .from("paragraph_tracker_data")
        .select("entries,daily_goal")
        .eq("user_id", userId)
        .maybeSingle();

      if (!active) return;
      if (error) {
        setStatus("Supabase tablosuna erişilemedi. Kurulum SQL dosyasını kontrol et; cihaz kayıtların güvende.");
        setStatusKind("error");
        return;
      }

      if (data) {
        const remoteEntries = cleanCloudEntries(data.entries);
        setEntries((current) => mergeEntries(current, remoteEntries));
        const goal = Number(data.daily_goal);
        if (Number.isInteger(goal) && goal >= 1 && goal <= 500) setDailyGoal(goal);
      }

      setCloudReadyFor(userId);
      setStatus(data ? "Bulut verileri yüklendi; eşitleme hazır." : "Bulut hesabın hazır; ilk kayıtların eşitlenecek.");
      setStatusKind("success");
    }

    void loadCloud();
    return () => { active = false; };
  }, [client, ready, userId, setEntries, setDailyGoal]);

  useEffect(() => {
    if (!client || !userId || cloudReadyFor !== userId || !ready) return;
    const timer = window.setTimeout(async () => {
      setStatus("Buluta kaydediliyor…");
      setStatusKind("neutral");
      const { error } = await client!
        .from("paragraph_tracker_data")
        .upsert({
          user_id: userId,
          entries,
          daily_goal: dailyGoal,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });

      if (error) {
        setStatus("Bulut eşitlemesi yapılamadı. İnternet gelince tekrar denenecek; cihaz kayıtların korunuyor.");
        setStatusKind("error");
      } else {
        setStatus("Bulutla eşitlendi.");
        setStatusKind("success");
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [client, userId, cloudReadyFor, ready, entries, dailyGoal, retry]);

  useEffect(() => {
    const retrySync = () => setRetry((value) => value + 1);
    window.addEventListener("online", retrySync);
    window.addEventListener("focus", retrySync);
    return () => {
      window.removeEventListener("online", retrySync);
      window.removeEventListener("focus", retrySync);
    };
  }, []);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setBusy(true);
    setStatus(mode === "signup" ? "Hesap oluşturuluyor…" : "Giriş yapılıyor…");
    setStatusKind("neutral");
    try {
      const result = mode === "signup"
        ? await client.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } })
        : await client.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (mode === "signup" && !result.data.session) {
        setStatus("Hesap oluşturuldu. E-posta doğrulaması açıksa gelen kutunu kontrol et.");
        setStatusKind("success");
      } else {
        setUser(result.data.user ?? null);
        setStatus("Giriş başarılı. Kayıtların eşitleniyor.");
        setStatusKind("success");
      }
      setPassword("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Giriş işlemi tamamlanamadı.");
      setStatusKind("error");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!client) return;
    setBusy(true);
    const { error } = await client.auth.signOut();
    setBusy(false);
    if (error) {
      setStatus("Çıkış yapılamadı. Tekrar dene.");
      setStatusKind("error");
    } else {
      setUser(null);
      setCloudReadyFor(null);
    }
  }

  return (
    <section className="sync-panel" aria-label="Bulut eşitleme">
      <div className="sync-copy">
        <div className="sync-title-row">
          <span className="sync-symbol">↥</span>
          <div><b>Bulut yedekleme</b><small>{client ? "Supabase hesabınla cihazlar arasında eşitle." : "Şu anda kayıtların yalnızca bu cihazda saklanıyor."}</small></div>
        </div>
        <div className={"sync-status " + statusKind} role="status">{status}</div>
      </div>
      {!client ? (
        <div className="sync-config-note">Bağlantı için Vercel ortam değişkenleri gerekir: NEXT_PUBLIC_SUPABASE_URL ve NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.</div>
      ) : !authReady ? (
        <div className="sync-config-note">Supabase bağlantısı hazırlanıyor…</div>
      ) : user ? (
        <div className="sync-account">
          <div className="sync-user"><span className="sync-online-dot" /> <span>{user.email || "Hesap bağlı"}</span></div>
          <button type="button" className="sync-button secondary" onClick={signOut} disabled={busy}>Çıkış yap</button>
        </div>
      ) : (
        <form className="sync-form" onSubmit={submitAuth}>
          <input type="email" autoComplete="email" placeholder="E-posta adresin" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} placeholder="Şifre (en az 8 karakter)" value={password} onChange={(event) => setPassword(event.target.value)} required />
          <div className="sync-actions">
            <button type="submit" className="sync-button" disabled={busy}>{busy ? "İşleniyor…" : mode === "signup" ? "Hesap oluştur" : "Giriş yap"}</button>
            <button type="button" className="sync-mode-button" onClick={() => setMode(mode === "signin" ? "signup" : "signin")} disabled={busy}>{mode === "signin" ? "Hesap aç" : "Girişe dön"}</button>
          </div>
        </form>
      )}
    </section>
  );
}
