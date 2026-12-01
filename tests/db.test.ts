import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { backupDatabase, pruneBackups } from "../src/server/backup";
import * as repo from "../src/server/db";
import { DEFAULT_LABEL_TYPE, FOLDED_LABEL_TYPE } from "../src/shared/labelTypes";
import { DEFAULT_SETTINGS } from "../src/shared/types";

const fresh = () => repo.openDatabase(":memory:");

describe("products", () => {
  test("barcode is unique", () => {
    const db = fresh();
    repo.createProduct(db, { barcode: "111", name: "A", price_kurus: 100 });
    expect(() => repo.createProduct(db, { barcode: "111", name: "B", price_kurus: 100 })).toThrow("zaten kayıtlı");
  });

  test("input validation", () => {
    expect(() => repo.validateProductInput({ barcode: "", name: "A", price_kurus: 1 })).toThrow("Barkod");
    expect(() => repo.validateProductInput({ barcode: "1", name: " ", price_kurus: 1 })).toThrow("adı");
    expect(() => repo.validateProductInput({ barcode: "1", name: "A", price_kurus: 1.5 })).toThrow("Fiyat");
    expect(repo.validateProductInput({ barcode: " 0123 ", name: " Çay ", price_kurus: 5 })).toEqual({
      barcode: "0123",
      name: "Çay",
      price_kurus: 5,
      cost_kurus: null,
      category_id: null,
      helium_price_kurus: null,
    });
    expect(repo.validateProductInput({ barcode: "1", name: "A", price_kurus: 500, cost_kurus: 320 }).cost_kurus).toBe(320);
    expect(() => repo.validateProductInput({ barcode: "1", name: "A", price_kurus: 500, cost_kurus: -1 })).toThrow("Alış fiyatı");
  });

  test("next in-store barcode skips used ones", () => {
    const db = fresh();
    expect(repo.nextBarcode(db)).toBe("2000000000015");
    repo.createProduct(db, { barcode: "2000000000015", name: "A", price_kurus: 1 });
    expect(repo.nextBarcode(db)).toBe("2000000000022");
  });
});

describe("orders", () => {
  test("order copies name and price; later price changes do not alter it", () => {
    const db = fresh();
    const tea = repo.createProduct(db, { barcode: "111", name: "Çay", price_kurus: 1250 });
    const order = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: tea.id, quantity: 3, unit_price_kurus: 1250 }] });
    expect(order.order_no).toBe(1);
    expect(order.total_kurus).toBe(3750);
    repo.updateProduct(db, tea.id, { barcode: "111", name: "Çay (yeni)", price_kurus: 2000 });
    const again = repo.getOrder(db, order.id);
    expect(again.lines[0]).toMatchObject({ name: "Çay", unit_price_kurus: 1250, quantity: 3, line_total_kurus: 3750 });
    const second = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: tea.id, quantity: 1, unit_price_kurus: 2000 }] });
    expect(second.order_no).toBe(2);
  });

  test("refuses an order when the price changed after scanning", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "111", name: "Çay", price_kurus: 1250 });
    expect(() => repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 1, unit_price_kurus: 1000 }] })).toThrow(
      "Fiyatı değişen",
    );
    expect(repo.listOrders(db)).toEqual([]);
  });

  test("refuses an empty order", () => {
    expect(() => repo.createOrder(fresh(), { payment_type: "nakit", lines: [] })).toThrow("boş");
  });

  test("a product on an order cannot be deleted", () => {
    const db = fresh();
    const a = repo.createProduct(db, { barcode: "1", name: "A", price_kurus: 1 });
    const b = repo.createProduct(db, { barcode: "2", name: "B", price_kurus: 1 });
    repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: a.id, quantity: 1, unit_price_kurus: 1 }] });
    expect(() => repo.deleteProduct(db, a.id)).toThrow("silinemez");
    repo.deleteProduct(db, b.id);
    expect(repo.listProducts(db).map((p) => p.name)).toEqual(["A"]);
  });

  test("day filter uses Istanbul days", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "A", price_kurus: 1 });
    const o = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 1, unit_price_kurus: 1 }] });
    // 2026-01-01 22:30 UTC = 2026-01-02 01:30 in Istanbul
    db.query("UPDATE orders SET created_at = ? WHERE id = ?").run("2026-01-01T22:30:00.000Z", o.id);
    expect(repo.listOrders(db, "2026-01-01")).toEqual([]);
    expect(repo.listOrders(db, "2026-01-02").map((x) => x.id)).toEqual([o.id]);
    expect(() => repo.listOrders(db, "bad")).toThrow();
  });
});

