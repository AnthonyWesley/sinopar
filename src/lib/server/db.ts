import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { seedIfEmpty } from "./seed";

export type Db = Database.Database;

const MIGRATIONS: ((db: Db) => void)[] = [
  // versão 1: esquema inicial (idempotente)
  (db) =>
    db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      image TEXT NOT NULL,
      variant_name TEXT,
      unit TEXT NOT NULL,
      segments TEXT NOT NULL DEFAULT '[]',
      description TEXT NOT NULL DEFAULT '',
      specs TEXT NOT NULL DEFAULT '[]',
      featured INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'pausado')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS variants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      sku TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      price INTEGER NOT NULL,
      compare_at INTEGER,
      stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
      reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
      box_qty INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 0,
      CHECK (stock >= reserved)
    );
    CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id, position);
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
      must_change_password INTEGER NOT NULL DEFAULT 0,
      recovery_hash TEXT,
      created_at TEXT NOT NULL,
      -- funcionário removido: não entra mais, mas continua no histórico (nunca é apagado)
      disabled_at TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_login_attempts_key ON login_attempts(key, at);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      customer TEXT NOT NULL,
      shipping TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      invoice_url TEXT,
      asaas_payment_id TEXT,
      demo INTEGER NOT NULL DEFAULT 0,
      subtotal INTEGER NOT NULL,
      total INTEGER NOT NULL,
      tracking_code TEXT,
      refund_flag INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);
    CREATE TABLE IF NOT EXISTS order_lines (
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      sku TEXT NOT NULL,
      variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      variant_label TEXT, -- texto da escolha na compra ("Faixa de furo: 14 mm"); NULL sem escolha
      qty INTEGER NOT NULL,
      unit_price INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_order_lines_order ON order_lines(order_id);
    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      note TEXT,
      user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id, at);
    CREATE TABLE IF NOT EXISTS payment_events (
      event_id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      type TEXT NOT NULL,
      at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE RESTRICT,
      kind TEXT NOT NULL,
      qty INTEGER NOT NULL,
      reason TEXT,
      order_id TEXT,
      user_id INTEGER REFERENCES users(id) ON DELETE RESTRICT,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_stock_movements_variant ON stock_movements(variant_id, at);
  `),
  // versão 2: banners da página inicial (painel > Banners)
  (db) =>
    db.exec(`
    CREATE TABLE IF NOT EXISTS banners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      image_desktop TEXT NOT NULL,
      image_mobile TEXT NOT NULL DEFAULT '',
      link TEXT NOT NULL DEFAULT '',
      starts_on TEXT NOT NULL DEFAULT '',
      ends_on TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `),
  // versão 3: peso (g) e medidas da embalagem (cm) de cada variação, para o frete; vazios = ainda não informados
  (db) => {
    const has = new Set((db.prepare("PRAGMA table_info(variants)").all() as { name: string }[]).map((c) => c.name));
    for (const col of ["weight_g", "length_cm", "width_cm", "height_cm"])
      if (!has.has(col)) db.exec(`ALTER TABLE variants ADD COLUMN ${col} INTEGER`);
  },
  // versão 4: pagamento independente do provedor (Asaas, Mercado Pago...): asaas_payment_id vira
  // payment_id, e payment_provider diz quem cobrou; as cobranças que já existiam são do Asaas
  (db) => {
    const has = new Set((db.prepare("PRAGMA table_info(orders)").all() as { name: string }[]).map((c) => c.name));
    if (has.has("asaas_payment_id") && !has.has("payment_id")) db.exec("ALTER TABLE orders RENAME COLUMN asaas_payment_id TO payment_id");
    if (!has.has("payment_provider")) db.exec("ALTER TABLE orders ADD COLUMN payment_provider TEXT");
    db.exec("UPDATE orders SET payment_provider = 'asaas' WHERE payment_id IS NOT NULL AND payment_provider IS NULL");
  },
  // versão 5...: acrescente novos passos aqui, nunca edite os anteriores
];

export function migrate(db: Db): void {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      MIGRATIONS[v](db);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

export function openDb(file: string): Db {
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

/** Pasta dos dados (banco, backups). DATA_DIR no servidor; ./data no desenvolvimento. */
export function dataDir(): string {
  return process.env.DATA_DIR || "./data";
}

const g = globalThis as unknown as { __sinoparDb?: Db };

export function getDb(): Db {
  if (!g.__sinoparDb) {
    const dir = dataDir();
    fs.mkdirSync(dir, { recursive: true });
    const db = openDb(path.join(dir, "site.db"));
    seedIfEmpty(db);
    g.__sinoparDb = db;
  }
  return g.__sinoparDb;
}
