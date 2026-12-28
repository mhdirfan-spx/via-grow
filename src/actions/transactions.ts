import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro:schema';
import { env } from 'cloudflare:workers';

export const transactionActions = {
  createTransaction: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      branchId: z.string().min(1, 'Cabang wajib dipilih'),
      categoryId: z.string().optional(),
      type: z.enum(['INCOME', 'EXPENSE']),
      amount: z.coerce.number().int().positive('Nominal harus lebih dari 0'),
      transactionDate: z.string().min(1, 'Tanggal transaksi wajib diisi'),
      description: z.string().optional(),
      paymentMethod: z.string().optional(),
      referenceNote: z.string().optional(),
    }),
    handler: async (input, context) => {
      const member = context.locals.tenantMember;
      if (!member || member.tenant_id !== input.tenantId) {
        throw new ActionError({
          code: 'FORBIDDEN',
          message: 'Akses ke bisnis ini ditolak.',
        });
      }

      const isOwner = member.roles.includes('OWNER');
      const isOperator = member.roles.includes('OPERATOR');

      if (!isOwner && !isOperator) {
        throw new ActionError({
          code: 'FORBIDDEN',
          message: 'Anda tidak memiliki izin mencatat transaksi.',
        });
      }

      const db = env.DB;

      // Jika bukan Owner, pastikan Operator ditugaskan di cabang tersebut
      if (!isOwner) {
        const assigned = await db
          .prepare(
            `SELECT id FROM branch_operators
             WHERE branch_id = ?1 AND tenant_member_id = ?2`
          )
          .bind(input.branchId, member.id)
          .first();

        if (!assigned) {
          throw new ActionError({
            code: 'FORBIDDEN',
            message: 'Anda tidak ditugaskan sebagai operator di cabang ini.',
          });
        }
      }

      // Simpan atribut fleksibel ke kolom `tags` sebagai JSON
      const tagsObj: Record<string, string> = {};
      if (input.paymentMethod) tagsObj.metode = input.paymentMethod;
      if (input.referenceNote) tagsObj.referensi = input.referenceNote;
      const tagsJson = Object.keys(tagsObj).length > 0 ? JSON.stringify(tagsObj) : null;

      const txId = crypto.randomUUID();

      await db
        .prepare(
          `INSERT INTO transactions (
             id, tenant_id, branch_id, category_id, created_by_member_id,
             type, amount, transaction_date, description, tags
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
        )
        .bind(
          txId,
          input.tenantId,
          input.branchId,
          input.categoryId || null,
          member.id,
          input.type,
          input.amount,
          input.transactionDate,
          input.description || null,
          tagsJson
        )
        .run();

      return { txId };
    },
  }),
};
