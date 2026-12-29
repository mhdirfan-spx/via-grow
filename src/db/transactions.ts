// src/db/transactions.ts
export type TransactionType = 'INCOME' | 'EXPENSE' | 'CAPITAL_IN' | 'CAPITAL_OUT';

export interface BusinessFeatures {
  enable_investors: boolean;
  enable_branches: boolean;
  enable_profit_sharing: boolean;
}

export interface TransactionRow {
  id: string;
  type: TransactionType;
  amount: number;
  transaction_date: string;
  description: string | null;
  branch_name: string | null;
  category_name: string | null;
  member_name: string | null;
}

export function parseBusinessFeatures(tagsRaw: string | null): BusinessFeatures {
  if (!tagsRaw) {
    return {
      enable_investors: false,
      enable_branches: false,
      enable_profit_sharing: false,
    };
  }
  try {
    const parsed = JSON.parse(tagsRaw);
    return {
      enable_investors: Boolean(parsed.enable_investors),
      enable_branches: Boolean(parsed.enable_branches),
      enable_profit_sharing: Boolean(parsed.enable_profit_sharing),
    };
  } catch {
    return {
      enable_investors: false,
      enable_branches: false,
      enable_profit_sharing: false,
    };
  }
}

export async function updateBusinessFeatures(
  db: D1Database,
  businessId: string,
  features: Partial<BusinessFeatures>
) {
  const row = await db
    .prepare(`SELECT tags FROM businesses WHERE id = ?`)
    .bind(businessId)
    .first<{ tags: string | null }>();

  let current: Record<string, unknown> = {};
  if (row?.tags) {
    try {
      current = JSON.parse(row.tags);
    } catch {
      current = {};
    }
  }

  const updated = JSON.stringify({ ...current, ...features });
  await db
    .prepare(`UPDATE businesses SET tags = ? WHERE id = ?`)
    .bind(updated, businessId)
    .run();
}

export async function getBusinessContext(db: D1Database, businessId: string, userId: string) {
  const businessRow = await db
    .prepare(
      `SELECT b.id, b.name, b.currency, b.tags
       FROM businesses b
       LEFT JOIN business_members bm ON bm.business_id = b.id AND bm.user_id = ?
       WHERE b.id = ? AND (b.owner_user_id = ? OR bm.id IS NOT NULL)
       LIMIT 1`
    )
    .bind(userId, businessId, userId)
    .first<{ id: string; name: string; currency: string; tags: string | null }>();

  if (!businessRow) return null;

  const features = parseBusinessFeatures(businessRow.tags);

  const [branchesRes, categoriesRes, membersRes] = await Promise.all([
    db.prepare(`SELECT id, name FROM branches WHERE business_id = ? AND is_active = 1`)
      .bind(businessId)
      .all<{ id: string; name: string }>(),
    db.prepare(`SELECT id, name, type FROM transaction_categories WHERE business_id = ?`)
      .bind(businessId)
      .all<{ id: string; name: string; type: string }>(),
    db.prepare(`SELECT id, display_name, role FROM business_members WHERE business_id = ? AND status != 'ARCHIVED'`)
      .bind(businessId)
      .all<{ id: string; display_name: string; role: 'OWNER' | 'INVESTOR' | 'OPERATOR' }>(),
  ]);

  const investors = membersRes.results.filter((m) => m.role === 'INVESTOR');

  return {
    business: {
      id: businessRow.id,
      name: businessRow.name,
      currency: businessRow.currency,
    },
    features,
    branches: branchesRes.results,
    categories: categoriesRes.results,
    members: membersRes.results,
    investors,
  };
}