describe("CSV import", () => {
  test("adds new products, updates known barcodes, reports bad rows", () => {
    const db = fresh();
    repo.createProduct(db, { barcode: "111", name: "Eski", price_kurus: 100 });
    const result = repo.importProductsCsv(db, "barkod;ad;fiyat\n111;Yeni ad;2,00\n222;Kalem;3.50\n333;Bozuk;x\n");
    expect(result.added).toBe(1);
    expect(result.updated).toBe(1);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]!.line).toBe(4);
    expect(repo.getProductByBarcode(db, "111")).toMatchObject({ name: "Yeni ad", price_kurus: 200 });
  });
});

describe("settings", () => {
  test("defaults, save and validation", () => {
    const db = fresh();
    const first = repo.listLabelTypes(db)[0]!;
    // A new database chooses its first label type.
    expect(repo.getSettings(db)).toEqual({ ...DEFAULT_SETTINGS, label_type_id: first.id });
    expect(repo.saveSettings(db, { print_offset_x_mm: 2.5, unknown_key: 1 }).print_offset_x_mm).toBe(2.5);
    expect(repo.getSettings(db).print_offset_x_mm).toBe(2.5);
    expect(repo.getSettings(db)).not.toHaveProperty("unknown_key");
    expect(() => repo.saveSettings(db, { print_density: 7.5 })).toThrow("tam sayı");
    expect(() => repo.saveSettings(db, { print_offset_x_mm: -11 })).toThrow("Sağa kaydır");
    expect(() => repo.saveSettings(db, { printer_language: "zpl" })).toThrow("Yazıcı dili");
    expect(() => repo.saveSettings(db, { label_type_id: 999 })).toThrow("Etiket tipi bulunamadı");
    expect(repo.saveSettings(db, { printer_name: "Argox OS-214EX PPLA", printer_language: "ppla" }).printer_language).toBe("ppla");
  });
});

describe("label types", () => {
  test("a new database has a standard and a folded type", () => {
    const db = fresh();
    const types = repo.listLabelTypes(db);
    expect(types.map((t) => t.name)).toEqual(["Standart 40×30", "Takı 45×10 (katlanır)"]);
    expect(types[0]).toMatchObject({ ...DEFAULT_LABEL_TYPE, id: types[0]!.id });
    expect(types[1]).toMatchObject({ ...FOLDED_LABEL_TYPE, id: types[1]!.id });
    expect(repo.currentLabelType(db).id).toBe(types[0]!.id);
  });

  test("an update from 1.9 turns the old label settings into the first type", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tezgah-test-"));
    const file = path.join(dir, "tezgah.db");
    // A 1.9 database: the label settings are rows in the settings table.
    const old = new Database(file, { create: true });
    old.run("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const rows: Record<string, unknown> = {
      label_width_mm: 60,
      label_height_mm: 30,
      label_margin_mm: 2,
      label_gap_mm: 3,
      show_name: false,
      barcode_height_mm: 12,
      price_font_pt: 20,
      printer_name: "Xprinter XP-470B",
      print_density: 10,
    };
    for (const [key, value] of Object.entries(rows)) old.query("INSERT INTO settings VALUES (?, ?)").run(key, JSON.stringify(value));
    old.close();

    const db = repo.openDatabase(file);
    const [first, second] = repo.listLabelTypes(db);
    expect(first).toMatchObject({
      name: "Standart 60×30",
      layout: "standart",
      width_mm: 60,
      height_mm: 30,
      paper_width_mm: 60,
      print_x_mm: 0,
      margin_mm: 2,
      gap_mm: 3,
      show_name: false,
      show_price: true,
      barcode_height_mm: 12,
      name_font_pt: 8,
      price_font_pt: 20,
      digits_font_pt: 7,
    });
    expect(second!.name).toBe("Takı 45×10 (katlanır)");
    const settings = repo.getSettings(db);
    expect(settings).toMatchObject({ label_type_id: first!.id, printer_name: "Xprinter XP-470B", print_density: 10, printer_language: "tspl" });
    db.close();
    // A second start does not add the types again.
    const again = repo.openDatabase(file);
    expect(repo.listLabelTypes(again)).toHaveLength(2);
    again.close();
  });

  test("create, update, validation and delete", () => {
    const db = fresh();
    const [standard, folded] = repo.listLabelTypes(db);
    const created = repo.createLabelType(db, { ...FOLDED_LABEL_TYPE, name: "  Küpe 30×8  ", width_mm: 30, height_mm: 8, paper_width_mm: 70 });
    expect(created).toMatchObject({ name: "Küpe 30×8", width_mm: 30, paper_width_mm: 70, layout: "katlanir" });
    // Missing fields keep their value.
    expect(repo.updateLabelType(db, created.id, { gap_mm: 3 })).toMatchObject({ name: "Küpe 30×8", gap_mm: 3, width_mm: 30 });
    expect(() => repo.updateLabelType(db, created.id, { name: "standart 40×30" })).toThrow("zaten var");
    expect(() => repo.updateLabelType(db, created.id, { paper_width_mm: 20 })).toThrow("Rulo genişliği");
    expect(() => repo.updateLabelType(db, created.id, { layout: "yan" })).toThrow("düzeni");
    expect(() => repo.createLabelType(db, { name: "" })).toThrow("ad verin");
    expect(() => repo.updateLabelType(db, 999, { gap_mm: 3 })).toThrow("bulunamadı");

    // Deleting the chosen type chooses the first remaining one.
    repo.saveSettings(db, { label_type_id: created.id });
    repo.deleteLabelType(db, created.id);
    expect(repo.getSettings(db).label_type_id).toBe(standard!.id);
    repo.deleteLabelType(db, folded!.id);
    expect(() => repo.deleteLabelType(db, standard!.id)).toThrow("Son etiket tipi");
  });
});

