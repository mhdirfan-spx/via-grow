import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import type { MemberRole, SessionUser } from './env';

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, cookies, locals, redirect } = context;
  const db = env.DB;

  const cookieName = env.AUTH_COOKIE_NAME || 'session_token';
  const sessionToken = cookies.get(cookieName)?.value;

  locals.user = null;

  // 1. Validasi Sesi Lintas Subdomain (Production / Staging)
  if (sessionToken) {
    try {
      const authApiUrl = env.AUTH_API_URL || 'https://domainkamu.com';
      const res = await fetch(authApiUrl, {
        headers: {
          Cookie: `${cookieName}=${sessionToken}`,
          Accept: 'application/json',
        },
      });

      if (res.ok) {
        locals.user = (await res.json()) as SessionUser;
      }
    } catch (err) {
      console.error('Gagal memverifikasi sesi SSO:', err);
    }
  }

  // 2. Bypass SSO saat mode Development (npm run dev)
  if (!locals.user && import.meta.env.DEV) {
    locals.user = {
      id: 'dev-user-001',
      name: 'Developer Owner',
      email: 'dev@viagrow.local',
      phone: '081234567890',
      avatar_url: null,
    };
  }

  // 3. Sinkronisasi profil user ke tabel `users` D1 (Upsert)
  if (locals.user) {
    await db
      .prepare(
        `INSERT INTO users (id, name, email, phone, avatar_url, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, CURRENT_TIMESTAMP)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           email = excluded.email,
           phone = COALESCE(excluded.phone, users.phone),
           avatar_url = excluded.avatar_url,
           updated_at = CURRENT_TIMESTAMP`
      )
      .bind(
        locals.user.id,
        locals.user.name,
        locals.user.email,
        locals.user.phone ?? null,
        locals.user.avatar_url ?? null
      )
      .run();
  }

  // 4. Proteksi Rute Aplikasi (/app/*)
  if (url.pathname.startsWith('/app')) {
    if (!locals.user) {
      const loginUrl = env.AUTH_LOGIN_URL || 'https://domainkamu.com';
      const returnTo = encodeURIComponent(url.href);
      return redirect(`${loginUrl}?redirect=${returnTo}`);
    }

    // 5. Cek Keanggotaan Tenant jika berada di rute /app/[tenantId]/...
    const match = url.pathname.match(/^\/app\/([^/]+)/);
    const tenantId = match?.[1];

    if (tenantId) {
      const member = await db
        .prepare(
          `SELECT id, tenant_id, display_name
           FROM tenant_members
           WHERE tenant_id = ?1 AND user_id = ?2 AND status = 'CLAIMED'`
        )
        .bind(tenantId, locals.user.id)
        .first<{ id: string; tenant_id: string; display_name: string }>();

      if (!member) {
        return redirect('/app');
      }

      const rolesResult = await db
        .prepare(`SELECT role FROM tenant_member_roles WHERE tenant_member_id = ?1`)
        .bind(member.id)
        .all<{ role: MemberRole }>();

      locals.tenantMember = {
        id: member.id,
        tenant_id: member.tenant_id,
        display_name: member.display_name,
        roles: rolesResult.results.map((r) => r.role),
      };
    }
  }

  return next();
});
