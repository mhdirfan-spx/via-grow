CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT UNIQUE,
    avatar_url TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tenants (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    currency TEXT DEFAULT 'IDR',
    profit_sharing_mode TEXT DEFAULT 'TENANT_WIDE' CHECK(profit_sharing_mode IN ('TENANT_WIDE', 'PER_BRANCH')),
    tags TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE branches (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    tags TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tenant_members (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    display_name TEXT NOT NULL,
    contact_hint TEXT,
    status TEXT DEFAULT 'UNCLAIMED' CHECK(status IN ('UNCLAIMED', 'CLAIMED', 'ARCHIVED')),
    claim_code TEXT UNIQUE,
    claimed_at TEXT,
    tags TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tenant_member_roles (
    id TEXT PRIMARY KEY,
    tenant_member_id TEXT NOT NULL REFERENCES tenant_members(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('OWNER', 'INVESTOR', 'OPERATOR')),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tenant_member_id, role)
);

CREATE TABLE branch_operators (
    id TEXT PRIMARY KEY,
    branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    tenant_member_id TEXT NOT NULL REFERENCES tenant_members(id) ON DELETE CASCADE,
    permissions TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(branch_id, tenant_member_id)
);

CREATE TABLE investments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
    tenant_member_id TEXT NOT NULL REFERENCES tenant_members(id),
    capital_amount INTEGER NOT NULL,
    invested_at TEXT NOT NULL,
    status TEXT DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'RETURNED', 'CLOSED')),
    tags TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE profit_share_schemes (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id TEXT REFERENCES branches(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE profit_share_allocations (
    id TEXT PRIMARY KEY,
    scheme_id TEXT NOT NULL REFERENCES profit_share_schemes(id) ON DELETE CASCADE,
    tenant_member_id TEXT NOT NULL REFERENCES tenant_members(id),
    as_role TEXT NOT NULL CHECK(as_role IN ('OWNER', 'INVESTOR', 'OPERATOR')),
    percentage_bps INTEGER NOT NULL, -- 10000 = 100.00%
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE profit_distributions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
    scheme_id TEXT NOT NULL REFERENCES profit_share_schemes(id),
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    net_profit INTEGER NOT NULL,
    retained_earnings INTEGER DEFAULT 0,
    distributable_profit INTEGER NOT NULL,
    status TEXT DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'FINALIZED')),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE profit_distribution_items (
    id TEXT PRIMARY KEY,
    profit_distribution_id TEXT NOT NULL REFERENCES profit_distributions(id) ON DELETE CASCADE,
    allocation_id TEXT NOT NULL REFERENCES profit_share_allocations(id),
    tenant_member_id TEXT NOT NULL REFERENCES tenant_members(id),
    as_role TEXT NOT NULL,
    percentage_bps_snapshot INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    is_paid INTEGER DEFAULT 0,
    paid_at TEXT
);

CREATE TABLE transaction_categories (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('INCOME', 'EXPENSE')),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id),
    category_id TEXT REFERENCES transaction_categories(id) ON DELETE SET NULL,
    created_by_member_id TEXT NOT NULL REFERENCES tenant_members(id),
    type TEXT NOT NULL CHECK(type IN ('INCOME', 'EXPENSE')),
    amount INTEGER NOT NULL,
    transaction_date TEXT NOT NULL,
    description TEXT,
    attachment_url TEXT,
    tags TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
