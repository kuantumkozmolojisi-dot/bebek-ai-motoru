"use client";

import { useEffect, useState } from "react";
import type { Dispatch, FormEvent, SetStateAction } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "../lib/supabase";
import { isValidDateKey, normalizeFocus, type FocusArea } from "../lib/tracker";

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
  focus: FocusArea;
  updatedAt?: string;
};

type Props = {
  entries: Entry[];
  setEntries: Dispatch<SetStateAction<Entry[]>>;
  dailyGoal: number;
  setDailyGoal: Dispatch<SetStateAction<number>>;
  ready: boolean;
};

type AuthMode = "signin" | "signup" | "forgot" | "reset";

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
    const validDate = isValidDateKey(date);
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
      focus: normalizeFocus(item.focus),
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

function getAuthErrorCode(error: unknown) {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

function authErrorMessage(error: unknown) {
  const raw = error instanceof Error ? error.message : "İşlem tamamlanamadı. Tekrar dene.";
  const value = raw.toLocaleLowerCase("en-US");
  const code = getAuthErrorCode(error);

  if (code === "email_not_confirmed" || value.includes("email not confirmed")) {
    return "E-posta adresin henüz doğrulanmamış. Gelen kutundaki bağlantıyı aç veya doğrulama e-postasını yeniden gönder.";
  }
  if (code === "over_email_send_rate_limit" || value.includes("after 9 seconds") || value.includes("email rate limit")) {
    return "Güvenlik nedeniyle e-posta gönderimi kısa süreli sınırlandı. 10 saniye bekleyip yeniden dene.";
  }
  if (code === "invalid_credentials" || value.includes("invalid login credentials")) {
    return "E-posta adresi veya şifre hatalı. Bilgilerini kontrol et.";
  }
  if (value.includes("already registered") || value.includes("user already exists")) {
    return "Bu bilgilerle hesap oluşturulamadı. Giriş yapmayı veya e-posta doğrulamasını kontrol etmeyi dene.";
  }
  if (value.includes("password should be at least") || value.includes("password is too short")) {
    return "Şifren en az 8 karakter olmalı.";
  }
  if (value.includes("invalid email")) return "Geçerli bir e-posta adresi gir.";
  if (value.includes("fetch") || value.includes("network") || value.includes("failed to fetch")) {
    return "Sunucuya bağlanılamadı. İnternet bağlantını kontrol edip tekrar dene.";
  }
  return raw;
}

function authRedirectUrl() {
  if (typeof window === "undefined") return undefined;

  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "");
  if (configuredSiteUrl) return configuredSiteUrl;

  const isLocalDevelopment =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";

  // Confirmation and recovery links must open a reachable site on the user's device,
  // not localhost on the developer's computer.
  return isLocalDevelopment
    ? "https://net-takibi-git-main-kuantumkozmolojisi-1130.vercel.app"
    : window.location.origin;
}

