import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  avatar_url?: string | null;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // 1. Lewati pengecekan auth untuk landing page & aset statis
  if (pathname === '/' || pathname.startsWith('/_astro') || pathname.startsWith('/favicon')) {
    return next();
  }

  // 2. Fallback Development Lokal
  if (import.meta.env.DEV) {
    const devUser: AuthUser = {
      id: 'user_demo_1',
      name: 'Owner Demo',
      email: 'demo@local.test',
    };

    await env.DB
      .prepare(`INSERT OR IGNORE INTO users (id, name, email) VALUES (?, ?, ?)`)
      .bind(devUser.id, devUser.name, devUser.email)
      .run();

    context.locals.user = devUser;
    return next();
  }

  // 3. Verifikasi Sesi ViaAccounts di Production
  const cookieName = env.AUTH_COOKIE_NAME || 'session_token';
  const sessionToken = context.cookies.get(cookieName)?.value;

  const redirectToLogin = () => {
    const loginUrl = new URL(env.AUTH_LOGIN_URL || 'https://asvia.my.id');
    loginUrl.searchParams.set('redirect_to', context.url.href);
    return context.redirect(loginUrl.toString());
  };

  if (!sessionToken) {
    return redirectToLogin();
  }

  try {
    const res = await fetch(`${env.AUTH_API_URL}/api/me`, {
      headers: {
        Cookie: `${cookieName}=${sessionToken}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      return redirectToLogin();
    }

    const data = (await res.json()) as { user?: AuthUser } & Partial<AuthUser>;
    const user = data.user ?? (data.id && data.email ? (data as AuthUser) : null);

    if (!user?.id) {
      return redirectToLogin();
    }

    await env.DB
      .prepare(
        `INSERT INTO users (id, name, email, phone, avatar_url)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           email = excluded.email,
           phone = COALESCE(excluded.phone, users.phone),
           avatar_url = COALESCE(excluded.avatar_url, users.avatar_url)`
      )
      .bind(
        user.id,
        user.name || 'Pengguna',
        user.email,
        user.phone ?? null,
        user.avatar_url ?? null
      )
      .run();

    context.locals.user = user;
    return next();
  } catch (err) {
    console.error('[Auth Middleware Error]:', err);
    return redirectToLogin();
  }
});
