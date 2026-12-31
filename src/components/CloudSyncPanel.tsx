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

function authErrorMessage(error: unknown) {
  const raw = error instanceof Error ? error.message : "İşlem tamamlanamadı. Tekrar dene.";
  const value = raw.toLocaleLowerCase("en-US");
  if (value.includes("invalid login credentials")) return "E-posta adresi veya şifre hatalı. Bilgilerini kontrol et.";
  if (value.includes("already registered") || value.includes("user already exists")) return "Bu e-posta adresiyle bir hesap zaten var. Giriş sekmesini kullan.";
  if (value.includes("password should be at least") || value.includes("password is too short")) return "Şifren en az 8 karakter olmalı.";
  if (value.includes("email rate limit") || value.includes("too many requests")) return "Çok fazla deneme yapıldı. Biraz bekleyip yeniden dene.";
  return raw;
}

export default function CloudSyncPanel({ entries, setEntries, dailyGoal, setDailyGoal, ready }: Props) {
  const client = getSupabaseBrowserClient();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cloudReadyFor, setCloudReadyFor] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState("Kayıtların bu cihazda güvenle saklanıyor.");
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
        setStatus("Bulut hesabına erişilemedi. Cihaz kayıtların güvende; bağlantıyı tekrar deneyebilirsin.");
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
      setStatus(data ? "Bulut verileri yüklendi; eşitleme hazır." : "Hesabın hazır. İlk kayıtların buluta eşitlenecek.");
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
    setStatus(mode === "signup" ? "Hesabın oluşturuluyor…" : "Giriş yapılıyor…");
    setStatusKind("neutral");
    try {
      const result = mode === "signup"
        ? await client.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } })
        : await client.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;

      if (mode === "signup" && !result.data.session) {
        setStatus("Hesabın oluşturuldu. E-posta doğrulaması istenirse gelen kutunu kontrol et.");
        setStatusKind("success");
      } else {
        setUser(result.data.user ?? null);
        setStatus("Giriş başarılı. Kayıtların eşitleniyor.");
        setStatusKind("success");
      }
      setPassword("");
      setShowPassword(false);
    } catch (error) {
      setStatus(authErrorMessage(error));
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

  function changeMode(next: "signin" | "signup") {
    setMode(next);
    setPassword("");
    setShowPassword(false);
    setStatus(next === "signup" ? "Yeni hesabını birkaç adımda oluştur." : "Hesabına giriş yaparak kayıtlarını eşitle.");
    setStatusKind("neutral");
  }

  return (
    <section className="sync-panel" aria-label="Hesap ve bulut yedekleme">
      <div className="sync-copy">
        <div className="sync-intro">
          <span className="sync-logo-mark" aria-hidden="true">N</span>
          <div className="sync-intro-text">
            <span className="sync-kicker">NET TAKİBİ · HESAP</span>
            <h2>İlerlemen güvende.</h2>
            <p>Hesabınla giriş yap, paragraf çalışmalarını cihazların arasında eşitle. Hesap açmadan da bu cihazda kayıt tutabilirsin.</p>
          </div>
        </div>
        <div className={"sync-status " + statusKind} role="status" aria-live="polite">
          <span className="sync-status-dot" aria-hidden="true" />
          <span>{status}</span>
        </div>
      </div>

      {!client ? (
        <div className="sync-config-note">
          <b>Bulut bağlantısı henüz yapılandırılmadı.</b>
          <span>Kayıtların bu cihazda çalışmaya devam eder.</span>
        </div>
      ) : !authReady ? (
        <div className="sync-config-note">
          <span className="sync-spinner" aria-hidden="true" />
          <span>Hesap bağlantısı kontrol ediliyor…</span>
        </div>
      ) : user ? (
        <div className="sync-account">
          <div className="sync-account-card">
            <span className="sync-account-avatar" aria-hidden="true">{(user.email || "N").slice(0, 1).toLocaleUpperCase("tr-TR")}</span>
            <div className="sync-account-copy">
              <span className="sync-kicker">BAĞLI HESAP</span>
              <b>{user.email || "Net Takibi hesabı"}</b>
              <small>Bu cihazdaki kayıtların hesabınla eşitlenir.</small>
            </div>
            <span className="sync-online-dot" aria-label="Hesap bağlı" />
          </div>
          <button type="button" className="sync-button secondary" onClick={signOut} disabled={busy}>
            {busy ? "Çıkış yapılıyor…" : "Çıkış yap"}
          </button>
        </div>
      ) : (
        <form className="sync-form" onSubmit={submitAuth}>
          <div className="sync-tabs" role="tablist" aria-label="Hesap işlemi">
            <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "active" : ""} onClick={() => changeMode("signin")} disabled={busy}>Giriş yap</button>
            <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "active" : ""} onClick={() => changeMode("signup")} disabled={busy}>Hesap oluştur</button>
          </div>

          <div className="sync-field">
            <label htmlFor="sync-email">E-posta adresi</label>
            <input
              id="sync-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="ornek@mail.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="sync-field">
            <label htmlFor="sync-password">Şifre</label>
            <div className="sync-password-wrap">
              <input
                id="sync-password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                minLength={mode === "signup" ? 8 : undefined}
                placeholder={mode === "signup" ? "En az 8 karakter" : "Şifreni gir"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <button type="button" className="sync-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"} aria-pressed={showPassword}>
                {showPassword ? "Gizle" : "Göster"}
              </button>
            </div>
            {mode === "signup" && <small className="sync-field-hint">Güvenliğin için en az 8 karakter kullan.</small>}
          </div>

          <div className="sync-actions">
            <button type="submit" className="sync-button" disabled={busy || !email.trim() || !password}>
              {busy ? "İşleniyor…" : mode === "signup" ? "Ücretsiz hesap oluştur" : "Giriş yap"}
              {!busy && <span aria-hidden="true">→</span>}
            </button>
            <p className="sync-privacy-note">🔒 Şifren Supabase üzerinden güvenli şekilde doğrulanır. Kayıtların yalnızca kendi hesabınla ilişkilendirilir.</p>
          </div>
        </form>
      )}
    </section>
  );
}
