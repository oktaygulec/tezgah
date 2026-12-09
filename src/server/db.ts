import { Database } from "bun:sqlite";
import { categoryPrefix, isCategoryCode, maxCategoryCode, nextCategoryBarcode, nextInStoreEan13 } from "../shared/barcode";
import { parseProductCsv } from "../shared/csv";
import { discountShapeError, normalizeDiscount, type Discount } from "../shared/discount";
import { lineTotal, MAX_QUANTITY, priceOrder } from "../shared/order";
import { MAX_STOCK_QUANTITY, type StockReason } from "../shared/stock";
import { tipKurusError } from "../shared/tip";
import { istanbulDayRange } from "../shared/time";
import {
  DEFAULT_LABEL_TYPE,
  FOLDED_LABEL_TYPE,
  LABEL_LAYOUTS,
  sizeText,
  validateLabelType,
  type LabelType,
  type LabelTypeInput,
} from "../shared/labelTypes";
import { barcodeError, categoryNameError, costKurusError, heliumKurusError, nameError, priceKurusError } from "../shared/validate";
import {
  categoryCodeFormat,
  DEFAULT_SETTINGS,
  normalizeNote,
  orderNoteError,
  PAYMENT_TYPES,
  salePrice,
  validateSettings,
  type Category,
  type ImportResult,
  type NewOrderLine,
  type Order,
  type OrderLine,
  type OrderWithLines,
  type PaymentType,
  type Product,
  type ProductInput,
  type Settings,
} from "../shared/types";

/** An error with an HTTP status and a Turkish message that the user will see. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The orders table. The same text makes a new database and rebuilds an old one (see migrate), because
 * SQLite cannot change a CHECK rule of an existing column.
 */
function ordersTable(name: string): string {
  return `CREATE TABLE IF NOT EXISTS ${name} (
  id INTEGER PRIMARY KEY,
  order_no INTEGER NOT NULL UNIQUE,
  total_kurus INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  payment_type TEXT CHECK (payment_type IN ('nakit', 'kart', 'iban')),
  cancelled_at TEXT,
  cart_discount_kind TEXT CHECK (cart_discount_kind IN ('percent', 'amount')),
  cart_discount_value INTEGER CHECK (cart_discount_value >= 0),
  cart_discount_kurus INTEGER CHECK (cart_discount_kurus >= 0),
  tip_kurus INTEGER CHECK (tip_kurus >= 0),
  note TEXT
);`;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  barcode TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price_kurus INTEGER NOT NULL CHECK (price_kurus >= 0),
  stock_qty INTEGER NOT NULL DEFAULT 0,
  cost_kurus INTEGER CHECK (cost_kurus >= 0),
  category_id INTEGER REFERENCES categories(id),
  helium_price_kurus INTEGER CHECK (helium_price_kurus >= 0),
  favorite INTEGER NOT NULL DEFAULT 0,
  image_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  helium_pricing INTEGER NOT NULL DEFAULT 0,
  parent_id INTEGER REFERENCES categories(id),
  code INTEGER
);
CREATE TABLE IF NOT EXISTS product_images (
  product_id INTEGER PRIMARY KEY REFERENCES products(id),
  mime TEXT NOT NULL,
  data BLOB NOT NULL
);
${ordersTable("orders")}
CREATE INDEX IF NOT EXISTS orders_created_at ON orders(created_at);
CREATE TABLE IF NOT EXISTS order_lines (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  barcode TEXT NOT NULL,
  name TEXT NOT NULL,
  unit_price_kurus INTEGER NOT NULL,
  unit_cost_kurus INTEGER,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total_kurus INTEGER NOT NULL,
  helium INTEGER NOT NULL DEFAULT 0,
  discount_kind TEXT CHECK (discount_kind IN ('percent', 'amount')),
  discount_value INTEGER CHECK (discount_value >= 0),
  discount_kurus INTEGER CHECK (discount_kurus >= 0)
);
CREATE INDEX IF NOT EXISTS order_lines_order ON order_lines(order_id);
CREATE INDEX IF NOT EXISTS order_lines_product ON order_lines(product_id);
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  change INTEGER NOT NULL,
  stock_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  order_no INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS stock_movements_product ON stock_movements(product_id, id);
