import { createClient, SupabaseClient } from "@supabase/supabase-js";
type ResearchJob={id:string;konu:string;kategori:string;deneme_sayisi:number;topic_id:string|null};
type WikiPage={pageid:number;title:string;extract?:string};
type RandomPage={id:number;ns:number;title:string};
function db():SupabaseClient{const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)throw new Error("Supabase ortam ayarları eksik.");return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});}
function cleanText(v:string){return v.replace(/\r/g,"").replace(/[\t\u00a0 ]+/g," ").replace(/\n[ \t]+/g,"\n").replace(/\n{3,}/g,"\n\n").trim();}
function splitIntoChunks(v:string){const chunks:string[]=[];let start=0;while(start<v.length&&chunks.length<20){let end=Math.min(start+3500,v.length);if(end<v.length){const p=v.lastIndexOf("\n\n",end),s=v.lastIndexOf(". ",end),preferred=Math.max(p,s);if(preferred>start+1800)end=preferred+(preferred===s?1:2);}const part=v.slice(start,end).trim();if(part.length>=100)chunks.push(part);if(end>=v.length)break;start=Math.max(start+1,end-250);}return chunks;}
export async function discoverWikipediaTopics(adminToken:string,requested=5){
 const params=new URLSearchParams({action:"query",list:"random",rnnamespace:"0",rnlimit:"30",format:"json"});
 const response=await fetch(`https://tr.wikipedia.org/w/api.php?${params}`,{headers:{"User-Agent":"BebekAIMotoru/0.5 (free educational research; Turkish Wikipedia API)","Accept":"application/json"},cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error(`Wikipedia konu keşfi başarısız (HTTP ${response.status}).`);
 const payload:{query?:{random?:RandomPage[]}}=await response.json();
 const candidates=(payload.query?.random??[]).map(p=>({topic:p.title?.trim(),category:"Genel Bilgiler",source_url:`https://tr.wikipedia.org/wiki/${encodeURIComponent((p.title??"").replace(/ /g,"_"))}`}))
 .filter(x=>x.topic&&x.topic.length>=3&&x.topic.length<=160).filter(x=>!/^((özel|dosya|kategori|şablon|vikipedi|yardım):)/i.test(x.topic));
 const {data,error}=await db().rpc("autonomous_topics_register",{admin_token:adminToken,topics:candidates});
 if(error)throw new Error("Keşfedilen konular veritabanına kaydedilemedi.");
 return {candidates:candidates.length,added:Number(data??0),requested:Math.max(1,Math.min(5,requested))};
}
async function researchOne(client:SupabaseClient,adminToken:string,job:ResearchJob){
 if(!job.topic_id)throw new Error("Konu kaydı ile araştırma kuyruğu arasında bağlantı bulunamadı.");
 const params=new URLSearchParams({action:"query",format:"json",generator:"search",gsrsearch:job.konu,gsrnamespace:"0",gsrlimit:"5",prop:"extracts",exintro:"0",explaintext:"1",exsectionformat:"plain"});
 const response=await fetch(`https://tr.wikipedia.org/w/api.php?${params}`,{headers:{"User-Agent":"BebekAIMotoru/0.5 (free educational research; Turkish Wikipedia API)","Accept":"application/json"},cache:"no-store",signal:AbortSignal.timeout(18000)});
 if(!response.ok)throw new Error(`Wikipedia yanıt vermedi (HTTP ${response.status}).`);
 const payload:{query?:{pages?:Record<string,WikiPage>}}=await response.json();
 const pages=Object.values(payload.query?.pages??{}).filter(p=>p&&typeof p.title==="string").sort((a,b)=>a.pageid-b.pageid);
 if(!pages.length)throw new Error("Bu konu için Türkçe Wikipedia'da sonuç bulunamadı.");
 const chunks:Array<{baslik:string;icerik:string;kaynak_url:string;konu:string;parca_sirasi:number;topic_id:string}>=[];
 for(const page of pages){const body=cleanText(page.extract??"");if(body.length<100)continue;const source=`https://tr.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g,"_")).replace(/%2F/g,"/")}`;splitIntoChunks(body).forEach((part,index)=>{if(chunks.length<20)chunks.push({baslik:page.title,icerik:part,kaynak_url:source,konu:job.konu,parca_sirasi:index,topic_id:job.topic_id!});});if(chunks.length>=20)break;}
 if(!chunks.length)throw new Error("Bulunan sayfalarda kaydedilebilir metin bulunamadı.");
 const {data,error}=await client.rpc("save_wikipedia_chunks_v3",{chunks,admin_token:adminToken});
 if(error)throw new Error(error.message.includes("Unauthorized")?"Araştırma yetkilendirmesi geçersiz.":"Bilgiler ana havuza kaydedilemedi.");
 const outcome=data as {inserted:number;linked:number;total_for_topic:number};
 if(!outcome||Number(outcome.total_for_topic)<1)throw new Error("Bilgi havuzuna yazma doğrulaması başarısız; görev tamamlanmadı.");
 return {scannedPages:pages.length,preparedChunks:chunks.length,saved:Number(outcome.inserted??0),linked:Number(outcome.linked??0),totalForTopic:Number(outcome.total_for_topic)};
}
export async function runResearchBatch(adminToken:string,requestedBatch=1){
 const client=db(),batch=Math.max(1,Math.min(5,requestedBatch));
 const worker=async():Promise<{topic:string;status:string;saved?:number;linked?:number;totalForTopic?:number;error?:string}>=>{
  const {data,error}=await client.rpc("autonomous_research_claim",{admin_token:adminToken});if(error)throw new Error("Araştırma kuyruğu okunamadı veya yetki doğrulanamadı.");
  const job=data as ResearchJob|null;if(!job)return {topic:"",status:"queue-empty-or-paused"};
  try{const outcome=await researchOne(client,adminToken,job);const {data:finished,error:finishError}=await client.rpc("autonomous_research_finish",{admin_token:adminToken,job_id:job.id,succeeded:true,scanned_pages:outcome.scannedPages,saved_chunks:outcome.saved+outcome.linked,error_message:null});if(finishError||finished!==true)throw new Error("Bilgi havuzu doğrulaması tamamlanamadı; görev başarıyla kapatılmadı.");return {topic:job.konu,status:"completed",saved:outcome.saved,linked:outcome.linked,totalForTopic:outcome.totalForTopic};}
  catch(error){const message=error instanceof Error?error.message:"Bilinmeyen araştırma hatası.";await client.rpc("autonomous_research_finish",{admin_token:adminToken,job_id:job.id,succeeded:false,scanned_pages:0,saved_chunks:0,error_message:message});return {topic:job.konu,status:"failed",error:message};}
 };
 return Promise.all(Array.from({length:batch},()=>worker()));
}
