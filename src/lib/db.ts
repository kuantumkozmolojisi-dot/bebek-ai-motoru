import { createClient } from "@supabase/supabase-js";

export function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase ortam ayarları eksik.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Belirteç kontrollü veritabanı fonksiyonunu yalnızca sunucudan çağırır. */
export async function adminRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = process.env.DATA_HUNTER_ADMIN_TOKEN;
  if (!token) throw new Error("Araştırma servisi yapılandırılmamış (DATA_HUNTER_ADMIN_TOKEN).");
  const { data, error } = await db().rpc(name, { admin_token: token, ...args });
  if (error) {
    console.error(`RPC ${name} failed:`, { code: error.code, message: error.message });
    throw new Error(error.message === "Unauthorized" ? "Veritabanı yetkilendirmesi geçersiz." : "Veritabanı işlemi başarısız oldu.");
  }
  return data as T;
}
