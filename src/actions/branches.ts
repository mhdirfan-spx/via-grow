import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro:schema';
import { env } from 'cloudflare:workers';
import { requireTenantOwner } from './utils';

export const branchActions = {
  createBranch: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      name: z.string().min(2, 'Nama cabang minimal 2 karakter').max(100),
      locationNote: z.string().optional(),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      const branchId = crypto.randomUUID();
      const tags = input.locationNote ? JSON.stringify({ lokasi: input.locationNote }) : null;

      await env.DB
        .prepare(`INSERT INTO branches (id, tenant_id, name, tags) VALUES (?1, ?2, ?3, ?4)`)
        .bind(branchId, input.tenantId, input.name, tags)
        .run();

      return { branchId };
    },
  }),

  assignBranchOperator: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      branchId: z.string().min(1),
      memberId: z.string().min(1),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);
      const db = env.DB;

      // Pastikan anggota benar-benar memiliki peran OPERATOR
      const hasRole = await db
        .prepare(
          `SELECT id FROM tenant_member_roles
           WHERE tenant_member_id = ?1 AND role = 'OPERATOR'`
        )
        .bind(input.memberId)
        .first();

      if (!hasRole) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Anggota yang dipilih belum memiliki peran OPERATOR.',
        });
      }

      await db
        .prepare(
          `INSERT INTO branch_operators (id, branch_id, tenant_member_id)
           VALUES (?1, ?2, ?3)
           ON CONFLICT(branch_id, tenant_member_id) DO NOTHING`
        )
        .bind(crypto.randomUUID(), input.branchId, input.memberId)
        .run();

      return { assigned: true };
    },
  }),

  removeBranchOperator: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      branchId: z.string().min(1),
      memberId: z.string().min(1),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      await env.DB
        .prepare(
          `DELETE FROM branch_operators
           WHERE branch_id = ?1 AND tenant_member_id = ?2`
        )
        .bind(input.branchId, input.memberId)
        .run();

      return { removed: true };
    },
  }),
};
