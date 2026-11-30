import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { discoverWikipediaTopics, runResearchBatch } from "@/lib/research/worker";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function GET(request:Request){
 const adminToken=process.env.DATA_HUNTER_ADMIN_TOKEN,cronSecret=process.env.CRON_SECRET;
 if(!adminToken||!cronSecret||request.headers.get("authorization")!==`Bearer ${cronSecret}`)return NextResponse.json({error:"Unauthorized"},{status:401});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(!url||!key)return NextResponse.json({error:"Supabase ayarları eksik."},{status:500});
 const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.rpc("autonomous_research_dashboard",{admin_token:adminToken});
 if(error)return NextResponse.json({error:"Araştırma paneli doğrulanamadı."},{status:503});
 if(!data?.settings?.enabled)return NextResponse.json({skipped:true,reason:"Otomatik araştırma kapalı."});
 try{const discovery=await discoverWikipediaTopics(adminToken,5);const batchSize=Math.max(1,Math.min(5,Number(data.settings.batch_size)||5));const results=await runResearchBatch(adminToken,batchSize);return NextResponse.json({ok:true,discovery,results});}
 catch(error){console.error("Scheduled autonomous research failed:",error);return NextResponse.json({error:error instanceof Error?error.message:"Otomatik araştırma turu başarısız."},{status:500});}
}