export async function getBusinessLedger(db: D1Database, businessId: string) {
  const [summaryRes, txRes] = await Promise.all([
    db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END), 0) AS total_income,
          COALESCE(SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END), 0) AS total_expense,
          COALESCE(SUM(CASE WHEN type = 'CAPITAL_IN' THEN amount ELSE 0 END), 0) AS total_capital_in,
          COALESCE(SUM(CASE WHEN type = 'CAPITAL_OUT' THEN amount ELSE 0 END), 0) AS total_capital_out
        FROM transactions
        WHERE business_id = ?
      `)
      .bind(businessId)
      .first<{
        total_income: number;
        total_expense: number;
        total_capital_in: number;
        total_capital_out: number;
      }>(),
    db
      .prepare(`
        SELECT
          t.id, t.type, t.amount, t.transaction_date, t.description,
          b.name AS branch_name,
          c.name AS category_name,
          m.display_name AS member_name
        FROM transactions t
        LEFT JOIN branches b ON t.branch_id = b.id
        LEFT JOIN transaction_categories c ON t.category_id = c.id
        LEFT JOIN business_members m ON t.member_id = m.id
        WHERE t.business_id = ?
        ORDER BY t.transaction_date DESC, t.created_at DESC
        LIMIT 50
      `)
      .bind(businessId)
      .all<TransactionRow>(),
  ]);

  const s = summaryRes ?? { total_income: 0, total_expense: 0, total_capital_in: 0, total_capital_out: 0 };
  const netCapital = s.total_capital_in - s.total_capital_out;
  const cashBalance = s.total_income + netCapital - s.total_expense;

  return {
    summary: { ...s, netCapital, cashBalance },
    transactions: txRes.results,
  };
}

export async function createTransaction(
  db: D1Database,
  params: {
    businessId: string;
    branchId: string;
    categoryId: string | null;
    memberId: string | null;
    type: TransactionType;
    amount: number;
    transactionDate: string;
    description: string | null;
  }
) {
  await db
    .prepare(
      `INSERT INTO transactions (id, business_id, branch_id, category_id, member_id, type, amount, transaction_date, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      params.businessId,
      params.branchId,
      params.categoryId,
      params.memberId,
      params.type,
      Math.round(params.amount),
      params.transactionDate,
      params.description
    )
    .run();
}

export async function deleteTransaction(db: D1Database, params: { id: string; businessId: string }) {
  await db
    .prepare(`DELETE FROM transactions WHERE id = ? AND business_id = ?`)
    .bind(params.id, params.businessId)
    .run();
}

export interface TransactionFilter {
  businessId: string;
  startDate?: string;
  endDate?: string;
  type?: TransactionType | '';
  branchId?: string;
  categoryId?: string;
}

export async function getFilteredTransactions(db: D1Database, filter: TransactionFilter) {
  const conditions: string[] = ['t.business_id = ?'];
  const params: (string | number)[] = [filter.businessId];

  if (filter.startDate) {
    conditions.push('t.transaction_date >= ?');
    params.push(filter.startDate);
  }
  if (filter.endDate) {
    conditions.push('t.transaction_date <= ?');
    params.push(filter.endDate);
  }
  if (filter.type) {
    conditions.push('t.type = ?');
    params.push(filter.type);
  }
  if (filter.branchId) {
    conditions.push('t.branch_id = ?');
    params.push(filter.branchId);
  }
  if (filter.categoryId) {
    conditions.push('t.category_id = ?');
    params.push(filter.categoryId);
  }

  const whereClause = conditions.join(' AND ');

  const [summaryRes, rowsRes] = await Promise.all([
    db
      .prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN t.type = 'INCOME' THEN t.amount ELSE 0 END), 0) AS total_income,
          COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0 END), 0) AS total_expense,
          COALESCE(SUM(CASE WHEN t.type = 'CAPITAL_IN' THEN t.amount ELSE 0 END), 0) AS total_capital_in,
          COALESCE(SUM(CASE WHEN t.type = 'CAPITAL_OUT' THEN t.amount ELSE 0 END), 0) AS total_capital_out
        FROM transactions t
        WHERE ${whereClause}
      `)
      .bind(...params)
      .first<{
        total_income: number;
        total_expense: number;
        total_capital_in: number;
        total_capital_out: number;
      }>(),
    db
      .prepare(`
        SELECT
          t.id, t.type, t.amount, t.transaction_date, t.description,
          b.name AS branch_name,
          c.name AS category_name,
          m.display_name AS member_name
        FROM transactions t
        LEFT JOIN branches b ON t.branch_id = b.id
        LEFT JOIN transaction_categories c ON t.category_id = c.id
        LEFT JOIN business_members m ON t.member_id = m.id
        WHERE ${whereClause}
        ORDER BY t.transaction_date DESC, t.created_at DESC
        LIMIT 200
      `)
      .bind(...params)
      .all<TransactionRow>(),
  ]);

  const s = summaryRes ?? { total_income: 0, total_expense: 0, total_capital_in: 0, total_capital_out: 0 };

  return {
    summary: {
      ...s,
      netCashFlow: s.total_income - s.total_expense,
    },
    transactions: rowsRes.results,
  };
}
