import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro:schema';
import { env } from 'cloudflare:workers';
import { requireTenantOwner } from './utils';

export const distributionActions = {
  createProfitDistribution: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      branchId: z.string().optional(),
      periodStart: z.string().min(1, 'Tanggal mulai wajib diisi'),
      periodEnd: z.string().min(1, 'Tanggal akhir wajib diisi'),
      retainedEarnings: z.coerce.number().int().min(0).default(0),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);
      const db = env.DB;

      const targetBranchId = input.branchId || null;

      // 1. Cari skema bagi hasil aktif yang sesuai lingkup (Global atau Cabang)
      const activeScheme = targetBranchId
        ? await db
            .prepare(
              `SELECT id FROM profit_share_schemes
               WHERE tenant_id = ?1 AND branch_id = ?2 AND is_active = 1
               ORDER BY created_at DESC LIMIT 1`
            )
            .bind(input.tenantId, targetBranchId)
            .first<{ id: string }>()
        : await db
            .prepare(
              `SELECT id FROM profit_share_schemes
               WHERE tenant_id = ?1 AND branch_id IS NULL AND is_active = 1
               ORDER BY created_at DESC LIMIT 1`
            )
            .bind(input.tenantId)
            .first<{ id: string }>();

      if (!activeScheme) {
        throw new ActionError({
          code: 'PRECONDITION_FAILED',
          message: 'Belum ada skema bagi hasil 100% yang aktif untuk lingkup ini. Atur dulu di menu Modal & Bagi Hasil.',
        });
      }

      // 2. Hitung laba bersih dari tabel transactions pada rentang tanggal tersebut
      const profitRow = targetBranchId
        ? await db
            .prepare(
              `SELECT
                 COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END), 0) -
                 COALESCE(SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END), 0) AS net_profit
               FROM transactions
               WHERE tenant_id = ?1 AND branch_id = ?2
                 AND transaction_date >= ?3 AND transaction_date <= ?4`
            )
            .bind(input.tenantId, targetBranchId, input.periodStart, input.periodEnd)
            .first<{ net_profit: number }>()
        : await db
            .prepare(
              `SELECT
                 COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END), 0) -
                 COALESCE(SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END), 0) AS net_profit
               FROM transactions
               WHERE tenant_id = ?1
                 AND transaction_date >= ?2 AND transaction_date <= ?3`
            )
            .bind(input.tenantId, input.periodStart, input.periodEnd)
            .first<{ net_profit: number }>();

      const netProfit = profitRow?.net_profit ?? 0;

      if (netProfit <= 0) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Tidak ada keuntungan bersih positif pada periode yang dipilih.',
        });
      }

      if (input.retainedEarnings >= netProfit) {
        throw new ActionError({
          code: 'BAD_REQUEST',
          message: 'Kas ditahan tidak boleh melebihi atau sama dengan laba bersih.',
        });
      }

      const distributableProfit = netProfit - input.retainedEarnings;

      // 3. Ambil semua rincian alokasi 100% dari skema aktif
      const allocationsResult = await db
        .prepare(
          `SELECT id, tenant_member_id, as_role, percentage_bps
           FROM profit_share_allocations
           WHERE scheme_id = ?1`
        )
        .bind(activeScheme.id)
        .all<{
          id: string;
          tenant_member_id: string;
          as_role: string;
          percentage_bps: number;
        }>();

      if (allocationsResult.results.length === 0) {
        throw new ActionError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Data alokasi pada skema aktif kosong.',
        });
      }

      const distributionId = crypto.randomUUID();

      // 4. Simpan header & rincian dividen dalam satu batch atomik
      await db.batch([
        db
          .prepare(
            `INSERT INTO profit_distributions (
               id, tenant_id, branch_id, scheme_id, period_start, period_end,
               net_profit, retained_earnings, distributable_profit, status
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'FINALIZED')`
          )
          .bind(
            distributionId,
            input.tenantId,
            targetBranchId,
            activeScheme.id,
            input.periodStart,
            input.periodEnd,
            netProfit,
            input.retainedEarnings,
            distributableProfit
          ),

        ...allocationsResult.results.map((alloc) => {
          const shareAmount = Math.floor((distributableProfit * alloc.percentage_bps) / 10000);
          return db
            .prepare(
              `INSERT INTO profit_distribution_items (
                 id, profit_distribution_id, allocation_id, tenant_member_id,
                 as_role, percentage_bps_snapshot, amount, is_paid
               ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)`
            )
            .bind(
              crypto.randomUUID(),
              distributionId,
              alloc.id,
              alloc.tenant_member_id,
              alloc.as_role,
              alloc.percentage_bps,
              shareAmount
            );
        }),
      ]);

      return { distributionId };
    },
  }),

  markDistributionItemPaid: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      itemId: z.string().min(1),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      await env.DB
        .prepare(
          `UPDATE profit_distribution_items
           SET is_paid = 1, paid_at = CURRENT_TIMESTAMP
           WHERE id = ?1`
        )
        .bind(input.itemId)
        .run();

      return { paid: true };
    },
  }),
};