describe("backups", () => {
  test("writes a backup file and keeps the newest 30", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tezgah-test-"));
    const backups = path.join(dir, "backups");
    const db = repo.openDatabase(path.join(dir, "tezgah.db"));
    const file = backupDatabase(db, dir);
    expect(readdirSync(backups)).toContain(path.basename(file));
    for (let i = 0; i < 35; i++) writeFileSync(path.join(backups, `tezgah-20200101-0000${String(i).padStart(2, "0")}.db`), "");
    writeFileSync(path.join(backups, "other.txt"), "");
    pruneBackups(backups);
    const left = readdirSync(backups).filter((n) => n.endsWith(".db"));
    expect(left).toHaveLength(30);
    expect(left).toContain(path.basename(file)); // the newest stays
    expect(readdirSync(backups)).toContain("other.txt"); // unrelated files stay
  });
});

describe("order cancel", () => {
  test("cancel marks the order and keeps its lines; a second cancel is refused", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "A", price_kurus: 500 });
    const o = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 2, unit_price_kurus: 500 }] });
    expect(o.cancelled_at).toBeNull();
    const cancelled = repo.cancelOrder(db, o.id);
    expect(cancelled.cancelled_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(cancelled.lines).toHaveLength(1);
    expect(cancelled.total_kurus).toBe(1000);
    expect(() => repo.cancelOrder(db, o.id)).toThrow("zaten iptal");
    expect(() => repo.cancelOrder(db, 999)).toThrow("bulunamadı");
    // A product on a cancelled order is still on an order: it cannot be deleted.
    expect(() => repo.deleteProduct(db, p.id)).toThrow("silinemez");
  });

  test("only a cancelled order can be deleted; delete removes its lines", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "A", price_kurus: 500 });
    const o = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 1, unit_price_kurus: 500 }] });
    expect(() => repo.deleteOrder(db, o.id)).toThrow("Önce siparişi iptal edin");
    repo.cancelOrder(db, o.id);
    repo.deleteOrder(db, o.id);
    expect(repo.listOrders(db)).toEqual([]);
    expect((db.query("SELECT COUNT(*) AS n FROM order_lines").get() as { n: number }).n).toBe(0);
    expect(() => repo.deleteOrder(db, o.id)).toThrow("bulunamadı");
    // Order numbers are never used again, even after the newest order is deleted.
    const next = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 1, unit_price_kurus: 500 }] });
    expect(next.order_no).toBe(o.order_no + 1);
  });

  test("old databases get the cancelled_at column", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tezgah-migrate-"));
    const file = path.join(dir, "old.db");
    const old = new Database(file);
    old.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY, order_no INTEGER NOT NULL UNIQUE, total_kurus INTEGER NOT NULL, created_at TEXT NOT NULL)");
    old.exec("INSERT INTO orders VALUES (1, 1, 100, '2026-01-01T00:00:00.000Z')");
    old.close();
    const db = repo.openDatabase(file);
    expect(repo.listOrders(db)[0]).toMatchObject({ order_no: 1, cancelled_at: null, payment_type: null });
  });
});

