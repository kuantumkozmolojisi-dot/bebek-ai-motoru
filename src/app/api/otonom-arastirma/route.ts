import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { runResearchBatch } from "@/lib/research/worker";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="bebek_ai_admin";
const COOKIE_OPTIONS={httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"strict" as const,path:"/api/otonom-arastirma",maxAge:60*60*8};

function db(){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key) throw new Error("Supabase ortam ayarları eksik.");
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
async function getToken(){return (await cookies()).get(COOKIE)?.value??"";}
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
  const token=await getToken();
  if(!token) return NextResponse.json({error:"Oturum açılmalı."},{status:401});
  try{return NextResponse.json(await dashboard(token));}
  catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Panel yüklenemedi."},{status:403});}
}

export async function POST(request:Request){
  const body=await request.json().catch(()=>null);
  const action=body?.action;
  if(action==="auth"){
    const token=typeof body?.adminToken==="string"?body.adminToken:"";
    if(!token) return NextResponse.json({error:"Yönetici anahtarı gerekli."},{status:400});
    try{
      const data=await dashboard(token);
      const response=NextResponse.json({ok:true,dashboard:data});
      response.cookies.set(COOKIE,token,COOKIE_OPTIONS);
      return response;
    }catch{return NextResponse.json({error:"Yönetici anahtarı doğrulanamadı."},{status:403});}
  }
  const token=await getToken();
  if(!token) return NextResponse.json({error:"Oturum süresi dolmuş. Yeniden giriş yap."},{status:401});
  try{
    const client=db();
    if(action==="seed"||action==="enqueue"){
      const topics=action==="seed"?starterTopics:[{konu:body?.konu,kategori:body?.kategori??"Genel Bilgiler",oncelik:1}];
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
    if(action==="logout"){
      const response=NextResponse.json({ok:true});
      response.cookies.set(COOKIE,"",{...COOKIE_OPTIONS,maxAge:0});
      return response;
    }
    return NextResponse.json({error:"Bilinmeyen işlem."},{status:400});
  }catch(error){
    console.error("Autonomous research API failed:",error);
    return NextResponse.json({error:error instanceof Error?error.message:"İşlem tamamlanamadı."},{status:500});
  }
}
