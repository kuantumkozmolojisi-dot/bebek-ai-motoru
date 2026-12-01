import { NextResponse } from "next/server";
import { checkPassword, createSession, isAdmin, isAuthDisabled, isConfigured, SESSION_COOKIE, SESSION_SECONDS } from "@/lib/auth/session";
import { consumePublicLimit } from "@/lib/public-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cookieOptions = { httpOnly: true, secure: true, sameSite: "strict" as const, path: "/" };

export async function GET() {
  const authDisabled = isAuthDisabled();
  return NextResponse.json({ admin: await isAdmin(), configured: isConfigured(), authDisabled });
}

export async function POST(request: Request) {
  try {
    if (isAuthDisabled()) return NextResponse.json({ admin: true, authDisabled: true });

    const token = process.env.DATA_HUNTER_ADMIN_TOKEN;
    if (!token || !isConfigured()) return NextResponse.json({ error: "Yönetici girişi henüz yapılandırılmadı." }, { status: 503 });
    if (!(await consumePublicLimit(request, token, "admin_login", 10, 900))) {
      return NextResponse.json({ error: "Çok fazla deneme. 15 dakika sonra tekrar dene." }, { status: 429 });
    }
    const body = await request.json().catch(() => null);
    const session = typeof body?.password === "string" && checkPassword(body.password.trim()) ? createSession() : null;
    if (!session) return NextResponse.json({ error: "Şifre yanlış." }, { status: 401 });
    const response = NextResponse.json({ admin: true });
    response.cookies.set(SESSION_COOKIE, session, { ...cookieOptions, maxAge: SESSION_SECONDS });
    return response;
  } catch (error) {
    console.error("Admin login failed:", error);
    return NextResponse.json({ error: "Giriş şu anda yapılamıyor." }, { status: 500 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ admin: isAuthDisabled() });
  response.cookies.set(SESSION_COOKIE, "", { ...cookieOptions, maxAge: 0 });
  return response;
}
