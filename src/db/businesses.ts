export interface Business {
  id: string;
  name: string;
  currency: string;
  created_at: string;
}

export async function getUserBusinesses(db: D1Database, userId: string): Promise<Business[]> {
  const { results } = await db
    .prepare(`SELECT id, name, currency, created_at FROM businesses WHERE owner_user_id = ? ORDER BY created_at DESC`)
    .bind(userId)
    .all<Business>();
  return results;
}

export async function createBusinessWithDefaults(
  db: D1Database,
  params: { ownerUserId: string; ownerName: string; name: string; currency: string }
) {
  const businessId = crypto.randomUUID();
  const branchId = crypto.randomUUID();
  const memberId = crypto.randomUUID();

  await db.batch([
    db.prepare(`INSERT INTO businesses (id, owner_user_id, name, currency) VALUES (?, ?, ?, ?)`)
      .bind(businessId, params.ownerUserId, params.name, params.currency),
    db.prepare(`INSERT INTO branches (id, business_id, name) VALUES (?, ?, 'Pusat')`)
      .bind(branchId, businessId),
    db.prepare(
      `INSERT INTO business_members (id, business_id, user_id, display_name, role, status, claimed_at)
       VALUES (?, ?, ?, ?, 'OWNER', 'CLAIMED', CURRENT_TIMESTAMP)`
    ).bind(memberId, businessId, params.ownerUserId, params.ownerName),
    db.prepare(`INSERT INTO transaction_categories (id, business_id, name, type) VALUES (?, ?, 'Penjualan', 'INCOME')`)
      .bind(crypto.randomUUID(), businessId),
    db.prepare(`INSERT INTO transaction_categories (id, business_id, name, type) VALUES (?, ?, 'Operasional', 'EXPENSE')`)
      .bind(crypto.randomUUID(), businessId),
    db.prepare(`INSERT INTO transaction_categories (id, business_id, name, type) VALUES (?, ?, 'Bahan Baku', 'EXPENSE')`)
      .bind(crypto.randomUUID(), businessId),
  ]);

  return businessId;
}

export async function updateBusinessName(
  db: D1Database,
  params: { id: string; ownerUserId: string; name: string }
) {
  await db
    .prepare(`UPDATE businesses SET name = ? WHERE id = ? AND owner_user_id = ?`)
    .bind(params.name, params.id, params.ownerUserId)
    .run();
}

export async function deleteBusiness(db: D1Database, params: { id: string; ownerUserId: string }) {
  await db
    .prepare(`DELETE FROM businesses WHERE id = ? AND owner_user_id = ?`)
    .bind(params.id, params.ownerUserId)
    .run();
}