CREATE TABLE IF NOT EXISTS price_batches (
  id INTEGER PRIMARY KEY,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL,
  undone_at TEXT
);
-- No foreign key to products: a deleted product only makes its old changes impossible to undo.
CREATE TABLE IF NOT EXISTS price_changes (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES price_batches(id),
  product_id INTEGER NOT NULL,
  field TEXT NOT NULL,
  old_kurus INTEGER NOT NULL,
  new_kurus INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS price_changes_batch ON price_changes(batch_id);
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- 1.10: label types. "data" holds the fields of LabelTypeInput except the name, as JSON.
CREATE TABLE IF NOT EXISTS label_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  data TEXT NOT NULL
);
`;

export function openDatabase(file: string): Database {
  const db = new Database(file, { create: true, strict: true });
  db.run("PRAGMA foreign_keys = ON");
  db.run("PRAGMA busy_timeout = 5000");
  const hasTable = (name: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  const newCategoriesTable = !hasTable("categories");
  const newLabelTypesTable = !hasTable("label_types");
  db.exec(SCHEMA);
  migrate(db);
  // The first start with categories (new database, or an update from 1.4 or older) adds two categories.
  if (newCategoriesTable) {
    db.query("INSERT INTO categories (name, helium_pricing, code) VALUES ('Balon', 1, 1), ('Diğer', 0, 2)").run();
  }
  if (newLabelTypesTable) seedLabelTypes(db);
  return db;
}

/**
 * The first start with label types (new database, or an update from 1.9 or older): the old single label
 * settings become the first label type, so nothing changes for the user. A second type is added for
 * folded jewelry labels. The old setting rows are kept, so an older Tezgah can still read them.
 */
function seedLabelTypes(db: Database) {
  const old: Record<string, unknown> = {};
  for (const row of db.query("SELECT key, value FROM settings").all() as { key: string; value: string }[]) {
    try {
      old[row.key] = JSON.parse(row.value);
    } catch {
      // ignore a broken value: the default is used
    }
  }
  const pick = <T,>(key: string, fallback: T): T => (typeof old[key] === typeof fallback ? (old[key] as T) : fallback);
  const d = DEFAULT_LABEL_TYPE;
  const width = pick("label_width_mm", d.width_mm);
  const height = pick("label_height_mm", d.height_mm);
  const first: LabelTypeInput = {
    ...d,
    name: `Standart ${sizeText(width, height)}`,
    width_mm: width,
    height_mm: height,
    paper_width_mm: width,
    gap_mm: pick("label_gap_mm", d.gap_mm),
    margin_mm: pick("label_margin_mm", d.margin_mm),
    show_name: pick("show_name", d.show_name),
    show_price: pick("show_price", d.show_price),
    barcode_height_mm: pick("barcode_height_mm", d.barcode_height_mm),
    name_font_pt: pick("name_font_pt", d.name_font_pt),
    price_font_pt: pick("price_font_pt", d.price_font_pt),
    digits_font_pt: pick("digits_font_pt", d.digits_font_pt),
  };
  db.transaction(() => {
    const id = insertLabelType(db, first);
    insertLabelType(db, FOLDED_LABEL_TYPE);
    db.query("INSERT INTO settings (key, value) VALUES ('label_type_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(id));
  })();
}

/** Brings a database made by an older version up to date. */
function migrate(db: Database) {
  const columns = (table: string) => (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
  const has = (table: string, column: string) => columns(table).includes(column);
  if (!has("orders", "cancelled_at")) db.run("ALTER TABLE orders ADD COLUMN cancelled_at TEXT"); // added in 1.2.0
  if (!has("products", "stock_qty")) db.run("ALTER TABLE products ADD COLUMN stock_qty INTEGER NOT NULL DEFAULT 0"); // added in 1.3.0
  if (!has("products", "cost_kurus")) db.run("ALTER TABLE products ADD COLUMN cost_kurus INTEGER CHECK (cost_kurus >= 0)"); // 1.4.0
  if (!has("order_lines", "unit_cost_kurus")) db.run("ALTER TABLE order_lines ADD COLUMN unit_cost_kurus INTEGER"); // 1.4.0
  // 1.5.0: categories with helium pricing, favorites, photos
  if (!has("products", "category_id")) db.run("ALTER TABLE products ADD COLUMN category_id INTEGER REFERENCES categories(id)");
  if (!has("products", "helium_price_kurus")) db.run("ALTER TABLE products ADD COLUMN helium_price_kurus INTEGER CHECK (helium_price_kurus >= 0)");
  if (!has("products", "favorite")) db.run("ALTER TABLE products ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0");
  if (!has("products", "image_at")) db.run("ALTER TABLE products ADD COLUMN image_at TEXT");
  if (!has("order_lines", "helium")) db.run("ALTER TABLE order_lines ADD COLUMN helium INTEGER NOT NULL DEFAULT 0");
  // added in 1.9.0; older orders keep NULL (no payment type)
  if (!has("orders", "payment_type")) db.run("ALTER TABLE orders ADD COLUMN payment_type TEXT CHECK (payment_type IN ('nakit', 'kart'))");
  // added in 1.10.0: discounts (indirim). Older orders and lines keep NULL (no discount).
  // Line: kind, value (percent in hundredths of a percent, amount in kuruş), discount in kuruş.
  if (!has("order_lines", "discount_kind")) db.run("ALTER TABLE order_lines ADD COLUMN discount_kind TEXT CHECK (discount_kind IN ('percent', 'amount'))");
  if (!has("order_lines", "discount_value")) db.run("ALTER TABLE order_lines ADD COLUMN discount_value INTEGER CHECK (discount_value >= 0)");
  if (!has("order_lines", "discount_kurus")) db.run("ALTER TABLE order_lines ADD COLUMN discount_kurus INTEGER CHECK (discount_kurus >= 0)");
  // Order: the cart discount, taken from the subtotal after the line discounts. total_kurus stays the net amount paid.
  if (!has("orders", "cart_discount_kind")) db.run("ALTER TABLE orders ADD COLUMN cart_discount_kind TEXT CHECK (cart_discount_kind IN ('percent', 'amount'))");
  if (!has("orders", "cart_discount_value")) db.run("ALTER TABLE orders ADD COLUMN cart_discount_value INTEGER CHECK (cart_discount_value >= 0)");
  if (!has("orders", "cart_discount_kurus")) db.run("ALTER TABLE orders ADD COLUMN cart_discount_kurus INTEGER CHECK (cart_discount_kurus >= 0)");
  // 1.11.0: sub categories and category numbers for category based barcodes.
  if (!has("categories", "parent_id")) db.run("ALTER TABLE categories ADD COLUMN parent_id INTEGER REFERENCES categories(id)");
  if (!has("categories", "code")) {
    db.run("ALTER TABLE categories ADD COLUMN code INTEGER");
    // The existing (main) categories get the numbers 1, 2, 3... in the order they were made, up to the
    // highest number of the default width (99).
    const ids = db.query("SELECT id FROM categories ORDER BY id LIMIT ?").all(maxCategoryCode(DEFAULT_SETTINGS.category_main_digits)) as { id: number }[];
    const setCode = db.query("UPDATE categories SET code = ? WHERE id = ?");
    ids.forEach((row, i) => setCode.run(i + 1, row.id));
  }
  // 1.13.0: bahşiş (tip), added on top of total_kurus. NULL = no tip (and for older orders).
  if (!has("orders", "tip_kurus")) db.run("ALTER TABLE orders ADD COLUMN tip_kurus INTEGER CHECK (tip_kurus >= 0)");
  // 1.15.0: order note. NULL = no note (and for older orders).
  if (!has("orders", "note")) db.run("ALTER TABLE orders ADD COLUMN note TEXT");
  // 1.15.0: the payment type "iban". The old CHECK rule allows only 'nakit' and 'kart'.
  const ordersSql = (db.query("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get() as { sql: string }).sql;
  if (!ordersSql.includes("'iban'")) rebuildOrdersTable(db, columns("orders"));
}

/**
 * Makes the orders table again from ordersTable(), with all rows and the same ids.
 * The steps follow the SQLite guide for table changes that ALTER TABLE cannot do: foreign keys off,
 * new table, copy, drop, rename. order_lines refers to "orders" by name, so it points to the new table.
 */
function rebuildOrdersTable(db: Database, oldColumns: string[]) {
  const list = oldColumns.map((c) => `"${c}"`).join(", ");
  db.run("PRAGMA foreign_keys = OFF");
  try {
    db.transaction(() => {
      const count = (table: string) => (db.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
      db.run("DROP TABLE IF EXISTS orders_rebuild");
      db.run(ordersTable("orders_rebuild"));
      db.run(`INSERT INTO orders_rebuild (${list}) SELECT ${list} FROM orders`);
      // A thrown error rolls the transaction back: the old table stays as it was.
      if (count("orders_rebuild") !== count("orders")) throw new Error("Sipariş tablosu güncellenemedi: satır sayısı farklı.");
      db.run("DROP TABLE orders");
      db.run("ALTER TABLE orders_rebuild RENAME TO orders");
      db.run("CREATE INDEX IF NOT EXISTS orders_created_at ON orders(created_at)");
    })();
  } finally {
    db.run("PRAGMA foreign_keys = ON");
  }
}

const now = () => new Date().toISOString();

// ---------- stock (low level; the user-facing functions are in stock.ts) ----------

/** Changes the stock of one product and records the movement. Returns the new stock. */
export function applyStockChange(
  db: Database,
  productId: number,
  change: number,
  reason: StockReason,
  extra: { note?: string; orderNo?: number } = {},
): number {
  const row = db.query("UPDATE products SET stock_qty = stock_qty + ? WHERE id = ? RETURNING stock_qty").get(change, productId) as {
    stock_qty: number;
  } | null;
  if (!row) throw new HttpError(404, "Ürün bulunamadı.");
  db.query(
    "INSERT INTO stock_movements (product_id, change, stock_after, reason, order_no, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(productId, change, row.stock_qty, reason, extra.orderNo ?? null, extra.note ?? "", now());
  return row.stock_qty;
}

// ---------- products ----------

export function listProducts(db: Database): Product[] {
  return db.query("SELECT * FROM products ORDER BY name").all() as Product[];
}

export function getProductByBarcode(db: Database, barcode: string): Product | null {
  return db.query("SELECT * FROM products WHERE barcode = ?").get(barcode) as Product | null;
}

function getProduct(db: Database, id: number): Product {
  const product = db.query("SELECT * FROM products WHERE id = ?").get(id) as Product | null;
  if (!product) throw new HttpError(404, "Ürün bulunamadı.");
  return product;
}

/** Checks and cleans product input from the client. */
export function validateProductInput(input: unknown): ProductInput {
  const body = (input ?? {}) as Record<string, unknown>;
  const barcode = typeof body.barcode === "string" ? body.barcode.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const price = body.price_kurus;
  const cost = body.cost_kurus ?? null;
  const category = body.category_id ?? null;
  const helium = body.helium_price_kurus ?? null;
  const error =
    barcodeError(barcode) ??
    nameError(name) ??
    priceKurusError(price) ??
    costKurusError(cost) ??
    (category !== null && !(Number.isSafeInteger(category) && (category as number) > 0) ? "Kategori geçersiz." : null) ??
    (helium !== null ? heliumKurusError(helium) : null) ??
    (body.favorite !== undefined && typeof body.favorite !== "boolean" ? "Favori değeri geçersiz." : null);
  if (error) throw new HttpError(400, error);
  return {
    barcode,
    name,
    price_kurus: price as number,
    cost_kurus: cost as number | null,
    category_id: category as number | null,
    helium_price_kurus: helium as number | null,
    // Missing = keep the saved value (on update).
    ...(body.favorite === undefined ? {} : { favorite: body.favorite as boolean }),
  };
}

/**
 * Checks the category of a product. A category with helium pricing needs the helium price;
 * other categories (and no category) never keep one.
 */
function applyCategory(db: Database, input: ProductInput): ProductInput {
  const categoryId = input.category_id ?? null;
  if (categoryId === null) return { ...input, category_id: null, helium_price_kurus: null };
  const category = db.query("SELECT * FROM categories WHERE id = ?").get(categoryId) as Category | null;
  if (!category) throw new HttpError(400, "Seçilen kategori artık yok. Listeyi yenileyip tekrar seçin.");
  if (!category.helium_pricing) return { ...input, helium_price_kurus: null };
  const error = heliumKurusError(input.helium_price_kurus);
  if (error) throw new HttpError(400, `${category.name} kategorisi için ${error.charAt(0).toLocaleLowerCase("tr-TR")}${error.slice(1)}`);
  return input;
}

function assertBarcodeFree(db: Database, barcode: string, exceptId?: number) {
  const other = getProductByBarcode(db, barcode);
  if (other && other.id !== exceptId) {
    throw new HttpError(409, `Bu barkod zaten kayıtlı: ${other.name}`);
  }
}

/** Optional starting stock for a new product: a whole number from 0 up. */
export function validateInitialStock(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_STOCK_QUANTITY) {
    throw new HttpError(400, "Başlangıç stoğu 0 veya daha büyük bir tam sayı olmalı.");
  }
  return value;
}

export function createProduct(db: Database, raw: ProductInput, initialStock = 0): Product {
  assertBarcodeFree(db, raw.barcode);
  const input = applyCategory(db, raw);
  const t = now();
  return db.transaction(() => {
    const product = db
      .query(
        `INSERT INTO products (barcode, name, price_kurus, cost_kurus, category_id, helium_price_kurus, favorite, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(input.barcode, input.name, input.price_kurus, input.cost_kurus ?? null, input.category_id ?? null, input.helium_price_kurus ?? null, input.favorite ? 1 : 0, t, t) as Product;
    if (initialStock !== 0) product.stock_qty = applyStockChange(db, product.id, initialStock, "initial");
    return product;
  })();
}

