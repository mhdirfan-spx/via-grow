// src/db/profit-sharing.ts
export interface RoleShareConfig {
  owner_pct: number;
  investor_pct: number;
  operator_pct: number;
}

export interface MemberPayoutItem {
  member_id: string;
  display_name: string;
  role: 'OWNER' | 'INVESTOR' | 'OPERATOR';
  basis_label: string; // Keterangan dasar perhitungan (misal: "Modal 60%" atau "Laba Transaksi Rp 2jt")
  amount: number;
}

export async function getRoleShareConfig(db: D1Database, businessId: string): Promise<RoleShareConfig> {
  const row = await db
    .prepare(`SELECT tags FROM businesses WHERE id = ?`)
    .bind(businessId)
    .first<{ tags: string | null }>();

  const defaults: RoleShareConfig = { owner_pct: 100, investor_pct: 0, operator_pct: 0 };
  if (!row?.tags) return defaults;

  try {
    const parsed = JSON.parse(row.tags);
    const rs = parsed.role_shares;
    if (!rs) return defaults;
    return {
      owner_pct: Number(rs.owner_pct) || 0,
      investor_pct: Number(rs.investor_pct) || 0,
      operator_pct: Number(rs.operator_pct) || 0,
    };
  } catch {
    return defaults;
  }
}

export async function saveRoleShareConfig(
  db: D1Database,
  businessId: string,
  config: RoleShareConfig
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

  const updated = JSON.stringify({ ...current, role_shares: config });
  await db
    .prepare(`UPDATE businesses SET tags = ? WHERE id = ?`)
    .bind(updated, businessId)
    .run();
}

export async function calculateRoleBasedProfitSharing(
  db: D1Database,
  params: {
    businessId: string;
    startDate?: string;
    endDate?: string;
    branchId?: string;
    config: RoleShareConfig;
  }
) {
  // 1. Filter transaksi operasional (INCOME & EXPENSE) sesuai periode & cabang
  const txConds = ['business_id = ?'];
  const txParams: (string | number)[] = [params.businessId];

  if (params.startDate) {
    txConds.push('transaction_date >= ?');
    txParams.push(params.startDate);
  }
  if (params.endDate) {
    txConds.push('transaction_date <= ?');
    txParams.push(params.endDate);
  }
  if (params.branchId) {
    txConds.push('branch_id = ?');
    txParams.push(params.branchId);
  }

  const txWhere = txConds.join(' AND ');

  // 2. Filter modal investor (jika cabang dipilih, hitung modal yang dialokasikan ke cabang itu)
  const capConds = [`business_id = ?`, `type IN ('CAPITAL_IN', 'CAPITAL_OUT')`];
  const capParams: (string | number)[] = [params.businessId];
  if (params.branchId) {
    capConds.push('branch_id = ?');
    capParams.push(params.branchId);
  }

  const [membersRes, opSummary, opByMemberRes, capByMemberRes] = await Promise.all([
    db.prepare(`SELECT id, display_name, role FROM business_members WHERE business_id = ? AND status != 'ARCHIVED'`)
      .bind(params.businessId)
      .all<{ id: string; display_name: string; role: 'OWNER' | 'INVESTOR' | 'OPERATOR' }>(),
    db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END), 0) AS total_expense
      FROM transactions
      WHERE ${txWhere}
    `)
      .bind(...txParams)
      .first<{ total_income: number; total_expense: number }>(),
    db.prepare(`
      SELECT
        member_id,
        COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount WHEN type = 'EXPENSE' THEN -amount ELSE 0 END), 0) AS member_profit
      FROM transactions
      WHERE ${txWhere} AND member_id IS NOT NULL
      GROUP BY member_id
    `)
      .bind(...txParams)
      .all<{ member_id: string; member_profit: number }>(),
    db.prepare(`
      SELECT
        member_id,
        COALESCE(SUM(CASE WHEN type = 'CAPITAL_IN' THEN amount WHEN type = 'CAPITAL_OUT' THEN -amount ELSE 0 END), 0) AS net_capital
      FROM transactions
      WHERE ${capConds.join(' AND ')} AND member_id IS NOT NULL
      GROUP BY member_id
    `)
      .bind(...capParams)
      .all<{ member_id: string; net_capital: number }>(),
  ]);

  const totalIncome = opSummary?.total_income ?? 0;
  const totalExpense = opSummary?.total_expense ?? 0;
  const netProfit = Math.max(0, totalIncome - totalExpense);

  const ownerPool = Math.round((netProfit * params.config.owner_pct) / 100);
  const investorPool = Math.round((netProfit * params.config.investor_pct) / 100);
  const operatorPool = Math.round((netProfit * params.config.operator_pct) / 100);

  const payouts: MemberPayoutItem[] = [];

  // A. Distribusi OWNER (dibagi rata jika owner > 1)
  const owners = membersRes.results.filter((m) => m.role === 'OWNER');
  if (owners.length > 0 && ownerPool > 0) {
    const perOwner = Math.round(ownerPool / owners.length);
    for (const o of owners) {
      payouts.push({
        member_id: o.id,
        display_name: o.display_name,
        role: 'OWNER',
        basis_label: `${params.config.owner_pct}% dari total profit`,
        amount: perOwner,
      });
    }
  }

  // B. Distribusi INVESTOR (prorata sesuai saldo modal di cabang/bisnis terkait)
  const capitalMap = new Map(capByMemberRes.results.map((r) => [r.member_id, Math.max(0, r.net_capital)]));
  const investors = membersRes.results.filter((m) => m.role === 'INVESTOR');
  const totalEligibleCapital = investors.reduce((sum, inv) => sum + (capitalMap.get(inv.id) ?? 0), 0);

  for (const inv of investors) {
    const cap = capitalMap.get(inv.id) ?? 0;
    const weight = totalEligibleCapital > 0 ? cap / totalEligibleCapital : 0;
    payouts.push({
      member_id: inv.id,
      display_name: inv.display_name,
      role: 'INVESTOR',
      basis_label: `Porsi modal ${(weight * 100).toFixed(1)}% (Saldo: ${cap.toLocaleString('id-ID')})`,
      amount: Math.round(investorPool * weight),
    });
  }

  // C. Distribusi OPERATOR (berdasarkan laba bersih dari transaksi yang dicatatnya)
  const opProfitMap = new Map(opByMemberRes.results.map((r) => [r.member_id, Math.max(0, r.member_profit)]));
  const operators = membersRes.results.filter((m) => m.role === 'OPERATOR');
  const totalOperatorProfit = operators.reduce((sum, op) => sum + (opProfitMap.get(op.id) ?? 0), 0);

  for (const op of operators) {
    const myProfit = opProfitMap.get(op.id) ?? 0;
    const weight = totalOperatorProfit > 0 ? myProfit / totalOperatorProfit : 0;
    payouts.push({
      member_id: op.id,
      display_name: op.display_name,
      role: 'OPERATOR',
      basis_label: `Kontribusi transaksi ${(weight * 100).toFixed(1)}% (Laba: ${myProfit.toLocaleString('id-ID')})`,
      amount: Math.round(operatorPool * weight),
    });
  }

  return {
    totalIncome,
    totalExpense,
    netProfit: totalIncome - totalExpense,
    pools: { ownerPool, investorPool, operatorPool },
    payouts,
  };
}
