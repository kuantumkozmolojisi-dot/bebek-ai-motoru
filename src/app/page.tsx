"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import CloudSyncPanel from "../components/CloudSyncPanel";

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

type Period = "7" | "30" | "all";
const STORAGE_KEY = "paragraf-takip-records-v1";
const GOAL_KEY = "paragraf-takip-daily-goal-v1";

function todayLocal() {
  const d = new Date();
  return dayKey(d);
}
function dayKey(d: Date) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function parseDay(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}
function shiftDay(value: string, amount: number) {
  const d = parseDay(value);
  d.setDate(d.getDate() + amount);
  return dayKey(d);
}
function netOf(entry: Pick<Entry, "correct" | "wrong">) {
  return entry.correct - entry.wrong / 4;
}
function accuracyOf(entry: Pick<Entry, "questions" | "correct">) {
  return entry.questions ? (entry.correct / entry.questions) * 100 : 0;
}
function formatNet(value: number) {
  return value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatDuration(seconds: number) {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return mins + " dk " + String(secs).padStart(2, "0") + " sn";
}
function formatClock(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return String(Math.floor(safe / 60)).padStart(2, "0") + ":" + String(safe % 60).padStart(2, "0");
}
function shortDate(value: string) {
  return parseDay(value).toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}
function normalizeEntries(raw: unknown): Entry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value): Entry[] => {
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    const questions = Number(item.questions);
    const correct = Number(item.correct);
    const wrong = Number(item.wrong);
    const durationSeconds = Number(item.durationSeconds);
    const date = typeof item.date === "string" ? item.date : "";
    if (
      typeof item.id !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isInteger(questions) || questions < 1 ||
      !Number.isInteger(correct) || correct < 0 ||
      !Number.isInteger(wrong) || wrong < 0 || correct + wrong > questions ||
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
function downloadFile(fileName: string, content: BlobPart, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Home() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [ready, setReady] = useState(false);
  const [date, setDate] = useState(todayLocal());
  const [questions, setQuestions] = useState("30");
  const [correct, setCorrect] = useState("25");
  const [wrong, setWrong] = useState("5");
  const [minutes, setMinutes] = useState("35");
  const [seconds, setSeconds] = useState("0");
  const [note, setNote] = useState("");
  const [source, setSource] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [timerOn, setTimerOn] = useState(false);
  const [timerStart, setTimerStart] = useState(0);
  const [timerElapsed, setTimerElapsed] = useState(0);
  const [dailyGoal, setDailyGoal] = useState(30);
  const [period, setPeriod] = useState<Period>("7");
  const [search, setSearch] = useState("");
  const [showAllHistory, setShowAllHistory] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setEntries(normalizeEntries(JSON.parse(raw)));
      const savedGoal = Number(window.localStorage.getItem(GOAL_KEY));
      if (Number.isInteger(savedGoal) && savedGoal >= 1 && savedGoal <= 500) setDailyGoal(savedGoal);
    } catch {
      setMessage("Kayıtlar okunamadı. Tarayıcı depolamasını kontrol et.");
    }
    setReady(true);
    setDate(todayLocal());
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      setMessage("Tarayıcı depolama alanı dolu olabilir. JSON yedeği indirmeni öneririm.");
    }
  }, [entries, ready]);

  useEffect(() => {
    if (ready) window.localStorage.setItem(GOAL_KEY, String(dailyGoal));
  }, [dailyGoal, ready]);

  useEffect(() => {
    if (!timerOn) return;
    const interval = window.setInterval(() => setTimerElapsed(Math.floor((Date.now() - timerStart) / 1000)), 250);
    return () => window.clearInterval(interval);
  }, [timerOn, timerStart]);

  const sortedEntries = useMemo(
    () => [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    [entries]
  );
  const totalNet = useMemo(() => entries.reduce((sum, item) => sum + netOf(item), 0), [entries]);
  const totalQuestions = useMemo(() => entries.reduce((sum, item) => sum + item.questions, 0), [entries]);
  const totalCorrect = useMemo(() => entries.reduce((sum, item) => sum + item.correct, 0), [entries]);
  const totalWrong = useMemo(() => entries.reduce((sum, item) => sum + item.wrong, 0), [entries]);
  const totalSeconds = useMemo(() => entries.reduce((sum, item) => sum + item.durationSeconds, 0), [entries]);
  const accuracy = totalQuestions ? (totalCorrect / totalQuestions) * 100 : 0;
  const avgThirty = totalQuestions ? (totalSeconds / totalQuestions) * 30 : 0;
  const today = todayLocal();
  const todayEntries = entries.filter((item) => item.date === today);
  const todayQuestions = todayEntries.reduce((sum, item) => sum + item.questions, 0);
  const todayNet = todayEntries.reduce((sum, item) => sum + netOf(item), 0);
  const todaySeconds = todayEntries.reduce((sum, item) => sum + item.durationSeconds, 0);

  const previewQuestions = Math.max(0, Number(questions) || 0);
  const previewCorrect = Math.max(0, Number(correct) || 0);
  const previewWrong = Math.max(0, Number(wrong) || 0);
  const previewBlank = previewQuestions - previewCorrect - previewWrong;
  const previewNet = previewCorrect - previewWrong / 4;
  const inputError = previewQuestions <= 0 || previewCorrect + previewWrong > previewQuestions || previewCorrect < 0 || previewWrong < 0;

  const lastSevenDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const key = shiftDay(today, index - 6);
    const dayEntries = entries.filter((item) => item.date === key);
    return {
      key,
      label: parseDay(key).toLocaleDateString("tr-TR", { weekday: "short" }).replace(".", ""),
      net: dayEntries.reduce((sum, item) => sum + netOf(item), 0),
      count: dayEntries.length,
      questions: dayEntries.reduce((sum, item) => sum + item.questions, 0)
    };
  }), [entries, today]);
  const weekQuestions = lastSevenDays.reduce((sum, item) => sum + item.questions, 0);
  const weekNet = lastSevenDays.reduce((sum, item) => sum + item.net, 0);
  const maxChartNet = Math.max(1, ...lastSevenDays.map((item) => item.net));
  const todayProgress = Math.min(100, (todayQuestions / dailyGoal) * 100);
  const weekProgress = Math.min(100, (weekQuestions / (dailyGoal * 7)) * 100);

  const streak = useMemo(() => {
    const activeDates = new Set(entries.map((item) => item.date));
    let cursor = activeDates.has(today) ? today : shiftDay(today, -1);
    if (!activeDates.has(cursor)) return 0;
    let count = 0;
    while (activeDates.has(cursor)) {
      count += 1;
      cursor = shiftDay(cursor, -1);
    }
    return count;
  }, [entries, today]);

  const heatmapDays = useMemo(() => Array.from({ length: 28 }, (_, index) => {
    const key = shiftDay(today, index - 27);
    const count = entries.filter((item) => item.date === key).reduce((sum, item) => sum + item.questions, 0);
    const level = count === 0 ? 0 : count < dailyGoal * 0.5 ? 1 : count < dailyGoal ? 2 : 3;
    return { key, count, level };
  }), [entries, today, dailyGoal]);

  const periodEntries = useMemo(() => {
    if (period === "all") return entries;
    const cutoff = shiftDay(today, period === "7" ? -6 : -29);
    return entries.filter((item) => item.date >= cutoff && item.date <= today);
  }, [entries, period, today]);
  const periodQuestions = periodEntries.reduce((sum, item) => sum + item.questions, 0);
  const periodCorrect = periodEntries.reduce((sum, item) => sum + item.correct, 0);
  const periodWrong = periodEntries.reduce((sum, item) => sum + item.wrong, 0);
  const periodSeconds = periodEntries.reduce((sum, item) => sum + item.durationSeconds, 0);
  const periodNet = periodEntries.reduce((sum, item) => sum + netOf(item), 0);
  const periodAccuracy = periodQuestions ? periodCorrect / periodQuestions * 100 : 0;
  const periodTimePerQuestion = periodQuestions ? periodSeconds / periodQuestions : 0;
  const bestAccuracy = entries.length ? [...entries].sort((a, b) => accuracyOf(b) - accuracyOf(a))[0] : null;
  const fastestEntry = entries.length ? [...entries].sort((a, b) => a.durationSeconds / a.questions - b.durationSeconds / b.questions)[0] : null;
  const averageNetPerSet = periodEntries.length ? periodNet / periodEntries.length : 0;
  const activeDaysLast30 = new Set(entries.filter((item) => item.date >= shiftDay(today, -29) && item.date <= today).map((item) => item.date)).size;

  const filteredHistory = sortedEntries.filter((item) => {
    const term = search.trim().toLocaleLowerCase("tr-TR");
    return !term || item.note.toLocaleLowerCase("tr-TR").includes(term) ||
      (item.source || "").toLocaleLowerCase("tr-TR").includes(term) || item.date.includes(term);
  });
  const visibleHistory = showAllHistory ? filteredHistory : filteredHistory.slice(0, 30);

  function resetForm() {
    setDate(todayLocal());
    setQuestions("30");
    setCorrect("0");
    setWrong("0");
    setMinutes("0");
    setSeconds("0");
    setNote("");
    setSource("");
    setEditingId(null);
  }

  function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = Number(questions);
    const c = Number(correct);
    const w = Number(wrong);
    const duration = Math.max(0, Number(minutes) || 0) * 60 + Math.max(0, Number(seconds) || 0);
    if (!date || !Number.isInteger(q) || q <= 0 || !Number.isInteger(c) || !Number.isInteger(w) || c < 0 || w < 0 || c + w > q) {
      setMessage("Soru, doğru ve yanlış sayılarını kontrol et. Doğru + yanlış, toplam soruyu geçemez.");
      return;
    }
    if (duration <= 0) {
      setMessage("Çözüm süresini dakika ve saniye olarak gir veya kronometreyi kullan.");
      return;
    }
    const item: Entry = {
      id: editingId || (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())),
      date,
      questions: q,
      correct: c,
      wrong: w,
      blank: q - c - w,
      durationSeconds: duration,
      note: note.trim(),
      source: source.trim(),
      updatedAt: new Date().toISOString()
    };
    if (editingId) {
      setEntries((current) => current.map((old) => old.id === editingId ? item : old));
      setMessage("Kayıt güncellendi.");
    } else {
      setEntries((current) => [item, ...current]);
      setMessage("Paragraf çalışman kaydedildi.");
    }
    resetForm();
  }

  function editEntry(item: Entry) {
    setEditingId(item.id);
    setDate(item.date);
    setQuestions(String(item.questions));
    setCorrect(String(item.correct));
    setWrong(String(item.wrong));
    setMinutes(String(Math.floor(item.durationSeconds / 60)));
    setSeconds(String(item.durationSeconds % 60));
    setNote(item.note);
    setSource(item.source || "");
    setMessage("Kayıt düzenleme modunda.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function deleteEntry(id: string) {
    if (!window.confirm("Bu paragraf kaydını silmek istiyor musun?")) return;
    setEntries((current) => current.filter((item) => item.id !== id));
    if (editingId === id) resetForm();
    setMessage("Kayıt silindi.");
  }

  function toggleTimer() {
    if (timerOn) {
      const elapsed = Math.max(1, Math.floor((Date.now() - timerStart) / 1000));
      setTimerOn(false);
      setTimerElapsed(elapsed);
      setMinutes(String(Math.floor(elapsed / 60)));
      setSeconds(String(elapsed % 60));
      return;
    }
    setTimerStart(Date.now());
    setTimerElapsed(0);
    setTimerOn(true);
    setMessage("Kronometre başladı. Bitirdiğinde durdur.");
  }

  function exportCsv() {
    if (!entries.length) {
      setMessage("Dışa aktarılacak kayıt bulunmuyor.");
      return;
    }
    const rows = [
      ["Tarih", "Kaynak", "Soru", "Dogru", "Yanlis", "Bos", "Net", "Sure (saniye)", "Soru basi sure", "Not"],
      ...sortedEntries.map((item) => [
        item.date, item.source || "", String(item.questions), String(item.correct), String(item.wrong),
        String(item.blank), String(netOf(item).toFixed(2)), String(item.durationSeconds),
        String((item.durationSeconds / item.questions).toFixed(2)), item.note.replace(/"/g, '""')
      ])
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map((cell) => '"' + cell.replace(/"/g, '""') + '"').join(";")).join("\n");
    downloadFile("paragraf-kayitlarim.csv", csv, "text/csv;charset=utf-8");
    setMessage("CSV dosyan hazırlandı.");
  }

  function exportJson() {
    const payload = {
      app: "Paragraf Takip",
      version: 2,
      exportedAt: new Date().toISOString(),
      dailyGoal,
      entries
    };
    downloadFile("paragraf-takip-yedek.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    setMessage("Tam yedek dosyan indirildi.");
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const payload = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : { entries: parsed };
      const incoming = normalizeEntries(payload.entries);
      if (!incoming.length) {
        setMessage("Bu dosyada içe aktarılabilecek geçerli kayıt bulunamadı.");
        return;
      }
      const existingIds = new Set(entries.map((item) => item.id));
      const uniqueIncoming = incoming.filter((item) => !existingIds.has(item.id));
      setEntries((current) => [...current, ...uniqueIncoming]);
      if (typeof payload.dailyGoal === "number" && Number.isInteger(payload.dailyGoal) && payload.dailyGoal >= 1 && payload.dailyGoal <= 500) {
        setDailyGoal(payload.dailyGoal);
      }
      setMessage(uniqueIncoming.length + " yeni kayıt içe aktarıldı. Aynı kimlikteki kayıtlar atlandı.");
    } catch {
      setMessage("Yedek dosyası okunamadı. Geçerli bir Paragraf Takip JSON dosyası seç.");
    } finally {
      event.target.value = "";
    }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Paragraf Takip ana sayfa">
          <span className="brand-mark">p.</span>
          <span>paragraf<span className="brand-light">takip</span></span>
        </a>
        <div className="top-note"><span className="status-dot" /> Kişisel çalışma alanın</div>
      </header>

      <CloudSyncPanel entries={entries} setEntries={setEntries} dailyGoal={dailyGoal} setDailyGoal={setDailyGoal} ready={ready} />

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">TYT TÜRKÇE · PARAGRAF</div>
          <h1>Her gün biraz daha<br /><em>hızlı ve doğru.</em></h1>
          <p>Çözdüğün paragraf setlerini kaydet. Süreni, netini ve gelişimini tek ekranda gör.</p>
          <div className="hero-chips">
            <span>✓ Otomatik net hesabı</span>
            <span>◷ Soru başı süre</span>
            <span>↗ Gelişim ve hedef takibi</span>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="visual-orbit orbit-one" />
          <div className="visual-orbit orbit-two" />
          <div className="visual-card">
            <div className="visual-card-top"><span>BUGÜNÜN HEDEFİ</span><span className="mini-dot">●</span></div>
            <div className="visual-number">{todayQuestions}<span> / {dailyGoal} soru</span></div>
            <div className="visual-progress"><i style={{ width: todayProgress + "%" }} /></div>
            <div className="visual-foot"><span>İstikrar, hızdan önce gelir.</span><b>↗</b></div>
          </div>
          <div className="floating-score"><span>NET</span><b>{formatNet(todayNet)}</b><small>bugün</small></div>
        </div>
      </section>

      <section className="stats-grid" aria-label="Genel istatistikler">
        <article className="stat-card stat-main">
          <div className="stat-top"><span>TOPLAM NET</span><span className="stat-icon">↗</span></div>
          <strong>{formatNet(totalNet)}</strong>
          <small>{entries.length} çalışma kaydı</small>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>ÇÖZÜLEN SORU</span><span className="stat-icon">▤</span></div>
          <strong>{totalQuestions}</strong>
          <small>{totalCorrect} doğru · {totalWrong} yanlış</small>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>DOĞRULUK</span><span className="stat-icon">◎</span></div>
          <strong>%{accuracy.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}</strong>
          <small>Toplam sorulara göre</small>
        </article>
        <article className="stat-card">
          <div className="stat-top"><span>30 SORU ORT.</span><span className="stat-icon">◷</span></div>
          <strong>{totalQuestions ? formatDuration(avgThirty) : "—"}</strong>
          <small>30 soruya uyarlanmış süre</small>
        </article>
      </section>

      <section className="panel goal-panel">
        <div className="goal-heading">
          <div><div className="eyebrow">İSTİKRAR TAKİBİ</div><h2>Günlük çalışma hedefin</h2></div>
          <div className="goal-streak"><span>🔥</span><b>{streak} gün</b><small>çalışma serisi</small></div>
        </div>
        <div className="goal-controls">
          <div className="goal-progress-block">
            <div className="goal-numbers"><strong>{todayQuestions} <span>/ {dailyGoal}</span></strong><small>{Math.max(0, dailyGoal - todayQuestions)} soru kaldı</small></div>
            <div className="goal-track"><i style={{ width: todayProgress + "%" }} /></div>
            <div className="goal-caption">{todayProgress >= 100 ? "Günlük hedef tamamlandı. Harika iş!" : "Bugünkü hedefine doğru ilerliyorsun."}</div>
          </div>
          <label className="goal-setting">Günlük hedef
            <span><input type="number" min="1" max="500" step="1" value={dailyGoal} onChange={(e) => setDailyGoal(Math.min(500, Math.max(1, Number(e.target.value) || 1)))} /><small>soru</small></span>
          </label>
        </div>
        <div className="week-goal">
          <div><span>7 günlük hedef</span><b>{weekQuestions} / {dailyGoal * 7} soru</b></div>
          <div className="goal-track slim"><i style={{ width: weekProgress + "%" }} /></div>
        </div>
        <div className="heatmap-heading"><span>SON 28 GÜN</span><small>{activeDaysLast30} aktif gün · toplamda</small></div>
        <div className="heatmap" aria-label="Son 28 gün çalışma yoğunluğu">
          {heatmapDays.map((item) => <span key={item.key} className={"heat-cell heat-" + item.level} title={shortDate(item.key) + ": " + item.count + " soru"} />)}
        </div>
        <div className="heatmap-legend"><span>Daha az</span><i className="heat-cell heat-0" /><i className="heat-cell heat-1" /><i className="heat-cell heat-2" /><i className="heat-cell heat-3" /><span>Daha çok</span></div>
      </section>

      <div className="content-grid">
        <section className="panel entry-panel" id="kayit">
          <div className="section-heading">
            <div><div className="eyebrow">YENİ ÇALIŞMA</div><h2>{editingId ? "Kaydı düzenle" : "Paragrafını kaydet"}</h2></div>
            <span className="heading-icon">＋</span>
          </div>
          <form onSubmit={saveEntry}>
            <div className="field">
              <label htmlFor="date">Çalışma tarihi</label>
              <input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="source">Kaynak / set adı <span className="optional">(isteğe bağlı)</span></label>
              <input id="source" type="text" maxLength={80} placeholder="Örn. 345 Paragraf · Test 4" value={source} onChange={(e) => setSource(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="questions">Toplam soru sayısı</label>
              <div className="input-suffix"><input id="questions" type="number" min="1" step="1" value={questions} onChange={(e) => setQuestions(e.target.value)} required /><span>soru</span></div>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="correct">Doğru</label>
                <div className="input-suffix"><input id="correct" type="number" min="0" step="1" value={correct} onChange={(e) => setCorrect(e.target.value)} required /><span className="positive">✓</span></div>
              </div>
              <div className="field">
                <label htmlFor="wrong">Yanlış</label>
                <div className="input-suffix"><input id="wrong" type="number" min="0" step="1" value={wrong} onChange={(e) => setWrong(e.target.value)} required /><span className="negative">−</span></div>
              </div>
            </div>
            <div className="blank-info"><span>Boş soru</span><b>{Math.max(0, previewBlank)}</b><small>Otomatik hesaplanır</small></div>
            <div className="field">
              <div className="label-row"><label>Çözüm süresi</label><button type="button" className="timer-button" onClick={toggleTimer}>{timerOn ? "Ⅱ Durdur ve aktar" : "▶ Kronometre"}</button></div>
              <div className="time-inputs">
                <div className="input-suffix"><input aria-label="Dakika" type="number" min="0" max="999" value={minutes} onChange={(e) => setMinutes(e.target.value)} disabled={timerOn} /><span>dk</span></div>
                <b>:</b>
                <div className="input-suffix"><input aria-label="Saniye" type="number" min="0" max="59" value={seconds} onChange={(e) => setSeconds(e.target.value)} disabled={timerOn} /><span>sn</span></div>
                {timerOn && <div className="live-time">{formatClock(timerElapsed)}</div>}
              </div>
              {timerOn && <p className="timer-hint">Kronometre çalışıyor. Bitirdiğinde durdurup süreyi forma aktar.</p>}
            </div>
            <div className="net-preview">
              <div><span>BU ÇALIŞMANIN NETİ</span><small>Doğru − (Yanlış ÷ 4)</small></div>
              <strong>{formatNet(previewNet)}</strong>
            </div>
            {inputError && <p className="form-error">Soru sayıları birbiriyle uyumlu olmalı.</p>}
            <div className="field">
              <label htmlFor="note">Kısa not <span className="optional">(isteğe bağlı)</span></label>
              <input id="note" type="text" maxLength={120} placeholder="Örn. Ana düşünce sorularında zorlandım..." value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <button className="save-button" type="submit" disabled={inputError || timerOn}>
              {editingId ? "Değişiklikleri kaydet" : "＋ Çalışmayı kaydet"}
            </button>
            {editingId && <button className="cancel-button" type="button" onClick={resetForm}>Düzenlemeyi iptal et</button>}
          </form>
          <p className="formula-note">Net hesabı: doğru − (yanlış ÷ 4). Soru başı süre, toplam sürenin soru sayısına bölünmesiyle hesaplanır.</p>
        </section>

        <div className="right-column">
          <section className="panel chart-panel">
            <div className="section-heading compact">
              <div><div className="eyebrow">SON 7 GÜN</div><h2>Net grafiğin</h2></div>
              <span className="chart-badge">GÜNLÜK</span>
            </div>
            <div className="chart-area">
              {lastSevenDays.map((item) => (
                <div className="chart-column" key={item.key}>
                  <div className="bar-wrap">
                    {item.count > 0 && <span className="bar-value">{formatNet(item.net)}</span>}
                    <div className={"bar " + (item.count ? "bar-active" : "")} style={{ height: item.count ? Math.max(5, (Math.max(0, item.net) / maxChartNet) * 100) + "%" : "5px" }} />
                  </div>
                  <span className="bar-label">{item.label}</span>
                </div>
              ))}
            </div>
            <div className="chart-legend"><span><i /> Günlük net toplamı</span><span>{entries.length} kayıt</span></div>
          </section>

          <section className="panel quick-panel">
            <div className="eyebrow">BUGÜNÜN ÖZETİ</div>
            <div className="today-line"><span>Bugünkü çalışma</span><b>{todayEntries.length} set</b></div>
            <div className="today-line"><span>Bugünkü net</span><b className="today-net">{formatNet(todayNet)}</b></div>
            <div className="today-line"><span>Geçen süre</span><b>{formatDuration(todaySeconds)}</b></div>
            <div className="today-line"><span>Soru başı süre</span><b>{todayQuestions ? formatDuration(todaySeconds / todayQuestions) : "—"}</b></div>
            <div className="encourage">{todayProgress >= 100 ? "Bugünün hedefini tamamladın. Tebrikler!" : todayEntries.length ? "Güzel iş. İstikrarını koru." : "Bugün ilk setini kaydetmeye ne dersin?"}</div>
          </section>
        </div>
      </div>

      <section className="panel analytics-panel">
        <div className="section-heading history-heading">
          <div><div className="eyebrow">PERFORMANS ANALİZİ</div><h2>Çalışmalarını karşılaştır</h2></div>
          <div className="period-switch" role="group" aria-label="Analiz dönemi">
            <button type="button" className={period === "7" ? "selected" : ""} onClick={() => setPeriod("7")}>7 gün</button>
            <button type="button" className={period === "30" ? "selected" : ""} onClick={() => setPeriod("30")}>30 gün</button>
            <button type="button" className={period === "all" ? "selected" : ""} onClick={() => setPeriod("all")}>Tümü</button>
          </div>
        </div>
        <div className="analysis-grid">
          <div className="analysis-item"><span>Bu dönemin neti</span><b>{formatNet(periodNet)}</b><small>{periodEntries.length} çalışma seti</small></div>
          <div className="analysis-item"><span>Doğruluk oranı</span><b>%{periodAccuracy.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}</b><small>{periodCorrect} doğru · {periodWrong} yanlış</small></div>
          <div className="analysis-item"><span>Soru başına süre</span><b>{periodQuestions ? formatDuration(periodTimePerQuestion) : "—"}</b><small>Bir soruda ortalama</small></div>
          <div className="analysis-item"><span>Set başına net</span><b>{periodEntries.length ? formatNet(averageNetPerSet) : "—"}</b><small>Seçili dönemin ortalaması</small></div>
        </div>
        <div className="insight-grid">
          <div className="insight-card"><span>🏅 En yüksek doğruluk</span><b>{bestAccuracy ? "%" + accuracyOf(bestAccuracy).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) : "—"}</b><small>{bestAccuracy ? shortDate(bestAccuracy.date) + " · " + bestAccuracy.questions + " soru" : "Henüz kayıt yok"}</small></div>
          <div className="insight-card"><span>⚡ En hızlı soru çözümü</span><b>{fastestEntry ? formatDuration(fastestEntry.durationSeconds / fastestEntry.questions) : "—"}</b><small>{fastestEntry ? shortDate(fastestEntry.date) + " · " + fastestEntry.questions + " soru" : "Henüz kayıt yok"}</small></div>
          <div className="insight-card"><span>📅 Son 7 gün neti</span><b>{formatNet(weekNet)}</b><small>{weekQuestions} soru çözüldü</small></div>
        </div>
      </section>

      <section className="panel history-panel" id="gecmis">
        <div className="section-heading history-heading">
          <div><div className="eyebrow">ÇALIŞMA GEÇMİŞİ</div><h2>Son kayıtların</h2></div>
          <div className="history-actions">
            <button className="export-button" onClick={exportCsv} type="button">↓ CSV</button>
            <button className="export-button" onClick={exportJson} type="button">↓ JSON yedek</button>
            <button className="export-button" onClick={() => importRef.current?.click()} type="button">↑ Yedekten yükle</button>
            <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={importJson} />
          </div>
        </div>
        {message && <div className="notice" role="status"><span>{message}</span><button onClick={() => setMessage("")} aria-label="Bildirimi kapat">×</button></div>}
        <div className="history-filter">
          <input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setShowAllHistory(false); }} placeholder="Kaynak, not veya tarih ara..." aria-label="Kayıtlarda ara" />
          <span>{filteredHistory.length} kayıt</span>
        </div>
        {!ready ? <div className="empty-state">Kayıtlar yükleniyor…</div> : filteredHistory.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">▤</span>
            <b>{entries.length ? "Aramana uygun kayıt yok." : "Henüz kayıt yok."}</b>
            <p>{entries.length ? "Başka bir kaynak, not veya tarih ara." : "İlk paragraf setini eklediğinde gelişimin burada görünecek."}</p>
          </div>
        ) : (
          <div className="history-list">
            <div className="history-labels"><span>TARİH / SET</span><span>DOĞRU · YANLIŞ · BOŞ</span><span>SÜRE</span><span>NET</span><span /></div>
            {visibleHistory.map((item) => (
              <article className="history-row" key={item.id}>
                <div className="history-date"><b>{shortDate(item.date)}</b><small>{item.source || item.questions + " soru"}</small></div>
                <div className="answer-counts"><b>{item.correct}</b><span>·</span><b className="wrong-text">{item.wrong}</b><span>·</span><span>{item.blank}</span></div>
                <div className="history-duration"><span>{formatDuration(item.durationSeconds)}</span><small>{formatDuration(item.durationSeconds / item.questions)} / soru</small></div>
                <div className="history-net">{formatNet(netOf(item))}</div>
                <div className="row-actions">
                  <button type="button" onClick={() => editEntry(item)} aria-label="Kaydı düzenle">✎</button>
                  <button type="button" onClick={() => deleteEntry(item.id)} aria-label="Kaydı sil">×</button>
                </div>
                {item.note && <p className="history-note">{item.note}</p>}
              </article>
            ))}
            {filteredHistory.length > 30 && !showAllHistory && <button className="show-more" type="button" onClick={() => setShowAllHistory(true)}>Tüm {filteredHistory.length} kaydı göster</button>}
            {showAllHistory && filteredHistory.length > 30 && <button className="show-more" type="button" onClick={() => setShowAllHistory(false)}>Son 30 kayda dön</button>}
          </div>
        )}
      </section>

      <footer className="footer">
        <div className="brand footer-brand"><span className="brand-mark">p.</span><span>paragraf<span className="brand-light">takip</span></span></div>
        <p>Kayıtların bu cihazın tarayıcısında saklanır. Düzenli olarak JSON yedeği indir.</p>
        <span>Netini gör. Gelişimini takip et.</span>
      </footer>
    </main>
  );
}
