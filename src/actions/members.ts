import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro:schema';
import { env } from 'cloudflare:workers';
import { generateClaimCode, requireTenantOwner, requireUser } from './utils';

const roleArraySchema = z.preprocess(
  (val) => (Array.isArray(val) ? val : val ? [val] : []),
  z.array(z.enum(['OWNER', 'INVESTOR', 'OPERATOR'])).min(1, 'Pilih minimal satu peran')
);

export const memberActions = {
  claimMember: defineAction({
    accept: 'form',
    input: z.object({
      claimCode: z.string().trim().min(4, 'Kode undangan tidak valid'),
    }),
    handler: async (input, context) => {
      const user = requireUser(context);
      const db = env.DB;

      const targetMember = await db
        .prepare(
          `SELECT id, tenant_id
           FROM tenant_members
           WHERE claim_code = ?1 AND status = 'UNCLAIMED'`
        )
        .bind(input.claimCode.toUpperCase())
        .first<{ id: string; tenant_id: string }>();

      if (!targetMember) {
        throw new ActionError({
          code: 'NOT_FOUND',
          message: 'Kode undangan tidak ditemukan atau sudah pernah diklaim.',
        });
      }

      const existingMember = await db
        .prepare(
          `SELECT id FROM tenant_members
           WHERE tenant_id = ?1 AND user_id = ?2 AND status = 'CLAIMED'`
        )
        .bind(targetMember.tenant_id, user.id)
        .first();

      if (existingMember) {
        throw new ActionError({
          code: 'CONFLICT',
          message: 'Akun Anda sudah terdaftar sebagai anggota di bisnis ini.',
        });
      }

      await db
        .prepare(
          `UPDATE tenant_members
           SET user_id = ?1,
               status = 'CLAIMED',
               claim_code = NULL,
               claimed_at = CURRENT_TIMESTAMP,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?2`
        )
        .bind(user.id, targetMember.id)
        .run();

      return { tenantId: targetMember.tenant_id };
    },
  }),

  createUnclaimedMember: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      displayName: z.string().min(2, 'Nama minimal 2 karakter').max(100),
      contactHint: z.string().optional(),
      roles: roleArraySchema,
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      const db = env.DB;
      const memberId = crypto.randomUUID();
      const claimCode = generateClaimCode();

      await db.batch([
        db
          .prepare(
            `INSERT INTO tenant_members (id, tenant_id, user_id, display_name, contact_hint, status, claim_code)
             VALUES (?1, ?2, NULL, ?3, ?4, 'UNCLAIMED', ?5)`
          )
          .bind(memberId, input.tenantId, input.displayName, input.contactHint || null, claimCode),

        ...input.roles.map((role) =>
          db
            .prepare(`INSERT INTO tenant_member_roles (id, tenant_member_id, role) VALUES (?1, ?2, ?3)`)
            .bind(crypto.randomUUID(), memberId, role)
        ),
      ]);

      return { memberId, claimCode };
    },
  }),

  regenerateClaimCode: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      memberId: z.string().min(1),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      const newCode = generateClaimCode();
      await env.DB
        .prepare(
          `UPDATE tenant_members
           SET claim_code = ?1, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?2 AND tenant_id = ?3 AND status = 'UNCLAIMED'`
        )
        .bind(newCode, input.memberId, input.tenantId)
        .run();

      return { newCode };
    },
  }),

  updateMemberRoles: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      memberId: z.string().min(1),
      roles: roleArraySchema,
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      const db = env.DB;
      await db.batch([
        db.prepare(`DELETE FROM tenant_member_roles WHERE tenant_member_id = ?1`).bind(input.memberId),
        ...input.roles.map((role) =>
          db
            .prepare(`INSERT INTO tenant_member_roles (id, tenant_member_id, role) VALUES (?1, ?2, ?3)`)
            .bind(crypto.randomUUID(), input.memberId, role)
        ),
      ]);

      return { updated: true };
    },
  }),
};