export function updateProduct(db: Database, id: number, raw: ProductInput): Product {
  const old = getProduct(db, id);
  assertBarcodeFree(db, raw.barcode, id);
  const input = applyCategory(db, raw);
  return db
    .query(
      `UPDATE products SET barcode = ?, name = ?, price_kurus = ?, cost_kurus = ?, category_id = ?, helium_price_kurus = ?,
              favorite = ?, updated_at = ? WHERE id = ? RETURNING *`,
    )
    .get(
      input.barcode,
      input.name,
      input.price_kurus,
      input.cost_kurus ?? null,
      input.category_id ?? null,
      input.helium_price_kurus ?? null,
      // A client that does not send "favorite" keeps the saved value.
      input.favorite === undefined ? old.favorite : input.favorite ? 1 : 0,
      now(),
      id,
    ) as Product;
}

/** Adds the product to the favorites of Satış ("Ürün seç") or removes it. */
export function setFavorite(db: Database, id: number, favorite: unknown): Product {
  if (typeof favorite !== "boolean") throw new HttpError(400, "Favori değeri geçersiz.");
  getProduct(db, id);
  return db.query("UPDATE products SET favorite = ? WHERE id = ? RETURNING *").get(favorite ? 1 : 0, id) as Product;
}

// ---------- product photos ----------

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** The image type from the first bytes of the file; null when it is not JPEG, PNG or WebP. */
export function imageMime(bytes: Uint8Array): string | null {
  const at = (i: number, ...values: number[]) => values.every((v, k) => bytes[i + k] === v);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

export function setProductImage(db: Database, id: number, bytes: Uint8Array): Product {
  getProduct(db, id);
  if (bytes.length === 0) throw new HttpError(400, "Fotoğraf boş.");
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, "Fotoğraf çok büyük (en fazla 2 MB).");
  const mime = imageMime(bytes);
  if (!mime) throw new HttpError(415, "Fotoğraf JPEG, PNG veya WebP olmalı.");
  return db.transaction(() => {
    db.query(
      "INSERT INTO product_images (product_id, mime, data) VALUES (?, ?, ?) ON CONFLICT(product_id) DO UPDATE SET mime = excluded.mime, data = excluded.data",
    ).run(id, mime, bytes);
    return db.query("UPDATE products SET image_at = ? WHERE id = ? RETURNING *").get(now(), id) as Product;
  })();
}

