import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { restoreDatabase } from "../src/server/backup";
import * as repo from "../src/server/db";
import { apiRoutes } from "../src/server/routes";

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "tezgah-restore-"));
  const db = repo.openDatabase(path.join(dir, "tezgah.db"));
  return { dir, db };
}

/** A backup made by this version: one product, one order, a photo and a changed setting. */
function currentBackup(): Uint8Array<ArrayBuffer> {
  const src = repo.openDatabase(":memory:");
  const p = repo.createProduct(src, { barcode: "8690000000001", name: "Yedekteki ürün", price_kurus: 1250 }, 7);
  repo.setProductImage(src, p.id, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
  repo.createOrder(src, { payment_type: "kart", lines: [{ product_id: p.id, quantity: 2, unit_price_kurus: 1250 }] });
  repo.saveSettings(src, { low_stock_threshold: 9 });
  const bytes = new Uint8Array(src.serialize());
  src.close();
  return bytes;
}

const restFiles = (dir: string) => readdirSync(dir).filter((n) => n.startsWith("geri-yukleme-"));

describe("restore from a backup file", () => {
  test("replaces all data and saves the old data in backups/ first", () => {
    const { dir, db } = setup();
    repo.createProduct(db, { barcode: "111", name: "Eski ürün", price_kurus: 100 });

    const result = restoreDatabase(db, dir, currentBackup());

    expect(result).toMatchObject({ products: 1, orders: 1 });
    expect(repo.listProducts(db).map((p) => p.name)).toEqual(["Yedekteki ürün"]);
    const product = repo.listProducts(db)[0]!;
    expect(product.stock_qty).toBe(5); // 7 in, 2 sold
    expect(repo.getProductImage(db, product.id)?.data.length).toBe(7);
    expect(repo.listOrders(db)[0]).toMatchObject({ payment_type: "kart", total_kurus: 2500 });
    expect(repo.getSettings(db).low_stock_threshold).toBe(9);
    // New rows still work after the restore (ids and counters come from the backup).
    expect(repo.createProduct(db, { barcode: "222", name: "Yeni", price_kurus: 1 }).id).toBe(product.id + 1);
    expect(repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: product.id, quantity: 1, unit_price_kurus: 1250 }] }).order_no).toBe(2);
    expect((db.query("PRAGMA foreign_keys").get() as { foreign_keys: number }).foreign_keys).toBe(1);

    // The data from before the restore is in backups/.
    const old = new Database(path.join(dir, "backups", result.backup), { readonly: true });
    expect(old.query("SELECT name FROM products").all()).toEqual([{ name: "Eski ürün" }]);
    old.close();
    expect(restFiles(dir)).toEqual([]); // the temporary file is gone
  });

  test("a backup from an old version (1.0 tables) gets the new tables and columns", () => {
    const old = new Database(":memory:");
    old.exec(`
      CREATE TABLE products (id INTEGER PRIMARY KEY, barcode TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        price_kurus INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, order_no INTEGER NOT NULL UNIQUE, total_kurus INTEGER NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE order_lines (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, product_id INTEGER NOT NULL, barcode TEXT NOT NULL,
        name TEXT NOT NULL, unit_price_kurus INTEGER NOT NULL, quantity INTEGER NOT NULL, line_total_kurus INTEGER NOT NULL);
      CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO products VALUES (1, '123', 'Çay', 500, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
      INSERT INTO orders VALUES (1, 1, 1000, '2026-01-02T10:00:00Z');
      INSERT INTO order_lines VALUES (1, 1, 1, '123', 'Çay', 500, 2, 1000);
      INSERT INTO counters VALUES ('order_no', 1);
    `);
    const bytes = new Uint8Array(old.serialize());
    const { dir, db } = setup();

    expect(restoreDatabase(db, dir, bytes)).toMatchObject({ products: 1, orders: 1 });
    expect(repo.listProducts(db)[0]).toMatchObject({ name: "Çay", stock_qty: 0, favorite: 0, category_id: null });
    expect(repo.listOrders(db)[0]).toMatchObject({ payment_type: null, cancelled_at: null });
    expect(repo.listCategories(db).map((c) => c.name).sort()).toEqual(["Balon", "Diğer"]);
    expect(repo.listLabelTypes(db).length).toBe(2);
  });

  test("refuses a file that is not a Tezgah backup and keeps the current data", () => {
    const { dir, db } = setup();
    repo.createProduct(db, { barcode: "111", name: "Kalır", price_kurus: 100 });
    const other = new Database(":memory:");
    other.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT)");
    const otherBytes = new Uint8Array(other.serialize());
    const damaged = currentBackup().slice(0, 600);

    expect(() => restoreDatabase(db, dir, new Uint8Array())).toThrow("boş");
    expect(() => restoreDatabase(db, dir, new TextEncoder().encode("barkod;ad;fiyat\n1;a;2"))).toThrow("Tezgah yedeği değil");
    expect(() => restoreDatabase(db, dir, otherBytes)).toThrow("Tezgah yedeği değil");
    expect(() => restoreDatabase(db, dir, damaged)).toThrow(/bozuk|açılamadı/);

    expect(repo.listProducts(db).map((p) => p.name)).toEqual(["Kalır"]);
    expect(readdirSync(dir)).not.toContain("backups"); // nothing was replaced, so no backup was needed
    expect(restFiles(dir)).toEqual([]);
  });

  test("refuses a backup from a newer version (its extra columns would be lost)", () => {
    const newer = repo.openDatabase(":memory:");
    newer.run("ALTER TABLE products ADD COLUMN future_field TEXT");
    const bytes = new Uint8Array(newer.serialize());
    const { dir, db } = setup();
    repo.createProduct(db, { barcode: "111", name: "Kalır", price_kurus: 100 });

    expect(() => restoreDatabase(db, dir, bytes)).toThrow("daha yeni");
    expect(repo.listProducts(db).map((p) => p.name)).toEqual(["Kalır"]);
    expect(db.query("PRAGMA database_list").all()).toHaveLength(1); // the backup is detached again
  });

  test("POST /api/restore takes the file as the request body", async () => {
    const { dir, db } = setup();
    const routes = apiRoutes(db, { restart() {} }, dir);
    const req = Object.assign(new Request("http://127.0.0.1/api/restore", { method: "POST", body: currentBackup() }), { params: {} });
    const server = { timeout() {} } as unknown as Bun.Server<undefined>;
    const res = await routes["/api/restore"].POST(req, server);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ products: 1, orders: 1, backup: expect.stringMatching(/^tezgah-\d{8}-\d{6}\.db$/) });

    const bad = Object.assign(new Request("http://127.0.0.1/api/restore", { method: "POST", body: "metin" }), { params: {} });
    const refused = await routes["/api/restore"].POST(bad, server);
    expect(refused.status).toBe(400);
  });
});
