import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const SESSION_COOKIE = "bebek_oturum";
export const SESSION_SECONDS = 60 * 60 * 24 * 30;

export const isAuthDisabled = () => process.env.ADMIN_AUTH_DISABLED === "true";

function secret(): string | null {
  const value = process.env.ADMIN_PASSWORD?.trim();
  return value && value.length >= 12 ? value : null;
}

const digest = (value: string) => createHash("sha256").update(value).digest();
const sign = (key: string, expires: number) => createHmac("sha256", key).update(`bebek-admin-v1.${expires}`).digest("hex");

export const isConfigured = () => isAuthDisabled() || secret() !== null;

export function checkPassword(candidate: string): boolean {
  const key = secret();
  return key !== null && timingSafeEqual(digest(candidate), digest(key));
}

export function createSession(): string | null {
  const key = secret();
  if (!key) return null;
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  return `${expires}.${sign(key, expires)}`;
}

export async function isAdmin(): Promise<boolean> {
  if (isAuthDisabled()) return true;
  const key = secret();
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!key || !value) return false;
  const [expiresText, signature = ""] = value.split(".");
  const expires = Number(expiresText);
  if (!Number.isInteger(expires) || expires < Date.now() / 1000) return false;
  return timingSafeEqual(digest(signature), digest(sign(key, expires)));
}

/** Yönetici değilse hata yanıtı döndürür; yöneticiyse null. */
export async function denyUnlessAdmin(): Promise<NextResponse | null> {
  if (isAuthDisabled()) return null;
  if (!isConfigured()) return NextResponse.json({ error: "Yönetici şifresi henüz tanımlanmamış." }, { status: 503 });
  if (!(await isAdmin())) return NextResponse.json({ error: "Bu işlem için yönetici girişi gerekli." }, { status: 401 });
  return null;
}
