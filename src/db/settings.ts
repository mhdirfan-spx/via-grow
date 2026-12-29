// src/db/settings.ts
export async function createCategory(
  db: D1Database,
  params: { businessId: string; name: string; type: 'INCOME' | 'EXPENSE' }
) {
  await db
    .prepare(`INSERT INTO transaction_categories (id, business_id, name, type) VALUES (?, ?, ?, ?)`)
    .bind(crypto.randomUUID(), params.businessId, params.name, params.type)
    .run();
}

export async function deleteCategory(db: D1Database, params: { id: string; businessId: string }) {
  await db
    .prepare(`DELETE FROM transaction_categories WHERE id = ? AND business_id = ?`)
    .bind(params.id, params.businessId)
    .run();
}
