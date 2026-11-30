"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type CrawlResult = { saved:number; linked:number; skipped:number; scannedPages:number; preparedChunks:number; keyword:string; category:string; folder:string; totalForTopic:number; source:string; attribution:string };
type KnowledgeItem = { id:string; baslik:string; icerik:string; ozet:string; kaynak_url:string|null; konu?:string|null; topic_id?:string|null; kategori?:string|null; topic_name?:string|null; created_at:string };
type ChatResult = { answer:string; sources:Array<{title:string;url:string|null}>; method?:string; matchedSentences?:number };
type ResearchJob = { id:string; konu:string; kategori:string; durum:"pending"|"running"|"completed"|"failed"; deneme_sayisi:number; taranan_sayfa:number; kaydedilen_parca:number; son_hata:string|null; created_at:string };
type ResearchTopic = { id:string; topic:string; status:"pending"|"done"|"failed"; category:string; source_url:string|null; error_message:string|null; created_at:string; saved_chunks:number };
type ResearchDashboard = { settings:{enabled:boolean;batch_size:number;last_run_at:string|null}; stats:{total:number;pending:number;running:number;completed:number;failed:number;knowledge_chunks:number}; jobs:Array<ResearchJob & {verified_chunks:number}>; topics:ResearchTopic[] };


type KnowledgeTopicGroup = { label: string; items: KnowledgeItem[] };
type KnowledgeGroup = { label: string; icon: string; topics: KnowledgeTopicGroup[] };
function categoryFor(value: string): string {
 const s=value.toLocaleLowerCase("tr-TR");
 if (/biyoloji|enzim|hücre|canlı|protein|karbonhidrat|lipit|vitamin|nükleik|atp|fotosentez|ekoloji|kalıtım/.test(s)) return "Biyoloji";
 if (/edebiyat|şiir|şair|yazar|roman|hikâye|hikaye|destan|edebî|edebi|nazım|akım/.test(s)) return "Edebiyat";
 if (/tyt|ayt|ilk çağ|ilkçağ|orta çağ|osmanlı|selçuklu|inkılap|atatürk|tarih|savaş|devlet|uygarlık|medeniyet|cumhuriyet|kurtuluş/.test(s)) return "Tarih";
 return "Genel Bilgiler";
}
function groupKnowledge(items: KnowledgeItem[]): KnowledgeGroup[] {
 const map=new Map<string,KnowledgeItem[]>();
 for(const item of items){
  const label=item.kategori??categoryFor(item.konu??item.baslik);
  map.set(label,[...(map.get(label)??[]),item]);
 }
 const order=["Biyoloji","Tarih","Edebiyat","Genel Bilgiler"];
 const icons:Record<string,string>={Tarih:"🏛️",Biyoloji:"🧬",Edebiyat:"📚","Genel Bilgiler":"🗂️"};
 return [...map.entries()].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0])).map(([label,groupItems])=>{
  const topics=new Map<string,KnowledgeItem[]>();
  for(const item of groupItems){
   const topic=(item.topic_name??item.konu??"Diğer kayıtlar").trim()||"Diğer kayıtlar";
   topics.set(topic,[...(topics.get(topic)??[]),item]);
  }
  return {label,icon:icons[label]??"🗂️",topics:[...topics.entries()].sort((a,b)=>a[0].localeCompare(b[0],"tr")).map(([label,items])=>({label,items}))};
 });
}

