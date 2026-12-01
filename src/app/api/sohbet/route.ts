import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type KnowledgeRow = { id:string; baslik:string; icerik:string; kaynak_url:string|null; kaynak_adi:string|null };
const STOP = new Set(["ve","veya","ile","ama","fakat","bir","bu","şu","o","da","de","için","gibi","ne","nasıl","mi","mı","mu","mü","dır","dir","olan","olarak","çok","daha","en","ise","ki","her","hangi","neden","işe","yarar"]);

function normalize(value:string) {
  return value.toLocaleLowerCase("tr-TR").replace(/[^a-z0-9çğıöşüâîû\s-]/gi," ").replace(/\s+/g," ").trim();
}
function terms(value:string) {
  return normalize(value).split(" ").filter((word)=>word.length>1 && !STOP.has(word));
}
function splitSentences(value:string) {
  return value.replace(/\n+/g," ").split(/(?<=[.!?])\s+/).map((s)=>s.trim()).filter((s)=>s.length>35 && s.length<700);
}
function cosine(a:Map<string,number>, b:Map<string,number>) {
  let dot=0, na=0, nb=0;
  for(const v of a.values()) na+=v*v;
  for(const v of b.values()) nb+=v*v;
  for(const [k,v] of a) dot+=v*(b.get(k)??0);
  return na && nb ? dot/(Math.sqrt(na)*Math.sqrt(nb)) : 0;
}

export async function POST(request:Request) {
  try {
    const { question } = await request.json();
    if(typeof question!=="string" || question.trim().length<3 || question.length>500)
      return NextResponse.json({error:"Sorunu 3-500 karakter arasında yaz."},{status:400});
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if(!url || !key) return NextResponse.json({error:"Supabase ayarları eksik."},{status:500});
    const supabase=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const queryTerms=terms(question);
    const latest=()=>supabase.from("bilgiler").select("id,baslik,icerik,kaynak_url,kaynak_adi").order("created_at",{ascending:false});
    // Havuz büyüdükçe eski konular kaybolmasın: önce soru kelimelerini içeren kayıtlar çekilir.
    const stems=queryTerms.map((word)=>word.replace(/[^a-z0-9çğıöşüâîû]/g,"")).filter((word)=>word.length>2).slice(0,5).map((word)=>word.slice(0,Math.max(4,word.length-3)));
    let {data,error}=stems.length?await latest().or(stems.map((s)=>`baslik.ilike.%${s}%,icerik.ilike.%${s}%`).join(",")).limit(300):await latest().limit(300);
    if(!error && !data?.length) ({data,error}=await latest().limit(300));
    if(error) throw error;
    const rows=(data??[]) as KnowledgeRow[];
    if(!rows.length) return NextResponse.json({answer:"Bilgi havuzunda henüz kayıt yok. Önce Araştır bölümünden bilgi topla.",sources:[]});

    const documents=rows.map((row)=>terms(`${row.baslik} ${row.icerik}`));
    const df=new Map<string,number>();
    for(const doc of documents) for(const word of new Set(doc)) df.set(word,(df.get(word)??0)+1);
    const total=documents.length;
    const vector=(words:string[])=>{
      const counts=new Map<string,number>();
      for(const word of words) counts.set(word,(counts.get(word)??0)+1);
      const weighted=new Map<string,number>();
      for(const [word,count] of counts) weighted.set(word,(count/words.length)*(Math.log(1+(total+1)/(1+(df.get(word)??0)))));
      return weighted;
    };
    const qVector=vector(queryTerms);
    const candidates:Array<{sentence:string;row:KnowledgeRow;score:number}>=[];
    for(const row of rows){
      for(const sentence of splitSentences(row.icerik)){
        const sVector=vector(terms(sentence));
        const score=cosine(qVector,sVector);
        if(score>0.015) candidates.push({sentence,row,score});
      }
    }
    candidates.sort((a,b)=>b.score-a.score);
    const selected:Array<typeof candidates[number]>=[];
    const seen=new Set<string>();
    for(const candidate of candidates){
      const normalized=normalize(candidate.sentence);
      if(seen.has(normalized)) continue;
      selected.push(candidate); seen.add(normalized);
      if(selected.length===4) break;
    }
    if(!selected.length) return NextResponse.json({answer:"Bilgi havuzumda bu soruyla yeterince eşleşen bir cümle bulamadım. Önce ilgili konuyu Araştır bölümünden ekleyebilirsin.",sources:[]});
    const sources=[...new Map(selected.map((item)=>[item.row.id,{title:item.row.baslik,url:item.row.kaynak_url}])).values()];
    return NextResponse.json({
      answer:selected.map((item)=>item.sentence).join(" "),
      sources,
      method:"Türkçe kelime normalizasyonu + TF-IDF ağırlıkları + kosinüs benzerliği",
      matchedSentences:selected.length,
    });
  } catch(error) {
    console.error("Bebek AI retrieval failed:",error);
    return NextResponse.json({error:"Sohbet motoru şu anda cevap oluşturamadı."},{status:500});
  }
}
