import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro:schema';
import { env } from 'cloudflare:workers';
import { requireTenantOwner } from './utils';

export const capitalActions = {
  addInvestment: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      memberId: z.string().min(1, 'Investor wajib dipilih'),
      branchId: z.string().optional(),
      capitalAmount: z.coerce.number().int().positive('Nominal modal harus lebih dari 0'),
      investedAt: z.string().min(1, 'Tanggal setor wajib diisi'),
      note: z.string().optional(),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);
      const db = env.DB;

      const isInvestor = await db
        .prepare(
          `SELECT id FROM tenant_member_roles
           WHERE tenant_member_id = ?1 AND role = 'INVESTOR'`
        )
        .bind(input.memberId)
        .first();

      if (!isInvestor) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Anggota yang dipilih belum memiliki peran INVESTOR.',
        });
      }

      const tagsJson = input.note ? JSON.stringify({ catatan: input.note }) : null;
      const investmentId = crypto.randomUUID();

      await db
        .prepare(
          `INSERT INTO investments (
             id, tenant_id, branch_id, tenant_member_id, capital_amount, invested_at, status, tags
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'ACTIVE', ?7)`
        )
        .bind(
          investmentId,
          input.tenantId,
          input.branchId || null,
          input.memberId,
          input.capitalAmount,
          input.investedAt,
          tagsJson
        )
        .run();

      return { investmentId };
    },
  }),

  saveProfitScheme: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      schemeName: z.string().min(2, 'Nama skema wajib diisi'),
      branchId: z.string().optional(),
      allocationsJson: z.string().min(2),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);
      const db = env.DB;

      let parsedAllocations: {
        memberId: string;
        asRole: 'OWNER' | 'INVESTOR' | 'OPERATOR';
        percentage: number;
      }[] = [];

      try {
        parsedAllocations = JSON.parse(input.allocationsJson);
      } catch {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Format alokasi pembagian hasil tidak valid.',
        });
      }

      const validItems = parsedAllocations
        .filter((item) => item.memberId && item.percentage > 0)
        .map((item) => ({
          ...item,
          bps: Math.round(item.percentage * 100), // 25.5% -> 2550 bps
        }));

      const totalBps = validItems.reduce((sum, item) => sum + item.bps, 0);

      if (totalBps !== 10000) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: `Total pembagian hasil harus tepat 100% (saat ini: ${(totalBps / 100).toFixed(2)}%).`,
        });
      }

      const schemeId = crypto.randomUUID();
      const targetBranchId = input.branchId || null;

      // Nonaktifkan skema lama pada cakupan yang sama (Global atau Cabang tertentu)
      const deactivateStmt = targetBranchId
        ? db
            .prepare(
              `UPDATE profit_share_schemes
               SET is_active = 0, updated_at = CURRENT_TIMESTAMP
               WHERE tenant_id = ?1 AND branch_id = ?2`
            )
            .bind(input.tenantId, targetBranchId)
        : db
            .prepare(
              `UPDATE profit_share_schemes
               SET is_active = 0, updated_at = CURRENT_TIMESTAMP
               WHERE tenant_id = ?1 AND branch_id IS NULL`
            )
            .bind(input.tenantId);

      await db.batch([
        deactivateStmt,
        db
          .prepare(
            `INSERT INTO profit_share_schemes (id, tenant_id, branch_id, name, is_active)
             VALUES (?1, ?2, ?3, ?4, 1)`
          )
          .bind(schemeId, input.tenantId, targetBranchId, input.schemeName),

        ...validItems.map((item) =>
          db
            .prepare(
              `INSERT INTO profit_share_allocations (id, scheme_id, tenant_member_id, as_role, percentage_bps)
               VALUES (?1, ?2, ?3, ?4, ?5)`
            )
            .bind(crypto.randomUUID(), schemeId, item.memberId, item.asRole, item.bps)
        ),
      ]);

      return { schemeId };
    },
  }),
};
