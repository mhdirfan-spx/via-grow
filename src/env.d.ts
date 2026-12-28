/// <reference types="astro/client" />

export type MemberRole = 'OWNER' | 'INVESTOR' | 'OPERATOR';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  avatar_url?: string | null;
}

export interface TenantMemberContext {
  id: string;
  tenant_id: string;
  display_name: string;
  roles: MemberRole[];
}

declare global {
  namespace App {
    interface Locals {
      user: SessionUser | null;
      tenantMember?: TenantMemberContext;
    }
  }
}

export {};
