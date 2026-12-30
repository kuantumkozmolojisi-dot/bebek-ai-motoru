"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";

type Entry = {
  id: string;
  date: string;
  questions: number;
  correct: number;
  wrong: number;
  blank: number;
  durationSeconds: number;
  note: string;
};

const STORAGE_KEY = "paragraf-takip-records-v1";

function todayLocal() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function netOf(entry: Pick<Entry, "correct" | "wrong">) {
  return entry.correct - entry.wrong / 4;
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

function shortDate(value: string) {
  return new Date(value + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}

function dayKey(d: Date) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [timerOn, setTimerOn] = useState(false);
  const [timerStart, setTimerStart] = useState(0);
  const [timerElapsed, setTimerElapsed] = useState(0);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Entry[];
        if (Array.isArray(parsed)) setEntries(parsed);
      }
    } catch {
      setMessage("Kayıtlar okunamadı. Tarayıcı depolamasını kontrol et.");
    }
    setReady(true);
    setDate(todayLocal());
  }, []);

  useEffect(() => {
    if (ready) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  }, [entries, ready]);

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
  const todayEntries = entries.filter((item) => item.date === todayLocal());
  const todayNet = todayEntries.reduce((sum, item) => sum + netOf(item), 0);

  const previewQuestions = Math.max(0, Number(questions) || 0);
  const previewCorrect = Math.max(0, Number(correct) || 0);
  const previewWrong = Math.max(0, Number(wrong) || 0);
  const previewBlank = previewQuestions - previewCorrect - previewWrong;
  const previewNet = previewCorrect - previewWrong / 4;
  const inputError = previewQuestions <= 0 || previewCorrect + previewWrong > previewQuestions || previewCorrect < 0 || previewWrong < 0;

  const lastSevenDays = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 7 }, (_, index) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - index));
      const key = dayKey(d);
      const dayEntries = entries.filter((item) => item.date === key);
      return {
        key,
        label: d.toLocaleDateString("tr-TR", { weekday: "short" }).replace(".", ""),
        net: dayEntries.reduce((sum, item) => sum + netOf(item), 0),
        count: dayEntries.length
      };
    });
  }, [entries]);

  const maxChartNet = Math.max(1, ...lastSevenDays.map((item) => item.net));

  function resetForm() {
    setDate(todayLocal());
    setQuestions("30");
    setCorrect("0");
    setWrong("0");
    setMinutes("0");
    setSeconds("0");
    setNote("");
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
      note: note.trim()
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
      ["Tarih", "Soru", "Dogru", "Yanlis", "Bos", "Net", "Sure (saniye)", "Not"],
      ...sortedEntries.map((item) => [
        item.date,
        String(item.questions),
        String(item.correct),
        String(item.wrong),
        String(item.blank),
        String(netOf(item).toFixed(2)),
        String(item.durationSeconds),
        item.note.replace(/"/g, '""')
      ])
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map((cell) => '"' + cell + '"').join(";")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "paragraf-kayitlarim.csv";
    link.click();
    URL.revokeObjectURL(url);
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

      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">TYT TÜRKÇE · PARAGRAF</div>
          <h1>Her gün biraz daha<br /><em>hızlı ve doğru.</em></h1>
          <p>Çözdüğün paragraf setlerini kaydet. Süreni, netini ve gelişimini tek ekranda gör.</p>
          <div className="hero-chips">
            <span>✓ Otomatik net hesabı</span>
            <span>◷ Süre takibi</span>
            <span>↗ Gelişim grafiği</span>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="visual-orbit orbit-one" />
          <div className="visual-orbit orbit-two" />
          <div className="visual-card">
            <div className="visual-card-top"><span>BUGÜNÜN HEDEFİ</span><span className="mini-dot">●</span></div>
            <div className="visual-number">30<span> soru</span></div>
            <div className="visual-progress"><i /></div>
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
                {timerOn && <div className="live-time">{formatDuration(timerElapsed)}</div>}
              </div>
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
          <p className="formula-note">Net hesabı ÖSYM standardıyla yapılır: 4 yanlış, 1 doğruyu götürür.</p>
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
                    <div className={"bar " + (item.count ? "bar-active" : "")} style={{ height: item.count ? Math.max(8, (item.net / maxChartNet) * 100) + "%" : "5px" }} />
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
            <div className="today-line"><span>Geçen süre</span><b>{formatDuration(todayEntries.reduce((sum, item) => sum + item.durationSeconds, 0))}</b></div>
            <div className="encourage">{todayEntries.length ? "Güzel iş. İstikrarını koru." : "Bugün ilk setini kaydetmeye ne dersin?"}</div>
          </section>
        </div>
      </div>

      <section className="panel history-panel" id="gecmis">
        <div className="section-heading history-heading">
          <div><div className="eyebrow">ÇALIŞMA GEÇMİŞİ</div><h2>Son kayıtların</h2></div>
          <button className="export-button" onClick={exportCsv} type="button">↓ CSV dışa aktar</button>
        </div>
        {message && <div className="notice" role="status"><span>{message}</span><button onClick={() => setMessage("")} aria-label="Bildirimi kapat">×</button></div>}
        {!ready ? <div className="empty-state">Kayıtlar yükleniyor…</div> : sortedEntries.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">▤</span>
            <b>Henüz kayıt yok.</b>
            <p>İlk paragraf setini eklediğinde gelişimin burada görünecek.</p>
          </div>
        ) : (
          <div className="history-list">
            <div className="history-labels"><span>TARİH / SET</span><span>DOĞRU · YANLIŞ · BOŞ</span><span>SÜRE</span><span>NET</span><span /></div>
            {sortedEntries.slice(0, 30).map((item) => (
              <article className="history-row" key={item.id}>
                <div className="history-date"><b>{shortDate(item.date)}</b><small>{item.questions} soru</small></div>
                <div className="answer-counts"><b>{item.correct}</b><span>·</span><b className="wrong-text">{item.wrong}</b><span>·</span><span>{item.blank}</span></div>
                <div className="history-duration">{formatDuration(item.durationSeconds)}</div>
                <div className="history-net">{formatNet(netOf(item))}</div>
                <div className="row-actions">
                  <button type="button" onClick={() => editEntry(item)} aria-label="Kaydı düzenle">✎</button>
                  <button type="button" onClick={() => deleteEntry(item.id)} aria-label="Kaydı sil">×</button>
                </div>
                {item.note && <p className="history-note">{item.note}</p>}
              </article>
            ))}
            {sortedEntries.length > 30 && <p className="more-note">Son 30 kayıt gösteriliyor. CSV dışa aktar ile tüm kayıtlarını alabilirsin.</p>}
          </div>
        )}
      </section>

      <footer className="footer">
        <div className="brand footer-brand"><span className="brand-mark">p.</span><span>paragraf<span className="brand-light">takip</span></span></div>
        <p>Kayıtların bu cihazın tarayıcısında saklanır. Başka cihazlarla otomatik eşitlenmez.</p>
        <span>Netini gör. Gelişimini takip et.</span>
      </footer>
    </main>
  );
}
