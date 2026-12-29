// src/db/management.ts
export interface BranchRow {
  id: string;
  name: string;
  is_active: number;
  created_at: string;
}

export interface MemberRow {
  id: string;
  user_id: string | null;
  display_name: string;
  role: 'OWNER' | 'INVESTOR' | 'OPERATOR';
  status: 'UNCLAIMED' | 'CLAIMED' | 'ARCHIVED';
  claim_code: string | null;
  net_capital: number;
  tags: string | null;
}

// --- BRANCHES ---
export async function getBusinessBranches(db: D1Database, businessId: string): Promise<BranchRow[]> {
  const { results } = await db
    .prepare(`SELECT id, name, is_active, created_at FROM branches WHERE business_id = ? ORDER BY created_at ASC`)
    .bind(businessId)
    .all<BranchRow>();
  return results;
}

export async function createBranch(db: D1Database, params: { businessId: string; name: string }) {
  await db
    .prepare(`INSERT INTO branches (id, business_id, name, is_active) VALUES (?, ?, ?, 1)`)
    .bind(crypto.randomUUID(), params.businessId, params.name)
    .run();
}

export async function toggleBranchActive(db: D1Database, params: { id: string; businessId: string; isActive: number }) {
  await db
    .prepare(`UPDATE branches SET is_active = ? WHERE id = ? AND business_id = ?`)
    .bind(params.isActive, params.id, params.businessId)
    .run();
}

// --- MEMBERS (INVESTOR & OPERATOR) ---
export async function getBusinessMembersWithCapital(db: D1Database, businessId: string): Promise<MemberRow[]> {
  const { results } = await db
    .prepare(`
      SELECT
        bm.id, bm.user_id, bm.display_name, bm.role, bm.status, bm.claim_code, bm.tags,
        COALESCE(SUM(CASE WHEN t.type = 'CAPITAL_IN' THEN t.amount WHEN t.type = 'CAPITAL_OUT' THEN -t.amount ELSE 0 END), 0) AS net_capital
      FROM business_members bm
      LEFT JOIN transactions t ON t.member_id = bm.id AND t.business_id = bm.business_id
      WHERE bm.business_id = ? AND bm.status != 'ARCHIVED'
      GROUP BY bm.id
      ORDER BY CASE bm.role WHEN 'OWNER' THEN 1 WHEN 'INVESTOR' THEN 2 ELSE 3 END, bm.created_at ASC
    `)
    .bind(businessId)
    .all<MemberRow>();
  return results;
}

export async function createUnclaimedMember(
  db: D1Database,
  params: {
    businessId: string;
    displayName: string;
    role: 'INVESTOR' | 'OPERATOR';
    contactHint?: string;
  }
) {
  // Buat kode klaim singkat 8 karakter yang mudah dibagikan (misal: VG-A1B2C3)
  const randomPart = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  const claimCode = `VG-${randomPart}`;
  const tags = params.contactHint ? JSON.stringify({ contact_hint: params.contactHint }) : null;

  await db
    .prepare(
      `INSERT INTO business_members (id, business_id, display_name, role, status, claim_code, tags)
       VALUES (?, ?, ?, ?, 'UNCLAIMED', ?, ?)`
    )
    .bind(crypto.randomUUID(), params.businessId, params.displayName, params.role, claimCode, tags)
    .run();
}

export async function archiveMember(db: D1Database, params: { id: string; businessId: string }) {
  await db
    .prepare(`UPDATE business_members SET status = 'ARCHIVED' WHERE id = ? AND business_id = ? AND role != 'OWNER'`)
    .bind(params.id, params.businessId)
    .run();
}
