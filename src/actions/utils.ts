import { ActionError, type ActionAPIContext } from 'astro:actions';

export function requireUser(context: ActionAPIContext) {
  const user = context.locals.user;
  if (!user) {
    throw new ActionError({
      code: 'UNAUTHORIZED',
      message: 'Silakan login terlebih dahulu.',
    });
  }
  return user;
}

export function requireTenantOwner(context: ActionAPIContext, tenantId: string) {
  const member = context.locals.tenantMember;
  if (!member || member.tenant_id !== tenantId || !member.roles.includes('OWNER')) {
    throw new ActionError({
      code: 'FORBIDDEN',
      message: 'Hanya Owner bisnis yang memiliki izin untuk tindakan ini.',
    });
  }
  return member;
}

export function generateClaimCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'VG-';
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}
