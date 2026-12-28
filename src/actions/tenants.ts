import { defineAction } from 'astro:actions';
import { z } from 'astro:schema';
import { env } from 'cloudflare:workers';
import { requireTenantOwner, requireUser } from './utils';

export const tenantActions = {
  createTenant: defineAction({
    accept: 'form',
    input: z.object({
      name: z.string().min(2, 'Nama bisnis minimal 2 karakter').max(100),
      initialBranchName: z.string().min(1, 'Nama cabang wajib diisi').max(100).default('Pusat'),
    }),
    handler: async (input, context) => {
      const user = requireUser(context);

      const db = env.DB;
      const tenantId = crypto.randomUUID();
      const branchId = crypto.randomUUID();
      const memberId = crypto.randomUUID();
      const roleId = crypto.randomUUID();

      const defaultCategories = [
        { name: 'Penjualan', type: 'INCOME' },
        { name: 'Pemasukan Lainnya', type: 'INCOME' },
        { name: 'Bahan Baku / Stok', type: 'EXPENSE' },
        { name: 'Gaji & Operasional', type: 'EXPENSE' },
        { name: 'Sewa & Utilitas', type: 'EXPENSE' },
      ];

      await db.batch([
        db
          .prepare(
            `INSERT INTO tenants (id, owner_user_id, name, currency, profit_sharing_mode)
             VALUES (?1, ?2, ?3, 'IDR', 'TENANT_WIDE')`
          )
          .bind(tenantId, user.id, input.name),

        db
          .prepare(`INSERT INTO branches (id, tenant_id, name) VALUES (?1, ?2, ?3)`)
          .bind(branchId, tenantId, input.initialBranchName),

        db
          .prepare(
            `INSERT INTO tenant_members (id, tenant_id, user_id, display_name, status, claimed_at)
             VALUES (?1, ?2, ?3, ?4, 'CLAIMED', CURRENT_TIMESTAMP)`
          )
          .bind(memberId, tenantId, user.id, user.name),

        db
          .prepare(`INSERT INTO tenant_member_roles (id, tenant_member_id, role) VALUES (?1, ?2, 'OWNER')`)
          .bind(roleId, memberId),

        ...defaultCategories.map((cat) =>
          db
            .prepare(
              `INSERT INTO transaction_categories (id, tenant_id, name, type)
               VALUES (?1, ?2, ?3, ?4)`
            )
            .bind(crypto.randomUUID(), tenantId, cat.name, cat.type)
        ),
      ]);

      return { tenantId };
    },
  }),

  updateTenantSettings: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      name: z.string().min(2, 'Nama bisnis minimal 2 karakter').max(100),
      profitSharingMode: z.enum(['TENANT_WIDE', 'PER_BRANCH']),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      await env.DB
        .prepare(
          `UPDATE tenants
           SET name = ?1, profit_sharing_mode = ?2, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?3`
        )
        .bind(input.name, input.profitSharingMode, input.tenantId)
        .run();

      return { updated: true };
    },
  }),

  createTransactionCategory: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      name: z.string().min(2, 'Nama kategori minimal 2 karakter').max(60),
      type: z.enum(['INCOME', 'EXPENSE']),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      const categoryId = crypto.randomUUID();
      await env.DB
        .prepare(
          `INSERT INTO transaction_categories (id, tenant_id, name, type)
           VALUES (?1, ?2, ?3, ?4)`
        )
        .bind(categoryId, input.tenantId, input.name, input.type)
        .run();

      return { categoryId };
    },
  }),

  deleteTransactionCategory: defineAction({
    accept: 'form',
    input: z.object({
      tenantId: z.string().min(1),
      categoryId: z.string().min(1),
    }),
    handler: async (input, context) => {
      requireTenantOwner(context, input.tenantId);

      await env.DB
        .prepare(`DELETE FROM transaction_categories WHERE id = ?1 AND tenant_id = ?2`)
        .bind(input.categoryId, input.tenantId)
        .run();

      return { deleted: true };
    },
  }),
};
