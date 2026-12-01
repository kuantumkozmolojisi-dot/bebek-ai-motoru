import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
export async function consumePublicLimit(request:Request,adminToken:string,action:string,maxRequests:number,windowSeconds=3600):Promise<boolean>{
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(!url||!key)throw new Error("Supabase ortam ayarları eksik.");
 const ip=request.headers.get("x-real-ip")??request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()??"unknown";
 const fingerprint=createHash("sha256").update(`${adminToken}:${ip}`).digest("hex");
 const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.rpc("consume_public_action_limit",{p_admin_token:adminToken,p_fingerprint:fingerprint,p_action:action,p_limit:maxRequests,p_window_seconds:windowSeconds});
 if(error){console.error("Public action limit check failed:",error.message);throw new Error("İşlem güvenlik sınırı doğrulanamadı.");}
 return data===true;
}