export default function CloudSyncPanel({ entries, setEntries, dailyGoal, setDailyGoal, ready }: Props) {
  const client = getSupabaseBrowserClient();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordAgain, setPasswordAgain] = useState("");
  const [mode, setMode] = useState<AuthMode>("signin");
  const [showPassword, setShowPassword] = useState(false);
  const [confirmationPending, setConfirmationPending] = useState(false);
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

    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      setAuthReady(true);

      if (event === "PASSWORD_RECOVERY") {
        setMode("reset");
        setPassword("");
        setPasswordAgain("");
        setCloudReadyFor(null);
        setStatus("Yeni şifreni belirleyebilirsin.");
        setStatusKind("success");
      } else if (event === "SIGNED_IN") {
        setMode("signin");
        setConfirmationPending(false);
        setCloudReadyFor(null);
        setStatus("Giriş başarılı. Kayıtların eşitleniyor.");
        setStatusKind("success");
      } else if (event === "SIGNED_OUT") {
        setCloudReadyFor(null);
        setConfirmationPending(false);
        setStatus("Çıkış yapıldı. Kayıtların bu cihazda kalır.");
        setStatusKind("neutral");
      }
      // TOKEN_REFRESHED events deliberately do not reset cloudReadyFor:
      // refreshing a session should not cause the whole cloud dataset to reload.
    });

    client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setStatus("Oturum bilgisi alınamadı. Tekrar giriş yapabilirsin.");
        setStatusKind("error");
      }
      setUser(data.session?.user ?? null);
      setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [client]);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!client || !ready || !userId || mode === "reset") return;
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
  }, [client, ready, userId, setEntries, setDailyGoal, mode]);

  useEffect(() => {
    if (!client || !userId || cloudReadyFor !== userId || !ready || mode === "reset") return;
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
  }, [client, userId, cloudReadyFor, ready, entries, dailyGoal, retry, mode]);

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

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setStatus("E-posta adresini gir.");
      setStatusKind("error");
      return;
    }
    if (mode === "signup" || mode === "reset") {
      if (password.length < 8) {
        setStatus("Şifren en az 8 karakter olmalı.");
        setStatusKind("error");
        return;
      }
      if (password !== passwordAgain) {
        setStatus("Şifre alanları birbiriyle eşleşmiyor.");
        setStatusKind("error");
        return;
      }
    }

    setBusy(true);
    setStatus(
      mode === "signup" ? "Hesabın oluşturuluyor…" :
      mode === "forgot" ? "Şifre yenileme bağlantısı gönderiliyor…" :
      mode === "reset" ? "Yeni şifren kaydediliyor…" : "Giriş yapılıyor…"
    );
    setStatusKind("neutral");

    try {
      if (mode === "signup") {
        const { data, error } = await client.auth.signUp({
          email: normalizedEmail,
          password,
          options: { emailRedirectTo: authRedirectUrl() }
        });
        if (error) throw error;

        setPassword("");
        setPasswordAgain("");
        setShowPassword(false);
        if (!data.session) {
          setConfirmationPending(true);
          setMode("signin");
          setStatus("Hesabın oluşturuldu. Giriş yapmadan önce e-posta adresini doğrulaman gerekiyor. Gelen kutunu kontrol et veya doğrulama e-postasını yeniden gönder.");
          setStatusKind("success");
        } else {
          setUser(data.user ?? null);
          setConfirmationPending(false);
          setStatus("Hesabın hazır. Kayıtların eşitleniyor.");
          setStatusKind("success");
        }
      } else if (mode === "signin") {
        const { data, error } = await client.auth.signInWithPassword({
          email: normalizedEmail,
          password
        });
        if (error) throw error;
        setUser(data.user ?? null);
        setPassword("");
        setPasswordAgain("");
        setConfirmationPending(false);
        setStatus("Giriş başarılı. Kayıtların eşitleniyor.");
        setStatusKind("success");
      } else if (mode === "forgot") {
        const { error } = await client.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: authRedirectUrl()
        });
        if (error) throw error;
        setStatus("Bu e-posta adresiyle bir hesap varsa şifre yenileme bağlantısı gönderildi. Gelen kutunu ve gereksiz posta klasörünü kontrol et.");
        setStatusKind("success");
      } else {
        const { data, error } = await client.auth.updateUser({ password });
        if (error) throw error;
        setUser(data.user ?? user);
        setPassword("");
        setPasswordAgain("");
        setShowPassword(false);
        setMode("signin");
        setStatus("Şifren başarıyla güncellendi. Hesabın açık; kayıtların eşitlenmeye devam edecek.");
        setStatusKind("success");
      }
    } catch (error) {
      const code = getAuthErrorCode(error);
      if (code === "email_not_confirmed") setConfirmationPending(true);
      setStatus(authErrorMessage(error));
      setStatusKind("error");
    } finally {
      setBusy(false);
    }
  }

  async function resendConfirmation() {
    if (!client) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setStatus("Önce e-posta adresini gir.");
      setStatusKind("error");
      return;
    }
    setBusy(true);
    setStatus("Doğrulama e-postası gönderiliyor…");
    setStatusKind("neutral");
    try {
      const { error } = await client.auth.resend({
        type: "signup",
        email: normalizedEmail,
        options: { emailRedirectTo: authRedirectUrl() }
      });
      if (error) throw error;
      setConfirmationPending(true);
      setStatus("Doğrulama bağlantısı istendi. Gelen kutunu ve gereksiz posta klasörünü kontrol et.");
      setStatusKind("success");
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
      setStatus(authErrorMessage(error));
      setStatusKind("error");
    } else {
      setUser(null);
      setCloudReadyFor(null);
      setStatus("Çıkış yapıldı. Kayıtların bu cihazda kalır.");
      setStatusKind("neutral");
    }
  }

  function changeMode(next: AuthMode) {
    setMode(next);
    setPassword("");
    setPasswordAgain("");
    setShowPassword(false);
    if (next !== "signin") setConfirmationPending(false);
    setStatus(
      next === "signup" ? "Yeni hesabını birkaç adımda oluştur." :
      next === "forgot" ? "E-posta adresine güvenli bir şifre yenileme bağlantısı gönderelim." :
      next === "reset" ? "Yeni şifreni belirle." :
      "Hesabına giriş yaparak kayıtlarını eşitle."
    );
    setStatusKind("neutral");
  }

  return (
    <section className="sync-panel" aria-label="Hesap ve bulut yedekleme">
      <div className="sync-copy">
        <div className="sync-intro">
          <span className="sync-logo-mark" aria-hidden="true">N</span>
          <div className="sync-intro-text">
            <span className="sync-kicker">NET TAKİBİ · HESAP</span>
            <h2>{mode === "reset" ? "Yeni şifreni belirle." : "İlerlemen güvende."}</h2>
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
      ) : mode === "reset" ? (
        <form className="sync-form" onSubmit={submitAuth}>
          <div className="sync-form-heading">
            <b>Şifre yenileme</b>
            <span>Yeni şifren en az 8 karakterden oluşmalı.</span>
          </div>
          <div className="sync-field">
            <label htmlFor="sync-new-password">Yeni şifre</label>
            <div className="sync-password-wrap">
              <input id="sync-new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="En az 8 karakter" required />
              <button type="button" className="sync-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}>{showPassword ? "Gizle" : "Göster"}</button>
            </div>
          </div>
          <div className="sync-field">
            <label htmlFor="sync-new-password-again">Yeni şifre (tekrar)</label>
            <input id="sync-new-password-again" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} value={passwordAgain} onChange={(event) => setPasswordAgain(event.target.value)} placeholder="Yeni şifreni tekrar gir" required />
          </div>
          <div className="sync-actions">
            <button type="submit" className="sync-button" disabled={busy || !password || !passwordAgain}>{busy ? "Kaydediliyor…" : "Yeni şifreyi kaydet"}<span aria-hidden="true">→</span></button>
          </div>
        </form>
      ) : user ? (
        <div className="sync-account">
          <div className="sync-account-card">
            <span className="sync-account-avatar" aria-hidden="true">{(user.email || "N").slice(0, 1).toLocaleUpperCase("tr-TR")}</span>
            <div className="sync-account-copy">
              <span className="sync-kicker">BAĞLI HESAP</span>
              <b>{user.email || "Net Takibi hesabı"}</b>
              <small>{cloudReadyFor === user.id ? "Bulut eşitlemesi etkin." : "Oturum açık; bulut bağlantısı kontrol ediliyor."}</small>
            </div>
            <span className="sync-online-dot" aria-label="Hesap bağlı" />
          </div>
          <button type="button" className="sync-button secondary" onClick={signOut} disabled={busy}>{busy ? "Çıkış yapılıyor…" : "Çıkış yap"}</button>
        </div>
      ) : (
        <form className="sync-form" onSubmit={submitAuth}>
          {mode === "signin" || mode === "signup" ? (
            <div className="sync-tabs" role="tablist" aria-label="Hesap işlemi">
              <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "active" : ""} onClick={() => changeMode("signin")} disabled={busy}>Giriş yap</button>
              <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "active" : ""} onClick={() => changeMode("signup")} disabled={busy}>Hesap oluştur</button>
            </div>
          ) : (
            <div className="sync-form-heading">
              <b>Şifremi unuttum</b>
              <span>E-posta adresini yaz; yenileme bağlantısını gönderelim.</span>
            </div>
          )}

          <div className="sync-field">
            <label htmlFor="sync-email">E-posta adresi</label>
            <input id="sync-email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} placeholder="ornek@mail.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </div>

          {mode !== "forgot" && (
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
                <button type="button" className="sync-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"} aria-pressed={showPassword}>{showPassword ? "Gizle" : "Göster"}</button>
              </div>
            </div>
          )}

          {mode === "signup" && (
            <div className="sync-field">
              <label htmlFor="sync-password-again">Şifre (tekrar)</label>
              <input id="sync-password-again" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} placeholder="Şifreni tekrar gir" value={passwordAgain} onChange={(event) => setPasswordAgain(event.target.value)} required />
            </div>
          )}

          {mode === "signin" && (
            <div className="sync-form-links">
              <button type="button" onClick={() => changeMode("forgot")} disabled={busy}>Şifremi unuttum</button>
            </div>
          )}

          {mode === "signin" && confirmationPending && (
            <div className="sync-confirmation-box">
              <span>E-posta doğrulaması bekleniyor.</span>
              <button type="button" onClick={resendConfirmation} disabled={busy || !email.trim()}>{busy ? "Gönderiliyor…" : "Doğrulama e-postasını tekrar gönder"}</button>
            </div>
          )}

          <div className="sync-actions">
            <button type="submit" className="sync-button" disabled={busy || !email.trim() || (mode !== "forgot" && !password) || (mode === "signup" && !passwordAgain)}>
              {busy ? "İşleniyor…" : mode === "signup" ? "Ücretsiz hesap oluştur" : mode === "forgot" ? "Yenileme bağlantısı gönder" : "Giriş yap"}
              {!busy && <span aria-hidden="true">→</span>}
            </button>
            {mode === "forgot" && <button type="button" className="sync-mode-back" onClick={() => changeMode("signin")} disabled={busy}>← Giriş ekranına dön</button>}
            <p className="sync-privacy-note">🔒 Şifren Supabase üzerinden güvenli şekilde doğrulanır. Kayıtların yalnızca kendi hesabınla ilişkilendirilir.</p>
          </div>
        </form>
      )}
    </section>
  );
}