export default function Home() {
  const [keyword,setKeyword]=useState("");
  const [crawlCategory,setCrawlCategory]=useState("Biyoloji");
  const [knowledgeFilter,setKnowledgeFilter]=useState("");
  const [loading,setLoading]=useState(false);
  const [result,setResult]=useState<CrawlResult|null>(null);
  const [error,setError]=useState("");
  const [items,setItems]=useState<KnowledgeItem[]>([]);
  const [total,setTotal]=useState(0);
  const [listLoading,setListLoading]=useState(true);
  const [listError,setListError]=useState("");
  const [question,setQuestion]=useState("");
  const [chatLoading,setChatLoading]=useState(false);
  const [chat,setChat]=useState<ChatResult|null>(null);
  const [chatError,setChatError]=useState("");
  const [researchDashboard,setResearchDashboard]=useState<ResearchDashboard|null>(null);
  const [researchTopic,setResearchTopic]=useState("");
  const [researchCategory,setResearchCategory]=useState("Biyoloji");
  const [researchBusy,setResearchBusy]=useState(false);
  const [researchError,setResearchError]=useState("");
  const [researchNotice,setResearchNotice]=useState("");

  const refreshKnowledge=useCallback(async()=>{
    setListLoading(true); setListError("");
    try{
      const response=await fetch("/api/bilgiler",{cache:"no-store"});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error??"Bilgi havuzu yüklenemedi.");
      setItems(data.items??[]); setTotal(data.total??0);
    }catch(err){setListError(err instanceof Error?err.message:"Bir hata oluştu.");}
    finally{setListLoading(false);}
  },[]);
  useEffect(()=>{void refreshKnowledge();},[refreshKnowledge]);
  async function researchAction(action:string,extra:Record<string,unknown>={}){
    setResearchBusy(true);setResearchError("");setResearchNotice("");
    try{
      const response=await fetch("/api/otonom-arastirma",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...extra})});
      const data=await response.json();if(!response.ok) throw new Error(response.status===429?"Bu işlem için saatlik kullanım sınırına ulaşıldı. Kuyruk ve kayıtların korunuyor; limit yenilendiğinde tekrar deneyebilirsin.":(data.error??"Araştırma işlemi başarısız."));
      if(data.dashboard) setResearchDashboard(data.dashboard as ResearchDashboard);
      if(action==="seed") setResearchNotice(`${data.added??0} yeni konu araştırma kuyruğuna eklendi.`);
      else if(action==="enqueue") {setResearchTopic("");setResearchNotice(`${data.added??0} konu kuyruğa eklendi.`);}
      else if(action==="run") { const processed=(data.results??[])[0] as {topic?:string;status:string;saved?:number;linked?:number;totalForTopic?:number;error?:string}|undefined; if(processed?.status==="completed") setResearchNotice(`Şu konu araştırıldı: ${processed.topic}. ${processed.saved??0} yeni kayıt eklendi · ${processed.linked??0} mevcut kayıt klasöre bağlandı · Bu konuda toplam ${processed.totalForTopic??0} kayıt var.`); else if(processed?.status==="failed") setResearchError(`${processed.topic??"Sıradaki konu"} araştırılamadı: ${processed.error??"Bilinmeyen hata"}`); else setResearchNotice("Kuyrukta işlenecek bekleyen konu bulunamadı."); await refreshKnowledge(); }
      else if(action==="settings") setResearchNotice(extra.enabled?"Otomatik araştırma açıldı.":"Otomatik araştırma durduruldu.");
    }catch(err){setResearchError(err instanceof Error?err.message:"İşlem tamamlanamadı.");}
    finally{setResearchBusy(false);}
  }
  const refreshResearch=useCallback(async()=>{
    setResearchBusy(true);setResearchError("");
    try{
      const response=await fetch("/api/otonom-arastirma",{cache:"no-store"});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error??"Araştırma durumu alınamadı.");
      setResearchDashboard(data as ResearchDashboard); await refreshKnowledge();
    }catch(err){setResearchError(err instanceof Error?err.message:"Panel yenilenemedi.");}
    finally{setResearchBusy(false);}
  },[refreshKnowledge]);
  useEffect(()=>{void refreshResearch();},[refreshResearch]);

  const filteredItems=items.filter(item=>`${item.baslik} ${item.icerik} ${item.konu??""} ${item.topic_name??""}`.toLocaleLowerCase("tr-TR").includes(knowledgeFilter.toLocaleLowerCase("tr-TR")));
  const groupedItems=groupKnowledge(filteredItems);


  async function handleCrawl(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setLoading(true);setResult(null);setError("");
    try{
      const response=await fetch("/api/veri-avcisi",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({keyword,kategori:crawlCategory})});
      const data=await response.json();if(!response.ok) throw new Error(data.error??"İşlem başarısız oldu.");
      setResult(data as CrawlResult);await refreshKnowledge();
    }catch(err){setError(err instanceof Error?err.message:"Bir hata oluştu.");}
    finally{setLoading(false);}
  }

  async function handleChat(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setChatLoading(true);setChat(null);setChatError("");
    try{
      const response=await fetch("/api/sohbet",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question})});
      const data=await response.json();if(!response.ok) throw new Error(data.error??"Cevap oluşturulamadı.");
      setChat(data as ChatResult);
    }catch(err){setChatError(err instanceof Error?err.message:"Bir hata oluştu.");}
    finally{setChatLoading(false);}
  }

  async function handleDelete(id:string,title:string){
    if(!window.confirm(`“${title}” kaydını kalıcı olarak silmek istiyor musun?`)) return;
    try{
      const response=await fetch("/api/bilgiler",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})});
      const data=await response.json();if(!response.ok) throw new Error(data.error??"Kayıt silinemedi.");
      await refreshKnowledge();
    }catch(err){window.alert(err instanceof Error?err.message:"Silme işlemi başarısız.");}
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 px-5 py-10 sm:px-8 sm:py-14">
      <header className="mb-2">
        <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-blue-400/20 bg-blue-400/10 px-3 py-1.5 text-xs text-blue-200"><span className="h-2 w-2 rounded-full bg-blue-400"/>Kişisel yapay zekâ araştırma projesi</div>
        <p className="mb-3 text-sm font-semibold uppercase tracking-[.24em] text-violet-300">Kendi bilgi havuzumuzu kuruyoruz</p>
        <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">Bebek <span className="bg-gradient-to-r from-blue-300 to-violet-300 bg-clip-text text-transparent">AI</span></h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-slate-300">Harici üretken yapay zekâ API’si kullanmadan, açık kaynaklardan bilgi toplayan ve kendi algoritmalarıyla arayan deneysel motor. Toplanan her parçanın kaynağı bilgi havuzunda saklanır.</p>
      </header>

      <section className="rounded-3xl border border-violet-400/20 bg-violet-400/[.06] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[.2em] text-violet-300">Modül 01</p><h2 className="mt-2 text-2xl font-bold">Veri Avcısı</h2></div><span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs text-emerald-200">Türkçe Vikipedi API</span></div>
        <p className="mt-3 text-sm leading-6 text-slate-300">Bir konu ara; ilgili sayfalar temizlenip metin parçalarına bölünerek bilgi havuzuna eklensin.</p>
        <form onSubmit={handleCrawl} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input value={keyword} onChange={e=>setKeyword(e.target.value)} minLength={2} maxLength={120} required placeholder="Örn. enzimler, fotosentez, Osmanlı tarihi..." className="min-h-12 min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-4 text-base text-white outline-none placeholder:text-slate-500 focus:border-violet-400"/>
          <select aria-label="Bilginin ekleneceği klasör" value={crawlCategory} onChange={e=>setCrawlCategory(e.target.value)} className="min-h-12 rounded-xl border border-white/10 bg-slate-950/70 px-3 text-sm text-white"><option>Biyoloji</option><option>Tarih</option><option>Edebiyat</option></select>
          <button disabled={loading} className="min-h-12 rounded-xl bg-violet-500 px-6 font-semibold text-white hover:bg-violet-400 disabled:opacity-60">{loading?"Bilgiler toplanıyor...":"Bilgi topla"}</button>
        </form>
        {loading&&<p className="mt-3 text-sm text-slate-400">Wikipedia aranıyor, metinler temizleniyor ve kaydediliyor…</p>}
        {error&&<p role="alert" className="mt-3 rounded-xl bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
        {result&&<div role="status" className="mt-3 rounded-xl bg-emerald-400/10 p-3 text-sm text-emerald-100"><p className="font-semibold">“{result.keyword}” konusu kaydedildi.</p><p className="mt-1">Klasör: {result.folder} · {result.scannedPages} ilgili sayfa · {result.preparedChunks} parça hazırlandı.</p><p className="mt-1">{result.saved} yeni kayıt eklendi · {result.linked} eski kayıt klasöre bağlandı · Toplam bu konuda {result.totalForTopic} kayıt.</p><p className="mt-2 text-xs text-emerald-200/70">{result.attribution}</p></div>}
      </section>

      <section className="rounded-3xl border border-cyan-400/20 bg-cyan-400/[.045] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-xs font-semibold uppercase tracking-[.2em] text-cyan-300">Modül 03 · Otonom sistem</p><h2 className="mt-2 text-2xl font-bold">Kendi Kendine Araştırma</h2></div>
          <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1 text-xs text-cyan-100">Kontrollü araştırma kuyruğu</span>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">Bebek AI konu listesini sırayla işler, Türkçe Wikipedia kaynağından metin toplar, mevcut tekrar korumasından geçirir ve ana bilgi havuzuna kaydeder. Her kayıt kaynak bağlantısıyla saklanır; otomatik toplanan içerik ayrıca editoryal inceleme gerektirir.</p>
        <p className="mt-2 text-xs leading-5 text-amber-200/80">Girişsiz ve herkese açık kontrol paneli. Kötüye kullanımı azaltmak için araştırma, ekleme ve silme işlemlerine IP bazlı saatlik sınırlar uygulanır.</p>
        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[["Toplam görev",researchDashboard?.stats.total??0],["Bekliyor",researchDashboard?.stats.pending??0],["Tamamlandı",researchDashboard?.stats.completed??0],["Bilgi parçası",researchDashboard?.stats.knowledge_chunks??total]].map(([label,value])=><div key={String(label)} className="rounded-xl border border-white/[.08] bg-slate-950/55 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-2xl font-bold tabular-nums text-slate-100">{value}</p></div>)}
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-950/45 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold text-slate-100">Otomatik çalışma</p><p className="mt-1 text-xs text-slate-500">Açık olduğunda zamanlanmış görev kuyruğu işlemeye devam eder.</p></div><span className={researchDashboard?.settings.enabled?"rounded-full bg-emerald-400/10 px-3 py-1 text-xs text-emerald-200":"rounded-full bg-slate-700/60 px-3 py-1 text-xs text-slate-300"}>{researchDashboard?.settings.enabled?"Etkin":"Durduruldu"}</span></div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" disabled={researchBusy} onClick={()=>void researchAction("settings",{enabled:!researchDashboard?.settings.enabled,batchSize:researchDashboard?.settings.batch_size??1})} className="min-h-11 rounded-xl bg-cyan-600 px-4 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50">{researchDashboard?.settings.enabled?"Otomatik araştırmayı durdur":"Otomatik araştırmayı başlat"}</button>
              <button type="button" disabled={researchBusy} onClick={()=>void researchAction("run")} className="min-h-11 rounded-xl border border-cyan-300/25 px-4 text-sm font-semibold text-cyan-100 hover:bg-cyan-300/10 disabled:opacity-50">Şimdi Çalıştır</button>
              <button type="button" disabled={researchBusy} onClick={()=>void refreshResearch()} className="min-h-11 rounded-xl border border-white/10 px-4 text-sm text-slate-300 hover:bg-white/5 disabled:opacity-50">Durumu yenile</button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500"><span>Her otomatik turda:</span><select aria-label="Tur başına konu sayısı" value={researchDashboard?.settings.batch_size??1} onChange={e=>void researchAction("settings",{enabled:Boolean(researchDashboard?.settings.enabled),batchSize:Number(e.target.value)})} className="min-h-9 rounded-lg border border-white/10 bg-slate-900 px-2 text-slate-200"><option value={1}>1 konu</option><option value={2}>2 konu</option><option value={3}>3 konu</option><option value={5}>5 konu</option></select><span>· Günlük otomasyon, yayın ortamında CRON_SECRET tanımlandığında çalışır.</span></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-slate-950/45 p-4"><h3 className="font-semibold text-slate-100">Müfredat konularını ekle</h3><p className="mt-1 text-xs leading-5 text-slate-500">TYT Biyoloji, Tarih ve Edebiyat için başlangıç konu listesi. Kuyruktaki aynı konu yeniden eklenmez.</p><button type="button" disabled={researchBusy} onClick={()=>void researchAction("seed")} className="mt-4 min-h-11 w-full rounded-xl border border-cyan-300/25 px-4 text-sm font-semibold text-cyan-100 hover:bg-cyan-300/10 disabled:opacity-50">Başlangıç müfredatını kuyruğa ekle</button></div>
            <form onSubmit={e=>{e.preventDefault();void researchAction("enqueue",{konu:researchTopic,kategori:researchCategory});}} className="rounded-2xl border border-white/10 bg-slate-950/45 p-4"><h3 className="font-semibold text-slate-100">Yeni araştırma konusu</h3><label htmlFor="research-topic" className="mt-2 block text-xs text-slate-400">Konu adı</label><input id="research-topic" value={researchTopic} onChange={e=>setResearchTopic(e.target.value)} minLength={2} maxLength={120} required placeholder="Örn. Hücre bölünmeleri" className="mt-1 min-h-11 w-full rounded-xl border border-white/10 bg-slate-900 px-3 text-sm text-white outline-none focus:border-cyan-400"/><label htmlFor="research-category" className="mt-3 block text-xs text-slate-400">Kategori</label><select id="research-category" value={researchCategory} onChange={e=>setResearchCategory(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-white/10 bg-slate-900 px-3 text-sm text-white"><option>Biyoloji</option><option>Tarih</option><option>Edebiyat</option></select><button disabled={researchBusy} className="mt-3 min-h-11 w-full rounded-xl bg-slate-700 px-4 text-sm font-semibold text-white hover:bg-slate-600 disabled:opacity-50">Kuyruğa ekle</button></form>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-950/45 p-4"><div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-slate-100">Araştırma kuyruğu</h3><span className="text-xs text-slate-500">Son görevler</span></div>{!researchDashboard?.jobs?.length?<p className="py-6 text-center text-sm text-slate-500">Kuyruk boş. Müfredat listesini ekleyerek başlayabilirsin.</p>:<div className="mt-3 divide-y divide-white/[.06]">{researchDashboard.jobs.slice(0,8).map(job=><div key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div className="min-w-0"><p className="truncate text-sm text-slate-200">{job.konu}</p><p className="mt-1 text-xs text-slate-500">{job.kategori} · {job.deneme_sayisi} deneme · {job.verified_chunks??job.kaydedilen_parca} doğrulanmış bilgi</p>{job.son_hata&&<p className="mt-1 text-xs text-rose-300">{job.son_hata}</p>}</div><span className={job.durum==="completed"?"rounded-full bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-200":job.durum==="running"?"rounded-full bg-cyan-400/10 px-2.5 py-1 text-xs text-cyan-200":job.durum==="failed"?"rounded-full bg-rose-400/10 px-2.5 py-1 text-xs text-rose-200":"rounded-full bg-slate-700/70 px-2.5 py-1 text-xs text-slate-300"}>{job.durum==="completed"?"Tamamlandı":job.durum==="running"?"Araştırılıyor":job.durum==="failed"?"Hata":"Bekliyor"}</span></div>)}</div>}</div>
          <details className="rounded-2xl border border-white/10 bg-slate-950/35 p-4"><summary className="cursor-pointer list-none font-semibold text-slate-100">Son tamamlanan araştırmalar <span className="float-right text-slate-400">＋</span></summary><div className="mt-3"><div className="rounded-xl bg-slate-950/35 p-3"><h3 className="font-semibold text-slate-100">Son tamamlanan araştırmalar</h3>{researchDashboard?.jobs?.filter(job=>job.durum==="completed").slice(0,6).length?<div className="mt-3 divide-y divide-white/[.06]">{researchDashboard.jobs.filter(job=>job.durum==="completed").slice(0,6).map(job=><div key={job.id} className="flex items-center justify-between gap-3 py-2.5"><span className="min-w-0 truncate text-sm text-slate-300">{job.konu}</span><span className="shrink-0 text-xs text-emerald-200">{job.verified_chunks??job.kaydedilen_parca} bilgi</span></div>)}</div>:<p className="py-4 text-sm text-slate-500">Henüz doğrulanmış tamamlanan görev yok.</p>}</div>
          </div></details>
          
        </div>
        {researchError&&<p role="alert" className="mt-3 rounded-xl bg-red-400/10 p-3 text-sm text-red-200">{researchError}</p>}
        {researchNotice&&<p role="status" className="mt-3 rounded-xl bg-emerald-400/10 p-3 text-sm text-emerald-100">{researchNotice}</p>}
      </section>

      <section className="rounded-3xl border border-white/10 bg-white/[.035] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-[.2em] text-blue-300">Bilgi havuzu</p><h2 className="mt-2 text-2xl font-bold">Toplanan Bilgiler</h2></div><div className="rounded-2xl border border-blue-400/20 bg-blue-400/10 px-4 py-2 text-right"><p className="text-xs text-slate-400">Toplam kayıt</p><p className="text-2xl font-bold tabular-nums text-blue-200">{total}</p></div></div>
        <p className="mt-2 text-sm text-slate-400">Son 500 kayıt listelenir. Kayıtlar veritabanındaki gerçek ders ve konu klasörlerine göre gruplanır.</p>
        <input value={knowledgeFilter} onChange={e=>setKnowledgeFilter(e.target.value)} placeholder="Bilgi havuzunda ara..." className="mt-4 min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 text-sm text-white outline-none placeholder:text-slate-500 focus:border-blue-400"/>
        <div className="mt-5 flex justify-end"><button onClick={()=>void refreshKnowledge()} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/5">Yenile</button></div>
        {listLoading?<p className="py-8 text-center text-sm text-slate-400">Bilgiler yükleniyor…</p>:listError?<p className="py-5 text-sm text-red-200">{listError}</p>:items.length===0?<p className="py-8 text-center text-sm text-slate-400">Henüz kayıt bulunmuyor.</p>:filteredItems.length===0?<p className="py-8 text-center text-sm text-slate-400">Bu aramayla eşleşen kayıt yok.</p>:<div className="mt-3 space-y-3">{groupedItems.map(group=><details key={group.label} className="group overflow-hidden rounded-2xl border border-white/10 bg-slate-950/35" open={Boolean(knowledgeFilter)}><summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 hover:bg-white/[.03]"><span className="flex min-w-0 items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[.06] text-xl">{group.icon}</span><span><span className="block font-semibold text-slate-100">{group.label}</span><span className="mt-0.5 block text-xs text-slate-500">{group.topics.reduce((n,t)=>n+t.items.length,0)} kayıt · {group.topics.length} konu</span></span></span><span className="flex items-center gap-3"><span className="rounded-full bg-white/[.07] px-2.5 py-1 text-xs tabular-nums text-slate-300">{group.topics.reduce((n,t)=>n+t.items.length,0)}</span><span className="text-slate-400 transition-transform group-open:rotate-180">⌄</span></span></summary><div className="space-y-2 border-t border-white/[.07] p-3">{group.topics.map(topic=><details key={topic.label} className="rounded-xl border border-white/[.07] bg-slate-900/60"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3"><span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-200">{topic.label}</span><span className="mt-1 block text-[11px] text-slate-500">{topic.items.length} bilgi parçası</span></span><span className="shrink-0 text-xs text-blue-300">Aç +</span></summary><div className="space-y-2 border-t border-white/[.06] p-3">{topic.items.map(item=><details key={item.id} className="rounded-lg border border-white/[.06] bg-slate-950/60"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-3"><span className="min-w-0"><span className="block truncate text-sm text-slate-300">{item.baslik}</span><span className="mt-1 block text-[11px] text-slate-600">{new Date(item.created_at).toLocaleDateString("tr-TR")}</span></span><span className="shrink-0 text-[11px] text-slate-500">Detay</span></summary><div className="border-t border-white/[.06] px-3 py-3"><p className="text-sm leading-6 text-slate-300">{item.ozet}</p><div className="mt-3 flex flex-wrap items-center justify-between gap-3"><div className="flex flex-wrap gap-3">{item.kaynak_url&&<a href={item.kaynak_url} target="_blank" rel="noreferrer" className="text-xs text-blue-300 underline decoration-blue-300/40 underline-offset-4">Kaynağı aç ↗</a>}<span className="text-xs text-slate-500">Türkçe Vikipedi</span></div><button onClick={()=>void handleDelete(item.id,item.baslik)} className="rounded-lg border border-red-400/20 px-3 py-1.5 text-xs text-red-300 hover:bg-red-400/10">Sil</button></div></div></details>)}</div></details>)}</div></details>)}</div>}
      </section>

      <section className="rounded-3xl border border-emerald-400/20 bg-emerald-400/[.045] p-5 sm:p-7">
        <p className="text-xs font-semibold uppercase tracking-[.2em] text-emerald-300">Modül 02 · Retrieval</p><h2 className="mt-2 text-2xl font-bold">Bebek AI Sohbet Motoru</h2>
        <p className="mt-2 text-sm leading-6 text-slate-300">Sorunu bilgi havuzuna sor. Motor, Türkçe TF-IDF ve kosinüs benzerliğiyle en yakın cümleleri bulup kaynaklarıyla sunar; dış AI API’si kullanmaz.</p>
        <form onSubmit={handleChat} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input value={question} onChange={e=>setQuestion(e.target.value)} minLength={3} maxLength={500} required placeholder="Örn. Enzimler ne işe yarar?" className="min-h-12 min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-4 text-base text-white outline-none placeholder:text-slate-500 focus:border-emerald-400"/>
          <button disabled={chatLoading} className="min-h-12 rounded-xl bg-emerald-600 px-6 font-semibold text-white hover:bg-emerald-500 disabled:opacity-60">{chatLoading?"Bilgi aranıyor…":"Sor"}</button>
        </form>
        {chatLoading&&<p className="mt-3 text-sm text-slate-400">Bilgi havuzunda en alakalı cümleler aranıyor…</p>}
        {chatError&&<p role="alert" className="mt-3 text-sm text-red-200">{chatError}</p>}
        {chat&&<div className="mt-5 rounded-2xl border border-emerald-400/20 bg-slate-950/50 p-4"><p className="text-sm leading-7 text-slate-100">{chat.answer}</p>{chat.sources.length>0&&<div className="mt-4 border-t border-white/10 pt-3"><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Kaynaklar</p><ul className="space-y-1">{chat.sources.map(source=><li key={source.title}>{source.url?<a href={source.url} target="_blank" rel="noreferrer" className="text-sm text-blue-300 underline">{source.title}</a>:<span className="text-sm text-slate-300">{source.title}</span>}</li>)}</ul></div>}<p className="mt-3 text-[11px] text-slate-500">{chat.method} · {chat.matchedSentences??0} eşleşen cümle</p></div>}
      </section>
      <section className="rounded-3xl border border-amber-400/20 bg-amber-400/[.035] p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.2em] text-amber-300">Veritabanı doğrulaması</p>
            <h2 className="mt-2 text-2xl font-bold">Son Eklenen Canlı Kayıtlar</h2>
            <p className="mt-2 text-sm text-slate-400">Supabase bilgiler tablosundaki en son 20 kayıt. İçerikler doğrudan veritabanından okunur.</p>
          </div>
          <button type="button" onClick={()=>void refreshKnowledge()} disabled={listLoading} className="min-h-10 rounded-xl border border-amber-300/25 px-4 text-sm font-semibold text-amber-100 hover:bg-amber-300/10 disabled:opacity-50">{listLoading?"Yükleniyor…":"Yenile"}</button>
        </div>
        {listError ? <p role="alert" className="mt-4 rounded-xl bg-red-400/10 p-3 text-sm text-red-200">{listError}</p> :
          listLoading && items.length===0 ? <p className="py-6 text-sm text-slate-400">Canlı kayıtlar yükleniyor…</p> :
          items.length===0 ? <p className="py-6 text-sm text-slate-400">Veritabanında henüz kayıt yok.</p> :
          <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[760px] table-fixed text-left text-sm">
              <thead className="bg-slate-900/90 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="w-32 px-3 py-3">Ders Adı</th>
                  <th className="w-44 px-3 py-3">Konu Başlığı</th>
                  <th className="w-48 px-3 py-3">Kaynak URL&apos;si</th>
                  <th className="px-3 py-3">İçeriğin İlk 200 Karakteri</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[.07]">
                {items.slice(0,20).map(item=><tr key={item.id} className="align-top hover:bg-white/[.025]">
                  <td className="px-3 py-3 text-slate-300">{item.kategori??categoryFor(`${item.topic_name??""} ${item.konu??""}`)}</td>
                  <td className="px-3 py-3 font-medium text-slate-200">{item.topic_name??item.konu??item.baslik}</td>
                  <td className="break-all px-3 py-3">{item.kaynak_url?<a href={item.kaynak_url} target="_blank" rel="noreferrer" className="text-blue-300 underline decoration-blue-300/40 underline-offset-2">{item.kaynak_url}</a>:<span className="text-slate-500">Kaynak yok</span>}</td>
                  <td className="whitespace-pre-wrap px-3 py-3 leading-6 text-slate-400">{item.icerik.length>200?`${item.icerik.slice(0,200)}…`:item.icerik}</td>
                </tr>)}
              </tbody>
            </table>
          </div>}
        <p className="mt-3 text-xs text-slate-500">Gösterilen kayıt: {Math.min(items.length,20)} / {total} toplam kayıt</p>
      </section>
      <footer className="pb-4 pt-6 text-xs text-slate-600">Bebek AI Motoru · Geliştirme / Preview sürümü</footer>
    </main>
  );
}