export function deleteProductImage(db: Database, id: number): Product {
  getProduct(db, id);
  return db.transaction(() => {
    db.query("DELETE FROM product_images WHERE product_id = ?").run(id);
    return db.query("UPDATE products SET image_at = NULL WHERE id = ? RETURNING *").get(id) as Product;
  })();
}

export function getProductImage(db: Database, id: number): { mime: string; data: Uint8Array } | null {
  return db.query("SELECT mime, data FROM product_images WHERE product_id = ?").get(id) as { mime: string; data: Uint8Array } | null;
}

// ---------- categories ----------

type CategoryRow = Omit<Category, "prefix" | "full_name" | "sub_count">;

/** Main categories by name, each one followed by its sub categories by name. */
export function listCategories(db: Database): Category[] {
  const rows = db
    .query(
      `SELECT c.id, c.name, c.helium_pricing, c.parent_id, c.code,
              (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
       FROM categories c`,
    )
    .all() as CategoryRow[];
  // Turkish order (SQLite NOCASE puts Ç, Ğ, İ, Ö, Ş, Ü after Z).
  rows.sort((a, b) => a.name.localeCompare(b.name, "tr", { sensitivity: "base" }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const format = categoryCodeFormat(getSettings(db));
  // No prefix when a number is missing or does not fit the digit width of the settings.
  const prefixOf = (r: CategoryRow): string | null => {
    const main = r.parent_id === null ? r : byId.get(r.parent_id);
    const sub = r.parent_id === null ? null : r.code;
    if (!main || main.code === null || (r.parent_id !== null && sub === null)) return null;
    if (!isCategoryCode(main.code, format.main_digits) || (sub !== null && !isCategoryCode(sub, format.sub_digits))) return null;
    return categoryPrefix(format, main.code, sub);
  };
  const full = (r: CategoryRow): Category => {
    const parent = r.parent_id === null ? undefined : byId.get(r.parent_id);
    return {
      ...r,
      prefix: prefixOf(r),
      full_name: parent ? `${parent.name} / ${r.name}` : r.name,
      sub_count: rows.filter((x) => x.parent_id === r.id).length,
    };
  };
  const result: Category[] = [];
  for (const main of rows.filter((r) => r.parent_id === null || !byId.has(r.parent_id))) {
    result.push(full(main));
    for (const sub of rows.filter((r) => r.parent_id === main.id)) result.push(full(sub));
  }
  return result;
}

function getCategory(db: Database, id: number): Category {
  const category = listCategories(db).find((c) => c.id === id);
  if (!category) throw new HttpError(404, "Kategori bulunamadı.");
  return category;
}

type CategoryValues = { name: string; helium: number; parentId: number | null; code: number | null };

/** The lowest number that no sibling (same main category, or another main category) uses; null when all are used. */
function freeCategoryCode(siblings: Category[], max: number): number | null {
  const used = new Set(siblings.map((c) => c.code));
  for (let n = 1; n <= max; n++) if (!used.has(n)) return n;
  return null;
}

function validateCategoryInput(db: Database, input: unknown, existing?: Category): CategoryValues {
  const body = (input ?? {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const parentRaw = body.parent_id ?? null;
  const error =
    categoryNameError(name) ??
    (typeof body.helium_pricing !== "boolean" ? "Helyumlu fiyat seçeneği geçersiz." : null) ??
    (parentRaw !== null && !(Number.isSafeInteger(parentRaw) && (parentRaw as number) > 0) ? "Üst kategori geçersiz." : null);
  if (error) throw new HttpError(400, error);
  const other = db.query("SELECT id FROM categories WHERE name = ? COLLATE NOCASE").get(name) as { id: number } | null;
  if (other && other.id !== existing?.id) throw new HttpError(409, `Bu adla bir kategori zaten var: ${name}`);

  const all = listCategories(db);
  const parentId = parentRaw as number | null;
  if (parentId !== null) {
    const parent = all.find((c) => c.id === parentId);
    if (!parent) throw new HttpError(400, "Seçilen üst kategori artık yok. Listeyi yenileyip tekrar seçin.");
    if (parent.parent_id !== null) throw new HttpError(400, "Alt kategorinin altına kategori eklenemez. Bir ana kategori seçin.");
    if (parent.id === existing?.id) throw new HttpError(400, "Kategori kendi altına taşınamaz.");
    if (existing && existing.sub_count > 0) {
      throw new HttpError(409, `"${existing.name}" kategorisinin alt kategorileri var. Alt kategorisi olan bir kategori başka kategorinin altına taşınamaz.`);
    }
  }
  const format = categoryCodeFormat(getSettings(db));
  const digits = parentId === null ? format.main_digits : format.sub_digits;
  const max = maxCategoryCode(digits);
  if (body.code !== undefined && body.code !== null && !isCategoryCode(body.code, digits)) {
    throw new HttpError(400, `${parentId === null ? "Ana" : "Alt"} kategori numarası 1 ile ${max} arasında olmalı (Ayarlar'da ${digits} hane).`);
  }
  const siblings = all.filter((c) => c.parent_id === parentId && c.id !== existing?.id);
  let code: number | null;
  if (body.code !== undefined) code = body.code as number | null;
  // Missing: keep the saved number when it still fits and is free among the siblings, else take the next free one.
  else if (existing && existing.parent_id === parentId && isCategoryCode(existing.code, digits) && !siblings.some((c) => c.code === existing.code)) code = existing.code;
  else code = freeCategoryCode(siblings, max);
  if (code !== null) {
    const taken = siblings.find((c) => c.code === code);
    if (taken) throw new HttpError(409, `Barkod numarası ${code} zaten "${taken.full_name}" kategorisinde kullanılıyor.`);
  }
  return { name, helium: body.helium_pricing ? 1 : 0, parentId, code };
}

export function createCategory(db: Database, input: unknown): Category {
  const c = validateCategoryInput(db, input);
  const { id } = db
    .query("INSERT INTO categories (name, helium_pricing, parent_id, code) VALUES (?, ?, ?, ?) RETURNING id")
    .get(c.name, c.helium, c.parentId, c.code) as { id: number };
  return getCategory(db, id);
}

/**
 * Renames a category, changes its pricing, its main category or its barcode number.
 * Without helium pricing, its products lose their helium price. Saved product barcodes never change.
 */
export function updateCategory(db: Database, id: number, input: unknown): Category {
  const existing = getCategory(db, id);
  const c = validateCategoryInput(db, input, existing);
  db.transaction(() => {
    db.query("UPDATE categories SET name = ?, helium_pricing = ?, parent_id = ?, code = ? WHERE id = ?").run(c.name, c.helium, c.parentId, c.code, id);
    if (!c.helium) db.query("UPDATE products SET helium_price_kurus = NULL WHERE category_id = ?").run(id);
  })();
  return getCategory(db, id);
}

export function deleteCategory(db: Database, id: number): void {
  const category = getCategory(db, id);
  if (category.sub_count > 0) {
    throw new HttpError(409, `"${category.name}" kategorisinin ${category.sub_count} alt kategorisi var. Önce alt kategorileri silin.`);
  }
  if (category.product_count > 0) {
    throw new HttpError(409, `"${category.name}" kategorisinde ${category.product_count} ürün var. Önce ürünleri başka kategoriye taşıyın.`);
  }
  db.query("DELETE FROM categories WHERE id = ?").run(id);
}

export function deleteProduct(db: Database, id: number): void {
  getProduct(db, id);
  const used = db.query("SELECT COUNT(*) AS n FROM order_lines WHERE product_id = ?").get(id) as { n: number };
  if (used.n > 0) throw new HttpError(409, "Bu ürün bir siparişte kullanıldığı için silinemez.");
  db.transaction(() => {
    db.query("DELETE FROM stock_movements WHERE product_id = ?").run(id); // the history goes with the product
    db.query("DELETE FROM product_images WHERE product_id = ?").run(id);
    db.query("DELETE FROM products WHERE id = ?").run(id);
  })();
}

/**
 * The code for "Barkod oluştur", by the barcode_mode setting.
 * standard: the next in-store EAN-13. category: the next code of the category (it must have a prefix),
 * with the length of the setting category_barcode_length.
 */
export function nextBarcode(db: Database, categoryId: number | null = null): string {
  if (getSettings(db).barcode_mode === "category") {
    if (categoryId === null) throw new HttpError(400, "Kategori bazlı barkod için önce ürünün kategorisini seçin.");
    const category = getCategory(db, categoryId);
    if (!category.prefix) {
      const missing = category.code === null ? `"${category.full_name}"` : `"${category.full_name}" kategorisinin ana kategorisinin`;
      throw new HttpError(400, `${missing} barkod numarası yok. Yönetim → Kategoriler ekranında bir numara verin.`);
    }
    const length = getSettings(db).category_barcode_length;
    const rows = db.query("SELECT barcode FROM products WHERE barcode LIKE ? AND length(barcode) = ?").all(`${category.prefix}%`, length) as {
      barcode: string;
    }[];
    try {
      return nextCategoryBarcode(category.prefix, length, rows.map((r) => r.barcode));
    } catch (e) {
      throw new HttpError(409, (e as Error).message);
    }
  }
  const rows = db.query("SELECT barcode FROM products WHERE barcode LIKE '2%' AND length(barcode) = 13").all() as {
    barcode: string;
  }[];
  return nextInStoreEan13(rows.map((r) => r.barcode));
}

/**
 * Imports CSV text. A known barcode updates that product; a new barcode adds a product.
 * When the optional "stok" column has a value, the stock is set to it (recorded as a movement).
 */
export function importProductsCsv(db: Database, text: string): ImportResult {
  const { rows, errors } = parseProductCsv(text);
  const result: ImportResult = { added: 0, updated: 0, failed: [...errors] };
  const t = now();
  const findStmt = db.query("SELECT id, stock_qty FROM products WHERE barcode = ?");
  const insertStmt = db.query(
    "INSERT INTO products (barcode, name, price_kurus, cost_kurus, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id",
  );
  const updateStmt = db.query("UPDATE products SET name = ?, price_kurus = ?, updated_at = ? WHERE id = ?");
  const costStmt = db.query("UPDATE products SET cost_kurus = ? WHERE id = ?");

  db.transaction(() => {
    for (const row of rows) {
      const existing = findStmt.get(row.barcode) as { id: number; stock_qty: number } | null;
      let id: number;
      let current = 0;
      if (existing) {
        updateStmt.run(row.name, row.price_kurus, t, existing.id);
        // An empty "alis_fiyati" cell keeps the purchase price that is already saved.
        if (row.cost_kurus !== undefined) costStmt.run(row.cost_kurus, existing.id);
        id = existing.id;
        current = existing.stock_qty;
        result.updated++;
      } else {
        id = (insertStmt.get(row.barcode, row.name, row.price_kurus, row.cost_kurus ?? null, t, t) as { id: number }).id;
        result.added++;
      }
      if (row.stock_qty !== undefined && row.stock_qty !== current) {
        applyStockChange(db, id, row.stock_qty - current, "import");
      }
    }
  })();
  result.failed.sort((a, b) => a.line - b.line);
  return result;
}

// ---------- orders ----------

/**
 * Reads an optional discount from a client: missing or null = none, a value of 0 = none.
 * A bad kind or value is a 400 error; `where` starts the message ("Sepet indirimi", a product name).
 */
function readDiscount(input: unknown, where: string): Discount | null {
  if (input === undefined || input === null) return null;
  const error = discountShapeError(input);
  if (error) throw new HttpError(400, `${where}: ${error}`);
  return normalizeDiscount(input as Discount);
}

/**
 * Saves a new order. The server prices every line from the database and computes the line discounts,
 * the cart discount and the total itself from the discount kind and value. Totals sent by the client
 * are ignored. The tip (bahşiş) is the only amount taken from the client: it is stored apart from the total. A price that changed after scanning is a 409; a discount that is too large is a 400.
 */
export function createOrder(db: Database, input: unknown): OrderWithLines {
  const lines = (input as { lines?: unknown })?.lines;
  if (!Array.isArray(lines) || lines.length === 0) throw new HttpError(400, "Sipariş boş.");
  const payment = (input as { payment_type?: unknown }).payment_type;
  if (!isPaymentType(payment)) throw new HttpError(400, "Ödeme türü seçilmedi.");
  const cartDiscount = readDiscount((input as { cart_discount?: unknown }).cart_discount, "Sepet indirimi");
  const rawTip = (input as { tip_kurus?: unknown }).tip_kurus ?? null;
  const tipProblem = rawTip === null ? null : tipKurusError(rawTip);
  if (tipProblem) throw new HttpError(400, tipProblem);
  // 0 = no tip, stored as NULL like the other optional amounts.
  const tip = rawTip === null || rawTip === 0 ? null : (rawTip as number);
  const note = readNote((input as { note?: unknown }).note);

  return db.transaction(() => {
    const priced: (Omit<OrderLine, "id" | "order_id" | "discount_kind" | "discount_value" | "discount_kurus"> & { discount: Discount | null })[] = [];
    const changed: string[] = [];
    for (const raw of lines as NewOrderLine[]) {
      if (!Number.isSafeInteger(raw?.product_id) || !Number.isSafeInteger(raw?.quantity) || raw.quantity < 1 || raw.quantity > MAX_QUANTITY) {
        throw new HttpError(400, "Sipariş satırı geçersiz.");
      }
      const product = db.query("SELECT * FROM products WHERE id = ?").get(raw.product_id) as Product | null;
      if (!product) throw new HttpError(409, "Siparişteki bir ürün artık kayıtlı değil. Satırı silip tekrar okutun.");
      const helium = raw.helium === true;
      if (helium && product.helium_price_kurus === null) {
        throw new HttpError(409, `${product.name} ürününün helyumlu fiyatı yok. Satırdaki "Helyumlu" işaretini kaldırın.`);
      }
      const discount = readDiscount(raw.discount, product.name);
      const price = salePrice(product, helium);
      if (price !== raw.unit_price_kurus) changed.push(product.name);
      priced.push({
        product_id: product.id,
        barcode: product.barcode,
        name: product.name,
        unit_price_kurus: price,
        unit_cost_kurus: product.cost_kurus,
        quantity: raw.quantity,
        line_total_kurus: lineTotal({ unit_price_kurus: price, quantity: raw.quantity }),
        helium: helium ? 1 : 0,
        discount,
      });
    }
    if (changed.length > 0) {
      throw new HttpError(409, `Fiyatı değişen ürünler var: ${changed.join(", ")}. Fiyatlar güncellendi, kontrol edip tekrar tamamlayın.`);
    }

    const totals = priceOrder(priced, cartDiscount);
    if (totals.errors.length > 0) throw new HttpError(400, totals.errors[0]!);
    const total = totals.total_kurus;
    // The counter keeps order numbers unique even after the newest order is deleted.
    const { next } = db
      .query(
        `SELECT MAX(COALESCE((SELECT MAX(order_no) FROM orders), 0),
                    COALESCE((SELECT value FROM counters WHERE name = 'order_no'), 0)) + 1 AS next`,
      )
      .get() as { next: number };
    db.query("INSERT INTO counters (name, value) VALUES ('order_no', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value").run(next);
    const order = db
      .query(
        `INSERT INTO orders (order_no, total_kurus, created_at, payment_type, cart_discount_kind, cart_discount_value, cart_discount_kurus, tip_kurus, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .get(next, total, now(), payment, cartDiscount?.kind ?? null, cartDiscount?.value ?? null, cartDiscount ? totals.cart_discount_kurus : null, tip, note) as {
      id: number;
    };
    const insertLine = db.query(
      `INSERT INTO order_lines (order_id, product_id, barcode, name, unit_price_kurus, unit_cost_kurus, quantity, line_total_kurus, helium,
                                discount_kind, discount_value, discount_kurus)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const [i, l] of priced.entries()) {
      const d = l.discount;
      insertLine.run(
        order.id, l.product_id, l.barcode, l.name, l.unit_price_kurus, l.unit_cost_kurus, l.quantity, l.line_total_kurus, l.helium,
        d?.kind ?? null, d?.value ?? null, d ? totals.lines[i]!.line_discount_kurus : null,
      );
      applyStockChange(db, l.product_id, -l.quantity, "sale", { orderNo: next });
    }
    return getOrder(db, order.id);
  })();
}

/**
 * Changes how a saved order was paid (to correct a wrong button). Only the payment type changes:
 * no stock, no total. Cancelled orders and old orders without a type can be changed too.
 */
export function updateOrderPayment(db: Database, id: number, input: unknown): OrderWithLines {
  getOrder(db, id);
  const payment = (input as { payment_type?: unknown } | null)?.payment_type;
  if (!isPaymentType(payment)) throw new HttpError(400, "Ödeme türü seçilmedi.");
  db.query("UPDATE orders SET payment_type = ? WHERE id = ?").run(payment, id);
  return getOrder(db, id);
}

/** Reads an optional order note from a client: missing, null or only spaces = no note (null). Too long = 400. */
function readNote(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  const problem = orderNoteError(input);
  if (problem) throw new HttpError(400, problem);
  return normalizeNote(input as string);
}

/** Changes the note of a saved order (also a cancelled one). An empty note removes it. Nothing else changes. */
export function updateOrderNote(db: Database, id: number, input: unknown): OrderWithLines {
  getOrder(db, id);
  if (!input || typeof input !== "object" || !("note" in input)) throw new HttpError(400, "Not gönderilmedi.");
  db.query("UPDATE orders SET note = ? WHERE id = ?").run(readNote((input as { note: unknown }).note), id);
  return getOrder(db, id);
}

/** Marks a saved order as cancelled and gives the sold pieces back to stock. The order stays for the record. */
export function cancelOrder(db: Database, id: number): OrderWithLines {
  const order = getOrder(db, id);
  if (order.cancelled_at) throw new HttpError(409, `Sipariş No ${order.order_no} zaten iptal edilmiş.`);
  db.transaction(() => {
    db.query("UPDATE orders SET cancelled_at = ? WHERE id = ?").run(now(), id);
    for (const line of order.lines) {
      applyStockChange(db, line.product_id, line.quantity, "sale_cancel", { orderNo: order.order_no });
    }
  })();
  return getOrder(db, id);
}

/**
 * Permanently deletes an order and its lines. Only a cancelled order can be deleted;
 * its stock was already given back at cancel time, so the stock does not change here.
 */
export function deleteOrder(db: Database, id: number): void {
  const order = getOrder(db, id);
  if (!order.cancelled_at) throw new HttpError(409, "Yalnızca iptal edilmiş bir sipariş silinebilir. Önce siparişi iptal edin.");
  db.transaction(() => {
    db.query("DELETE FROM order_lines WHERE order_id = ?").run(id);
    db.query("DELETE FROM orders WHERE id = ?").run(id);
  })();
}

const ORDER_SELECT = `
  SELECT o.*, (SELECT COUNT(*) FROM order_lines l WHERE l.order_id = o.id) AS line_count,
         COALESCE(o.cart_discount_kurus, 0)
           + (SELECT COALESCE(SUM(l.discount_kurus), 0) FROM order_lines l WHERE l.order_id = o.id) AS discount_kurus
  FROM orders o`;

export const isPaymentType = (v: unknown): v is PaymentType => PAYMENT_TYPES.includes(v as PaymentType);

/**
 * Orders of one Istanbul day ("YYYY-MM-DD"), or the latest 200 when no day is given. Newest first.
 * The optional payment type keeps only the orders paid that way.
 */
export function listOrders(db: Database, day?: string, payment?: string): Order[] {
  const where: string[] = [];
  const params: string[] = [];
  if (payment) {
    if (!isPaymentType(payment)) throw new HttpError(400, "Ödeme türü geçersiz.");
    where.push("o.payment_type = ?");
    params.push(payment);
  }
  if (day) {
    let range: [string, string];
    try {
      range = istanbulDayRange(day);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
    where.push("o.created_at >= ? AND o.created_at < ?");
    params.push(range[0], range[1]);
  }
  const filter = where.length ? ` WHERE ${where.join(" AND ")}` : "";
  return db.query(`${ORDER_SELECT}${filter} ORDER BY o.order_no DESC${day ? "" : " LIMIT 200"}`).all(...params) as Order[];
}

export function getOrder(db: Database, id: number): OrderWithLines {
  const order = db.query(`${ORDER_SELECT} WHERE o.id = ?`).get(id) as Order | null;
  if (!order) throw new HttpError(404, "Sipariş bulunamadı.");
  const lines = db.query("SELECT * FROM order_lines WHERE order_id = ? ORDER BY id").all(id) as OrderLine[];
  return { ...order, lines };
}

// ---------- settings ----------

export function getSettings(db: Database): Settings {
  const rows = db.query("SELECT key, value FROM settings").all() as { key: string; value: string }[];
  const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (!(row.key in DEFAULT_SETTINGS)) continue;
    try {
      settings[row.key] = JSON.parse(row.value);
    } catch {
      console.error(`Ayar okunamadı, varsayılan kullanılıyor: ${row.key}=${row.value}`);
    }
  }
  return settings as unknown as Settings;
}

export function saveSettings(db: Database, input: unknown): Settings {
  const merged = { ...getSettings(db), ...(input as object) } as Settings;
  for (const key of Object.keys(merged)) {
    if (!(key in DEFAULT_SETTINGS)) delete (merged as unknown as Record<string, unknown>)[key];
  }
  if (typeof merged.shop_name === "string") merged.shop_name = merged.shop_name.trim();
  const error = validateSettings(merged);
  if (error) throw new HttpError(400, error);
  if (merged.label_type_id !== 0 && !findLabelType(db, merged.label_type_id)) throw new HttpError(400, "Etiket tipi bulunamadı.");
  assertCategoryCodesFit(db, merged);
  const upsert = db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  db.transaction(() => {
    for (const [key, value] of Object.entries(merged)) upsert.run(key, JSON.stringify(value));
  })();
  return merged;
}

/** A smaller digit width must still hold every saved category number. */
function assertCategoryCodesFit(db: Database, s: Settings) {
  const rows = db.query("SELECT name, parent_id, code FROM categories WHERE code IS NOT NULL").all() as { name: string; parent_id: number | null; code: number }[];
  for (const r of rows) {
    const main = r.parent_id === null;
    const digits = main ? s.category_main_digits : s.category_sub_digits;
    if (!isCategoryCode(r.code, digits)) {
      throw new HttpError(
        409,
        `"${r.name}" kategorisinin numarası ${r.code}. ${main ? "Ana" : "Alt"} kategori hanesi en az ${String(r.code).length} olmalı. Önce Kategoriler ekranında numarayı küçültün.`,
      );
    }
  }
}

// ---------- label types ----------

type LabelTypeRow = { id: number; name: string; data: string };

function rowToLabelType(row: LabelTypeRow): LabelType {
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(row.data) as Record<string, unknown>;
  } catch {
    console.error(`Etiket tipi okunamadı, varsayılan değerler kullanılıyor: ${row.id}`);
  }
  // Fields added later get their default value.
  const type: Record<string, unknown> = { ...DEFAULT_LABEL_TYPE };
  for (const key of Object.keys(DEFAULT_LABEL_TYPE)) if (key !== "name" && key in data) type[key] = data[key];
  return { ...(type as unknown as LabelTypeInput), id: row.id, name: row.name };
}

function labelTypeData(t: LabelTypeInput): string {
  const { name: _name, ...rest } = t;
  return JSON.stringify(rest);
}

function insertLabelType(db: Database, t: LabelTypeInput): number {
  return Number(db.query("INSERT INTO label_types (name, data) VALUES (?, ?)").run(t.name, labelTypeData(t)).lastInsertRowid);
}

export function listLabelTypes(db: Database): LabelType[] {
  return (db.query("SELECT * FROM label_types ORDER BY id").all() as LabelTypeRow[]).map(rowToLabelType);
}

function findLabelType(db: Database, id: number): LabelType | null {
  const row = db.query("SELECT * FROM label_types WHERE id = ?").get(id) as LabelTypeRow | null;
  return row ? rowToLabelType(row) : null;
}

export function getLabelType(db: Database, id: number): LabelType {
  const type = findLabelType(db, id);
  if (!type) throw new HttpError(404, "Etiket tipi bulunamadı.");
  return type;
}

/** The label type of the last choice (settings.label_type_id), or the first one. */
export function currentLabelType(db: Database): LabelType {
  const chosen = findLabelType(db, getSettings(db).label_type_id);
  if (chosen) return chosen;
  const first = listLabelTypes(db)[0];
  if (!first) throw new HttpError(400, "Hiç etiket tipi yok. Ayarlar ekranında bir etiket tipi ekleyin.");
  return first;
}

/** Checks a label type from the page; fields that are missing keep the value of `base`. */
export function validateLabelTypeInput(db: Database, input: unknown, base: LabelTypeInput = DEFAULT_LABEL_TYPE, exceptId?: number): LabelTypeInput {
  if (!input || typeof input !== "object") throw new HttpError(400, "Etiket tipi verisi hatalı.");
  const raw = input as Record<string, unknown>;
  const t: Record<string, unknown> = { ...base };
  for (const key of Object.keys(DEFAULT_LABEL_TYPE)) if (key in raw) t[key] = raw[key];
  if (typeof t.name === "string") t.name = t.name.trim();
  if (!LABEL_LAYOUTS.includes(t.layout as LabelTypeInput["layout"])) throw new HttpError(400, "Etiket düzeni hatalı.");
  const type = t as unknown as LabelTypeInput;
  const error = validateLabelType(type);
  if (error) throw new HttpError(400, error);
  const same = db.query("SELECT id FROM label_types WHERE lower(name) = lower(?) AND id != ?").get(type.name, exceptId ?? 0);
  if (same) throw new HttpError(409, `"${type.name}" adında bir etiket tipi zaten var.`);
  return type;
}

export function createLabelType(db: Database, input: unknown): LabelType {
  return getLabelType(db, insertLabelType(db, validateLabelTypeInput(db, input)));
}

export function updateLabelType(db: Database, id: number, input: unknown): LabelType {
  const t = validateLabelTypeInput(db, input, getLabelType(db, id), id);
  db.query("UPDATE label_types SET name = ?, data = ? WHERE id = ?").run(t.name, labelTypeData(t), id);
  return getLabelType(db, id);
}

/** Deletes a label type. The last one cannot be deleted. If it was the chosen type, the first one is chosen. */
export function deleteLabelType(db: Database, id: number): void {
  getLabelType(db, id);
  const count = (db.query("SELECT COUNT(*) AS n FROM label_types").get() as { n: number }).n;
  if (count <= 1) throw new HttpError(409, "Son etiket tipi silinemez. En az bir etiket tipi kalmalı.");
  db.transaction(() => {
    db.query("DELETE FROM label_types WHERE id = ?").run(id);
    if (getSettings(db).label_type_id === id) {
      const first = (db.query("SELECT id FROM label_types ORDER BY id LIMIT 1").get() as { id: number }).id;
      db.query("UPDATE settings SET value = ? WHERE key = 'label_type_id'").run(String(first));
    }
  })();
}
