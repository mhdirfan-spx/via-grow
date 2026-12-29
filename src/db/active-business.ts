// src/db/active-business.ts
import type { AstroCookies } from 'astro';

const kvKey = (userId: string) => `user:${userId}:active_business`;
const COOKIE_NAME = 'vg_active_biz';

export async function setActiveBusiness(
  kv: KVNamespace,
  cookies: AstroCookies,
  userId: string,
  businessId: string
) {
  await kv.put(kvKey(userId), businessId);
  cookies.set(COOKIE_NAME, businessId, {
    path: '/app',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function clearActiveBusiness(
  kv: KVNamespace,
  cookies: AstroCookies,
  userId: string
) {
  await kv.delete(kvKey(userId));
  cookies.delete(COOKIE_NAME, { path: '/app' });
}

export async function resolveActiveBusinessId(
  kv: KVNamespace,
  cookies: AstroCookies,
  userId: string
): Promise<string | null> {
  const fromCookie = cookies.get(COOKIE_NAME)?.value;
  if (fromCookie) return fromCookie;

  const fromKv = await kv.get(kvKey(userId));
  if (fromKv) {
    cookies.set(COOKIE_NAME, fromKv, { path: '/app', httpOnly: true, sameSite: 'lax' });
    return fromKv;
  }

  return null;
}
