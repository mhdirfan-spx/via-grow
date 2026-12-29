-- 1. Pengguna yang sudah daftar/login
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT UNIQUE,
    avatar_url TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 2. Bisnis (Tenant)
CREATE TABLE businesses (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL REFERENCES users(id),
    name TEXT NOT NULL,
    currency TEXT DEFAULT 'IDR',
    tags TEXT, -- Simpan setting tambahan (misal: profit_sharing_mode)
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 3. Cabang (Otomatis buat 1 cabang "Utama" saat bisnis dibuat)
CREATE TABLE branches (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    tags TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 4. Anggota Bisnis (Owner, Investor, Operator - mendukung profil UNCLAIMED)
CREATE TABLE business_members (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'OPERATOR', -- 'OWNER' | 'INVESTOR' | 'OPERATOR'
    status TEXT DEFAULT 'UNCLAIMED' CHECK(status IN ('UNCLAIMED', 'CLAIMED', 'ARCHIVED')),
    claim_code TEXT UNIQUE,
    claimed_at TEXT,
    tags TEXT, -- Simpan contact_hint, permissions, atau branch_id spesifik
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 5. Kategori Transaksi
CREATE TABLE transaction_categories (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('INCOME', 'EXPENSE')),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 6. Semua Catatan Keuangan (Pemasukan, Pengeluaran, & Modal Investor)
CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    branch_id TEXT NOT NULL REFERENCES branches(id),
    category_id TEXT REFERENCES transaction_categories(id) ON DELETE SET NULL,
    member_id TEXT REFERENCES business_members(id), -- Investor (jika modal) atau Operator (jika pencatat)
    type TEXT NOT NULL CHECK(type IN ('INCOME', 'EXPENSE', 'CAPITAL_IN', 'CAPITAL_OUT')),
    amount INTEGER NOT NULL,
    transaction_date TEXT NOT NULL,
    description TEXT,
    tags TEXT, -- Simpan attachment_url, status utang/piutang, metode bayar, dll.
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_tx_business_date ON transactions(business_id, transaction_date DESC);