describe("payment type", () => {
  const line = (product_id: number) => ({ product_id, quantity: 1, unit_price_kurus: 500 });

  test("is stored and returned", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "Kalem", price_kurus: 500 }, 10);
    const cash = repo.createOrder(db, { payment_type: "nakit", lines: [line(p.id)] });
    const card = repo.createOrder(db, { payment_type: "kart", lines: [line(p.id)] });
    expect(cash.payment_type).toBe("nakit");
    expect(repo.getOrder(db, card.id).payment_type).toBe("kart");
    expect(repo.listOrders(db).map((o) => o.payment_type)).toEqual(["kart", "nakit"]);
  });

  test("a missing or unknown payment type is rejected and no order is saved", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "Kalem", price_kurus: 500 }, 10);
    for (const payment_type of [undefined, null, "", "cek", "NAKIT", 1]) {
      let error: unknown;
      try {
        repo.createOrder(db, { payment_type, lines: [line(p.id)] });
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(repo.HttpError);
      expect((error as repo.HttpError).status).toBe(400);
      expect((error as Error).message).toContain("Ödeme türü");
    }
    expect(repo.listOrders(db)).toEqual([]);
    expect(repo.getProductByBarcode(db, "1")!.stock_qty).toBe(10);
  });

  test("the database refuses an unknown payment type", () => {
    const db = fresh();
    expect(() => db.exec("INSERT INTO orders (order_no, total_kurus, created_at, payment_type) VALUES (1, 1, 'x', 'cek')")).toThrow();
  });

  test("the payment type of a saved order can be changed", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "Kalem", price_kurus: 500 }, 10);
    const o = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 2, unit_price_kurus: 500 }] });
    const stock = () => repo.getProductByBarcode(db, "1")!.stock_qty;
    expect(stock()).toBe(8);

    const changed = repo.updateOrderPayment(db, o.id, { payment_type: "kart" });
    expect(changed).toMatchObject({ id: o.id, order_no: o.order_no, payment_type: "kart", total_kurus: 1000, cancelled_at: null });
    expect(changed.lines).toEqual(o.lines);
    expect(stock()).toBe(8);
    expect(repo.listOrders(db, undefined, "nakit")).toEqual([]);
    expect(repo.listOrders(db, undefined, "kart").map((x) => x.id)).toEqual([o.id]);

    // The same value again is not an error.
    expect(repo.updateOrderPayment(db, o.id, { payment_type: "kart" }).payment_type).toBe("kart");

    // A cancelled order can be changed; the stock stays as the cancel left it.
    repo.cancelOrder(db, o.id);
    expect(stock()).toBe(10);
    const cancelled = repo.updateOrderPayment(db, o.id, { payment_type: "nakit" });
    expect(cancelled.payment_type).toBe("nakit");
    expect(cancelled.cancelled_at).not.toBeNull();
    expect(stock()).toBe(10);
  });

  test("an old order without a payment type gets one", () => {
    const db = fresh();
    db.exec("INSERT INTO orders (order_no, total_kurus, created_at) VALUES (1, 100, '2026-01-01T00:00:00.000Z')");
    const id = repo.listOrders(db)[0]!.id;
    expect(repo.getOrder(db, id).payment_type).toBeNull();
    expect(repo.updateOrderPayment(db, id, { payment_type: "nakit" })).toMatchObject({ payment_type: "nakit", total_kurus: 100 });
  });

  test("changing the payment type: bad value 400, unknown order 404", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "Kalem", price_kurus: 500 }, 10);
    const o = repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 1, unit_price_kurus: 500 }] });
    const status = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return (e as repo.HttpError).status;
      }
      return 0;
    };
    for (const input of [{}, { payment_type: "cek" }, { payment_type: null }, null]) {
      expect(status(() => repo.updateOrderPayment(db, o.id, input))).toBe(400);
    }
    expect(repo.getOrder(db, o.id).payment_type).toBe("nakit");
    expect(status(() => repo.updateOrderPayment(db, 999, { payment_type: "kart" }))).toBe(404);
  });

  test("list filter by payment type, with and without a day", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "Kalem", price_kurus: 500 }, 10);
    const at = (id: number, iso: string) => db.query("UPDATE orders SET created_at = ? WHERE id = ?").run(iso, id);
    const a = repo.createOrder(db, { payment_type: "nakit", lines: [line(p.id)] });
    const b = repo.createOrder(db, { payment_type: "kart", lines: [line(p.id)] });
    const c = repo.createOrder(db, { payment_type: "nakit", lines: [line(p.id)] });
    at(a.id, "2026-11-10T09:00:00.000Z");
    at(b.id, "2026-11-10T10:00:00.000Z");
    at(c.id, "2026-11-11T09:00:00.000Z");
    db.exec("INSERT INTO orders (order_no, total_kurus, created_at) VALUES (99, 100, '2026-11-10T11:00:00.000Z')"); // old order, no type

    const nos = (orders: { order_no: number }[]) => orders.map((o) => o.order_no);
    expect(nos(repo.listOrders(db))).toEqual([99, c.order_no, b.order_no, a.order_no]);
    expect(nos(repo.listOrders(db, undefined, "nakit"))).toEqual([c.order_no, a.order_no]);
    expect(nos(repo.listOrders(db, undefined, "kart"))).toEqual([b.order_no]);
    expect(nos(repo.listOrders(db, "2026-11-10"))).toEqual([99, b.order_no, a.order_no]);
    expect(nos(repo.listOrders(db, "2026-11-10", "nakit"))).toEqual([a.order_no]);
    expect(nos(repo.listOrders(db, "2026-11-11", "kart"))).toEqual([]);
    expect(() => repo.listOrders(db, undefined, "cek")).toThrow("Ödeme türü geçersiz");
  });
});

