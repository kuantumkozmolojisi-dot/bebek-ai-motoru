import { createClient, SupabaseClient } from "@supabase/supabase-js";

type ResearchJob = { id:string; konu:string; kategori:string; deneme_sayisi:number };
type WikiPage = { pageid:number; title:string; extract?:string };

function db(): SupabaseClient {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key) throw new Error("Supabase ortam ayarları eksik.");
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
function cleanText(value:string):string {
  return value.replace(/\r/g,"").replace(/[\t\u00a0 ]+/g," ").replace(/\n[ \t]+/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
}
function splitIntoChunks(value:string):string[] {
  const chunks:string[]=[]; let start=0;
  while(start<value.length && chunks.length<20){
    let end=Math.min(start+3500,value.length);
    if(end<value.length){
      const paragraph=value.lastIndexOf("\n\n",end);
      const sentence=value.lastIndexOf(". ",end);
      const preferred=Math.max(paragraph,sentence);
      if(preferred>start+1800) end=preferred+(preferred===sentence?1:2);
    }
    const part=value.slice(start,end).trim();
    if(part.length>=100) chunks.push(part);
    if(end>=value.length) break;
    start=Math.max(start+1,end-250);
  }
  return chunks;
}

async function researchOne(client:SupabaseClient, adminToken:string, job:ResearchJob) {
  const params=new URLSearchParams({
    action:"query",format:"json",generator:"search",gsrsearch:job.konu,
    gsrnamespace:"0",gsrlimit:"5",prop:"extracts",exintro:"0",
    explaintext:"1",exsectionformat:"plain",
  });
  const response=await fetch(`https://tr.wikipedia.org/w/api.php?${params}`,{
    headers:{"User-Agent":"BebekAIMotoru/0.4 (educational research project)","Accept":"application/json"},
    cache:"no-store",signal:AbortSignal.timeout(18000),
  });
  if(!response.ok) throw new Error(`Wikipedia yanıt vermedi (HTTP ${response.status}).`);
  const payload:{query?:{pages?:Record<string,WikiPage>}}=await response.json();
  const pages=Object.values(payload.query?.pages??{}).filter(p=>p&&typeof p.title==="string").sort((a,b)=>a.pageid-b.pageid);
  if(!pages.length) throw new Error("Bu konu için Türkçe Wikipedia'da sonuç bulunamadı.");
  const chunks:Array<{baslik:string;icerik:string;kaynak_url:string;konu:string;parca_sirasi:number}>=[];
  for(const page of pages){
    const body=cleanText(page.extract??"");
    if(body.length<100) continue;
    const slug=page.title.replace(/ /g,"_");
    const source=`https://tr.wikipedia.org/wiki/${encodeURIComponent(slug).replace(/%2F/g,"/")}`;
    splitIntoChunks(body).forEach((part,index)=>{
      if(chunks.length<20) chunks.push({baslik:page.title,icerik:part,kaynak_url:source,konu:job.konu,parca_sirasi:index});
    });
    if(chunks.length>=20) break;
  }
  if(!chunks.length) throw new Error("Bulunan sayfalarda kaydedilebilir metin bulunamadı.");
  const {data,error}=await client.rpc("save_wikipedia_chunks_v2",{chunks,admin_token:adminToken});
  if(error) throw new Error(error.message.includes("Unauthorized")?"Araştırma yetkilendirmesi geçersiz.": "Bilgiler ana havuza kaydedilemedi.");
  const saved=Number(data??0);
  return {scannedPages:pages.length,preparedChunks:chunks.length,saved,skipped:chunks.length-saved};
}

export async function runResearchBatch(adminToken:string, requestedBatch=1) {
  const client=db();
  const batch=Math.max(1,Math.min(3,requestedBatch));
  const results:Array<{topic:string;status:string;saved?:number;skipped?:number;error?:string}>=[];
  for(let i=0;i<batch;i++){
    const {data:jobData,error:claimError}=await client.rpc("autonomous_research_claim",{admin_token:adminToken});
    if(claimError) throw new Error("Araştırma kuyruğu okunamadı veya yetki doğrulanamadı.");
    const job=jobData as ResearchJob|null;
    if(!job){results.push({topic:"",status:"queue-empty-or-paused"});break;}
    try{
      const outcome=await researchOne(client,adminToken,job);
      await client.rpc("autonomous_research_finish",{
        admin_token:adminToken,job_id:job.id,succeeded:true,
        scanned_pages:outcome.scannedPages,saved_chunks:outcome.saved,error_message:null,
      });
      results.push({topic:job.konu,status:"completed",saved:outcome.saved,skipped:outcome.skipped});
    }catch(error){
      const message=error instanceof Error?error.message:"Bilinmeyen araştırma hatası.";
      await client.rpc("autonomous_research_finish",{
        admin_token:adminToken,job_id:job.id,succeeded:false,
        scanned_pages:0,saved_chunks:0,error_message:message,
      });
      results.push({topic:job.konu,status:"failed",error:message});
    }
  }
  return results;
}
