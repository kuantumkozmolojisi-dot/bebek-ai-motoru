import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { runResearchBatch } from "@/lib/research/worker";
import { consumePublicLimit } from "@/lib/public-rate-limit";

export const runtime="nodejs";
export const dynamic="force-dynamic";

function db(){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key) throw new Error("Supabase ortam ayarları eksik.");
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
async function dashboard(token:string){
  const {data,error}=await db().rpc("autonomous_research_dashboard",{admin_token:token});
  if(error) throw new Error("Yönetici doğrulaması başarısız veya araştırma paneli henüz hazır değil.");
  return data;
}
const starterTopics=[
  {konu:"Biyoloji ve canlıların ortak özellikleri",kategori:"Biyoloji",oncelik:10},
  {konu:"İnorganik bileşikler",kategori:"Biyoloji",oncelik:10},
  {konu:"Karbonhidratlar",kategori:"Biyoloji",oncelik:10},
  {konu:"Lipitler ve yağlar",kategori:"Biyoloji",oncelik:10},
  {konu:"Proteinler",kategori:"Biyoloji",oncelik:10},
  {konu:"Enzimler",kategori:"Biyoloji",oncelik:5},
  {konu:"Vitaminler ve hormonlar",kategori:"Biyoloji",oncelik:10},
  {konu:"Nükleik asitler ve ATP",kategori:"Biyoloji",oncelik:10},
  {konu:"Hücre ve organeller",kategori:"Biyoloji",oncelik:15},
  {konu:"Hücre zarından madde geçişleri",kategori:"Biyoloji",oncelik:15},
  {konu:"Canlılarda enerji dönüşümleri",kategori:"Biyoloji",oncelik:20},
  {konu:"Fotosentez",kategori:"Biyoloji",oncelik:20},
  {konu:"Hücresel solunum",kategori:"Biyoloji",oncelik:20},
  {konu:"Kalıtım ve genetik",kategori:"Biyoloji",oncelik:20},
  {konu:"Ekosistem ekolojisi",kategori:"Biyoloji",oncelik:20},
  {konu:"İlk Çağ uygarlıkları",kategori:"Tarih",oncelik:10},
  {konu:"İlk Türk devletleri",kategori:"Tarih",oncelik:10},
  {konu:"Türklerin İslamiyet'i kabulü",kategori:"Tarih",oncelik:10},
  {konu:"Büyük Selçuklu Devleti",kategori:"Tarih",oncelik:15},
  {konu:"Anadolu Selçuklu Devleti",kategori:"Tarih",oncelik:15},
  {konu:"Osmanlı Devleti kuruluş dönemi",kategori:"Tarih",oncelik:15},
  {konu:"Osmanlı kültür ve medeniyeti",kategori:"Tarih",oncelik:20},
  {konu:"Fransız İhtilali ve sonuçları",kategori:"Tarih",oncelik:20},
  {konu:"Sanayi Devrimi",kategori:"Tarih",oncelik:20},
  {konu:"Birinci Dünya Savaşı",kategori:"Tarih",oncelik:10},
  {konu:"Millî Mücadele dönemi",kategori:"Tarih",oncelik:15},
  {konu:"Atatürk ilke ve inkılapları",kategori:"Tarih",oncelik:20},
  {konu:"İslamiyet öncesi Türk edebiyatı",kategori:"Edebiyat",oncelik:10},
  {konu:"Geçiş dönemi Türk edebiyatı",kategori:"Edebiyat",oncelik:10},
  {konu:"Halk edebiyatı",kategori:"Edebiyat",oncelik:10},
  {konu:"Divan edebiyatı",kategori:"Edebiyat",oncelik:10},
  {konu:"Tanzimat edebiyatı",kategori:"Edebiyat",oncelik:15},
  {konu:"Servetifünun edebiyatı",kategori:"Edebiyat",oncelik:15},
  {konu:"Millî Edebiyat dönemi",kategori:"Edebiyat",oncelik:15},
  {konu:"Cumhuriyet dönemi Türk edebiyatı",kategori:"Edebiyat",oncelik:20},
  {konu:"Edebî sanatlar",kategori:"Edebiyat",oncelik:10},
  {konu:"Şiir bilgisi ve nazım biçimleri",kategori:"Edebiyat",oncelik:15}
];

export async function GET(){
  const token=process.env.DATA_HUNTER_ADMIN_TOKEN;
  if(!token) return NextResponse.json({error:"Araştırma servisi henüz yapılandırılmadı."},{status:503});
  try{return NextResponse.json(await dashboard(token));}
  catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Panel yüklenemedi."},{status:503});}
}

export async function POST(request:Request){
  const token=process.env.DATA_HUNTER_ADMIN_TOKEN;
  if(!token) return NextResponse.json({error:"Araştırma servisi henüz yapılandırılmadı."},{status:503});
  const body=await request.json().catch(()=>null);
  const action=body?.action;
  const limits:Record<string,{max:number;window:number}>={seed:{max:2,window:3600},enqueue:{max:8,window:3600},settings:{max:12,window:3600},run:{max:4,window:3600}};
  const limit=limits[action];
  if(!limit) return NextResponse.json({error:"Bilinmeyen işlem."},{status:400});
  try{
    if(!await consumePublicLimit(request,token,`research_${action}`,limit.max,limit.window)) return NextResponse.json({error:"Bu IP için saatlik işlem sınırına ulaşıldı. Daha sonra tekrar dene."},{status:429});
    const client=db();
    if(action==="seed"||action==="enqueue"){
      if(action==="enqueue"&&(typeof body?.konu!=="string"||body.konu.trim().length<2||body.konu.trim().length>120)) return NextResponse.json({error:"Konu adı 2-120 karakter arasında olmalı."},{status:400});
      const allowedCategories=["Biyoloji","Tarih","Edebiyat","Genel Bilgiler"];
      const category=allowedCategories.includes(body?.kategori)?body.kategori:"Genel Bilgiler";
      const topics=action==="seed"?starterTopics:[{konu:body.konu.trim(),kategori:category,oncelik:1}];
      const {data,error}=await client.rpc("autonomous_research_enqueue",{admin_token:token,topics});
      if(error) throw error;
      return NextResponse.json({added:Number(data??0),dashboard:await dashboard(token)});
    }
    if(action==="settings"){
      const {error}=await client.rpc("autonomous_research_set_settings",{
        admin_token:token,p_enabled:Boolean(body?.enabled),p_batch_size:Math.max(1,Math.min(3,Number(body?.batchSize)||1))
      });
      if(error) throw error;
      return NextResponse.json({dashboard:await dashboard(token)});
    }
    if(action==="run"){
      const current=await dashboard(token);
      const wasEnabled=Boolean(current?.settings?.enabled);
      if(!wasEnabled){
        const {error}=await client.rpc("autonomous_research_set_settings",{admin_token:token,p_enabled:true,p_batch_size:1});
        if(error) throw error;
      }
      let results;
      try{results=await runResearchBatch(token,1);}
      finally{if(!wasEnabled) await client.rpc("autonomous_research_set_settings",{admin_token:token,p_enabled:false,p_batch_size:1});}
      return NextResponse.json({results,dashboard:await dashboard(token)});
    }
    return NextResponse.json({error:"Bilinmeyen işlem."},{status:400});
  }catch(error){
    console.error("Autonomous research API failed:",error);
    return NextResponse.json({error:error instanceof Error?error.message:"İşlem tamamlanamadı."},{status:500});
  }
}