describe("categories and helium prices", () => {
  const balloon = (db: ReturnType<typeof fresh>) => repo.listCategories(db).find((c) => c.name === "Balon")!;

  test("a new database has Balon (helium) and Diğer", () => {
    const db = fresh();
    expect(repo.listCategories(db).map((c) => [c.name, c.helium_pricing])).toEqual([
      ["Balon", 1],
      ["Diğer", 0],
    ]);
  });

  test("a balloon needs a helium price; other categories drop it", () => {
    const db = fresh();
    const b = balloon(db);
    const other = repo.listCategories(db).find((c) => c.name === "Diğer")!;
    expect(() => repo.createProduct(db, { barcode: "1", name: "Kalp balon", price_kurus: 10000, category_id: b.id })).toThrow("helyumlu fiyat");
    const p = repo.createProduct(db, { barcode: "1", name: "Kalp balon", price_kurus: 10000, category_id: b.id, helium_price_kurus: 40000 });
    expect(p.helium_price_kurus).toBe(40000);
    const moved = repo.updateProduct(db, p.id, { barcode: "1", name: "Kalp balon", price_kurus: 10000, category_id: other.id, helium_price_kurus: 40000 });
    expect(moved.helium_price_kurus).toBeNull();
    expect(() => repo.createProduct(db, { barcode: "2", name: "X", price_kurus: 1, category_id: 999 })).toThrow("kategori");
  });

  test("an order line with helium uses the helium price", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "Kalp balon", price_kurus: 10000, category_id: balloon(db).id, helium_price_kurus: 40000 });
    const plain = repo.createProduct(db, { barcode: "2", name: "Kalem", price_kurus: 500 });
    const order = repo.createOrder(db, {
      payment_type: "kart",
      lines: [
        { product_id: p.id, quantity: 2, unit_price_kurus: 40000, helium: true },
        { product_id: p.id, quantity: 1, unit_price_kurus: 10000 },
      ],
    });
    expect(order.total_kurus).toBe(90000);
    expect(order.lines.map((l) => [l.helium, l.unit_price_kurus])).toEqual([
      [1, 40000],
      [0, 10000],
    ]);
    expect(repo.listProducts(db).find((x) => x.id === p.id)!.stock_qty).toBe(-3);
    expect(() => repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: p.id, quantity: 1, unit_price_kurus: 10000, helium: true }] })).toThrow("Fiyatı değişen");
    expect(() => repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: plain.id, quantity: 1, unit_price_kurus: 500, helium: true }] })).toThrow("helyumlu fiyatı yok");
  });

  test("turning off helium pricing clears the helium prices; a used category cannot be deleted", () => {
    const db = fresh();
    const b = balloon(db);
    const p = repo.createProduct(db, { barcode: "1", name: "Balon", price_kurus: 100, category_id: b.id, helium_price_kurus: 400 });
    expect(() => repo.createCategory(db, { name: "balon", helium_pricing: false })).toThrow("zaten var");
    repo.updateCategory(db, b.id, { name: "Balonlar", helium_pricing: false });
    expect(repo.listProducts(db).find((x) => x.id === p.id)!.helium_price_kurus).toBeNull();
    expect(() => repo.deleteCategory(db, b.id)).toThrow("1 ürün");
    const empty = repo.createCategory(db, { name: "Kırtasiye", helium_pricing: false });
    repo.deleteCategory(db, empty.id);
    expect(repo.listCategories(db).map((c) => c.name)).toEqual(["Balonlar", "Diğer"]);
  });
});

