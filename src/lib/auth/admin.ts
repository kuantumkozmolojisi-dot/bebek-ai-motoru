import { createClient } from "@/lib/supabase/server";

export type AdminAccess =
  | { ok: true; adminToken: string }
  | { ok: false; status: 401 | 403 | 503; message: string };

/**
 * The GitHub identity is verified by Supabase Auth on the server.
 * Never authorize using user_metadata: users can edit those claims.
 * DATA_HUNTER_ADMIN_TOKEN remains server-only and is used only for locked RPCs.
 */
export async function requireAdmin(): Promise<AdminAccess> {
  const ownerGithubId = process.env.ADMIN_GITHUB_ID?.trim();
  const adminToken = process.env.DATA_HUNTER_ADMIN_TOKEN;

  if (!ownerGithubId || !/^\\d+$/.test(ownerGithubId) || !adminToken) {
    return {
      ok: false,
      status: 503,
      message: "Yönetici girişi henüz yapılandırılmamış.",
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    return {
      ok: false,
      status: 401,
      message: "Yönetici işlemleri için GitHub ile giriş yapmalısın.",
    };
  }

  const isOwner = data.user.identities?.some(
    (identity) => identity.provider === "github" && identity.id === ownerGithubId,
  );

  if (!isOwner) {
    return {
      ok: false,
      status: 403,
      message: "Bu GitHub hesabının yönetici yetkisi yok.",
    };
  }

  return { ok: true, adminToken };
}