describe("favorites and photos", () => {
  test("favorite is kept when an update does not send it", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "A", price_kurus: 1, favorite: true });
    expect(p.favorite).toBe(1);
    expect(repo.updateProduct(db, p.id, { barcode: "1", name: "B", price_kurus: 1 }).favorite).toBe(1);
    expect(repo.setFavorite(db, p.id, false).favorite).toBe(0);
    expect(() => repo.setFavorite(db, p.id, "yes")).toThrow("Favori");
  });

  test("stores a photo, refuses other files, deletes it with the product", () => {
    const db = fresh();
    const p = repo.createProduct(db, { barcode: "1", name: "A", price_kurus: 1 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const saved = repo.setProductImage(db, p.id, jpeg);
    expect(saved.image_at).not.toBeNull();
    expect(repo.getProductImage(db, p.id)!.mime).toBe("image/jpeg");
    expect(() => repo.setProductImage(db, p.id, new TextEncoder().encode("<svg/>"))).toThrow("JPEG");
    expect(repo.deleteProductImage(db, p.id).image_at).toBeNull();
    repo.setProductImage(db, p.id, jpeg);
    repo.deleteProduct(db, p.id);
    expect(repo.getProductImage(db, p.id)).toBeNull();
  });
});

describe("migration to 1.5", () => {
  test("a 1.4 database gets the new columns and the two categories", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tezgah-mig-"));
    const file = path.join(dir, "old.db");
    const old = new Database(file);
    old.exec(`
      CREATE TABLE products (id INTEGER PRIMARY KEY, barcode TEXT NOT NULL UNIQUE, name TEXT NOT NULL, price_kurus INTEGER NOT NULL,
        stock_qty INTEGER NOT NULL DEFAULT 0, cost_kurus INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, order_no INTEGER NOT NULL UNIQUE, total_kurus INTEGER NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT);
      CREATE TABLE order_lines (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, product_id INTEGER NOT NULL, barcode TEXT NOT NULL,
        name TEXT NOT NULL, unit_price_kurus INTEGER NOT NULL, unit_cost_kurus INTEGER, quantity INTEGER NOT NULL, line_total_kurus INTEGER NOT NULL);
      INSERT INTO products VALUES (1, '111', 'Eski', 100, 3, NULL, 'x', 'x');
    `);
    old.close();
    const db = repo.openDatabase(file);
    expect(repo.listProducts(db)[0]).toMatchObject({ name: "Eski", category_id: null, helium_price_kurus: null, favorite: 0, image_at: null });
    expect(repo.listCategories(db).map((c) => c.name)).toEqual(["Balon", "Diğer"]);
    db.close();
    // A second start does not add the categories again.
    expect(repo.listCategories(repo.openDatabase(file))).toHaveLength(2);
  });
});
