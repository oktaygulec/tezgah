import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as repo from "../src/server/db";
import { salesReport, withPaidAmounts } from "../src/server/reports";
import { apiRoutes } from "../src/server/routes";
import { istanbulDay } from "../src/shared/time";
import type { OrderWithLines } from "../src/shared/types";

const fresh = () => repo.openDatabase(":memory:");

function setup() {
  const db = fresh();
  const tea = repo.createProduct(db, { barcode: "1", name: "Çay", price_kurus: 1000, cost_kurus: 600 }, 50);
  const pen = repo.createProduct(db, { barcode: "2", name: "Kalem", price_kurus: 500, cost_kurus: 200 }, 50);
  return { db, tea, pen };
}

function errorOf(f: () => unknown): repo.HttpError {
  try {
    f();
  } catch (e) {
    return e as repo.HttpError;
  }
  throw new Error("no error");
}

describe("orders with discounts", () => {
  test("the server computes and stores line and cart discounts; total = net paid", () => {
    const { db, tea, pen } = setup();
    const order = repo.createOrder(db, {
      payment_type: "nakit",
      lines: [
        { product_id: tea.id, quantity: 3, unit_price_kurus: 1000, discount: { kind: "percent", value: 1000 } }, // 3000 − 300
        { product_id: pen.id, quantity: 2, unit_price_kurus: 500, discount: { kind: "amount", value: 150 } }, // 1000 − 150
      ],
      cart_discount: { kind: "percent", value: 1000 }, // 10 % of 3550 = 355
    });
    expect(order.total_kurus).toBe(3550 - 355);
    expect(order).toMatchObject({ cart_discount_kind: "percent", cart_discount_value: 1000, cart_discount_kurus: 355, discount_kurus: 300 + 150 + 355 });
    expect(order.lines.map((l) => [l.line_total_kurus, l.discount_kind, l.discount_value, l.discount_kurus])).toEqual([
      [3000, "percent", 1000, 300],
      [1000, "amount", 150, 150],
    ]);
    expect(repo.listOrders(db)[0]).toMatchObject({ total_kurus: 3195, discount_kurus: 805 });
    // Stock goes down as before.
    expect(repo.getProductByBarcode(db, "1")!.stock_qty).toBe(47);
  });

  test("no discount stores NULL and a zero discount counts as none", () => {
    const { db, tea } = setup();
    const order = repo.createOrder(db, {
      payment_type: "kart",
      lines: [{ product_id: tea.id, quantity: 1, unit_price_kurus: 1000, discount: { kind: "amount", value: 0 } }],
      cart_discount: null,
    });
    expect(order).toMatchObject({ total_kurus: 1000, cart_discount_kind: null, cart_discount_value: null, cart_discount_kurus: null, discount_kurus: 0 });
    expect(order.lines[0]).toMatchObject({ discount_kind: null, discount_value: null, discount_kurus: null });
  });

  test("100 % gives a free order, never a negative one", () => {
    const { db, tea } = setup();
    const order = repo.createOrder(db, {
      payment_type: "nakit",
      lines: [{ product_id: tea.id, quantity: 2, unit_price_kurus: 1000 }],
      cart_discount: { kind: "percent", value: 10000 },
    });
    expect(order.total_kurus).toBe(0);
    expect(order.cart_discount_kurus).toBe(2000);
  });

  test("invalid discounts are refused with 400 and nothing is saved", () => {
    const { db, tea } = setup();
    const line = (discount: unknown) => ({ product_id: tea.id, quantity: 2, unit_price_kurus: 1000, discount });
    const cases: [unknown, unknown, string][] = [
      [{ kind: "percent", value: 10001 }, null, "0 ile 100"],
      [{ kind: "percent", value: -5 }, null, "0 ile 100"],
      [{ kind: "amount", value: 2001 }, null, "büyük olamaz"], // above the line total
      [{ kind: "amount", value: 1.5 }, null, "geçersiz"],
      [{ kind: "free", value: 5 }, null, "türü"],
      ["10", null, "geçersiz"],
      [null, { kind: "amount", value: 2001 }, "Sepet indirimi"],
      [{ kind: "amount", value: 500 }, { kind: "amount", value: 1501 }, "ara toplam"], // cart above the subtotal after line discounts
      [null, { kind: "percent", value: 20000 }, "Sepet indirimi"],
    ];
    for (const [discount, cart_discount, message] of cases) {
      const e = errorOf(() => repo.createOrder(db, { payment_type: "nakit", lines: [line(discount)], cart_discount }));
      expect(e).toBeInstanceOf(repo.HttpError);
      expect(e.status).toBe(400);
      expect(e.message).toContain(message);
    }
    expect(repo.listOrders(db)).toEqual([]);
    expect(repo.getProductByBarcode(db, "1")!.stock_qty).toBe(50);
  });

  test("a changed price is still a 409 before the discount check", () => {
    const { db, tea } = setup();
    const e = errorOf(() =>
      repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: tea.id, quantity: 1, unit_price_kurus: 900, discount: { kind: "amount", value: 950 } }] }),
    );
    expect(e.status).toBe(409);
  });

  test("cancel returns the stock and keeps the discounts for the record", () => {
    const { db, tea } = setup();
    const o = repo.createOrder(db, {
      payment_type: "nakit",
      lines: [{ product_id: tea.id, quantity: 4, unit_price_kurus: 1000, discount: { kind: "percent", value: 2500 } }],
      cart_discount: { kind: "amount", value: 100 },
    });
    expect(repo.getProductByBarcode(db, "1")!.stock_qty).toBe(46);
    const cancelled = repo.cancelOrder(db, o.id);
    expect(repo.getProductByBarcode(db, "1")!.stock_qty).toBe(50);
    expect(cancelled).toMatchObject({ total_kurus: 2900, cart_discount_kurus: 100, discount_kurus: 1100 });
    expect(salesReport(db, "day", istanbulDay(new Date(cancelled.created_at))).totals).toMatchObject({ revenue_kurus: 0, discount_kurus: 0, cancelled_kurus: 2900 });
  });
});

describe("POST /api/orders", () => {
  async function post(db: Database, body: unknown) {
    const routes = apiRoutes(db, { restart() {} }, "/nonexistent");
    const req = Object.assign(new Request("http://127.0.0.1/api/orders", { method: "POST", body: JSON.stringify(body) }), { params: {} });
    const res = await routes["/api/orders"].POST(req, {} as Bun.Server<undefined>);
    return { status: res.status, body: (await res.json()) as OrderWithLines & { error?: string } };
  }

  test("totals sent by the client are ignored: the server prices the order", async () => {
    const { db, tea, pen } = setup();
    const { status, body } = await post(db, {
      payment_type: "kart",
      total_kurus: 1, // tampered
      subtotal_kurus: 1,
      lines: [
        { product_id: tea.id, quantity: 2, unit_price_kurus: 1000, line_total_kurus: 1, discount_kurus: 1999, discount: { kind: "amount", value: 300, kurus: 1999 } },
        { product_id: pen.id, quantity: 1, unit_price_kurus: 500, line_total_kurus: 0, discount_kurus: 500 },
      ],
      cart_discount: { kind: "percent", value: 1000, kurus: 2000 },
      cart_discount_kurus: 2000,
    });
    expect(status).toBe(201);
    // Lines: 2000 − 300 = 1700, 500. Subtotal 2200, cart 10 % = 220, total 1980.
    expect(body.total_kurus).toBe(1980);
    expect(body.cart_discount_kurus).toBe(220);
    expect(body.discount_kurus).toBe(520);
    expect(body.lines.map((l) => [l.line_total_kurus, l.discount_kurus])).toEqual([
      [2000, 300],
      [500, null],
    ]);
    expect(repo.getOrder(db, body.id).total_kurus).toBe(1980);
  });

  test("a bad discount gives a 400 with a Turkish message", async () => {
    const { db, tea } = setup();
    const { status, body } = await post(db, {
      payment_type: "nakit",
      lines: [{ product_id: tea.id, quantity: 1, unit_price_kurus: 1000 }],
      cart_discount: { kind: "amount", value: 5000 },
    });
    expect(status).toBe(400);
    expect(body.error).toContain("Sepet indirimi");
    expect(body.error).toContain("büyük olamaz");
  });
});

describe("migration to 1.10 (discounts)", () => {
  test("a 1.9 database gets the discount columns; old orders show no discount", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tezgah-mig110-"));
    const file = path.join(dir, "old.db");
    const old = new Database(file);
    old.exec(`
      CREATE TABLE products (id INTEGER PRIMARY KEY, barcode TEXT NOT NULL UNIQUE, name TEXT NOT NULL, price_kurus INTEGER NOT NULL,
        stock_qty INTEGER NOT NULL DEFAULT 0, cost_kurus INTEGER, category_id INTEGER, helium_price_kurus INTEGER,
        favorite INTEGER NOT NULL DEFAULT 0, image_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, helium_pricing INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, order_no INTEGER NOT NULL UNIQUE, total_kurus INTEGER NOT NULL, created_at TEXT NOT NULL,
        payment_type TEXT CHECK (payment_type IN ('nakit', 'kart')), cancelled_at TEXT);
      CREATE TABLE order_lines (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, product_id INTEGER NOT NULL, barcode TEXT NOT NULL,
        name TEXT NOT NULL, unit_price_kurus INTEGER NOT NULL, unit_cost_kurus INTEGER, quantity INTEGER NOT NULL, line_total_kurus INTEGER NOT NULL,
        helium INTEGER NOT NULL DEFAULT 0);
      INSERT INTO categories (name, helium_pricing) VALUES ('Balon', 1), ('Diğer', 0);
      INSERT INTO products VALUES (1, '111', 'Eski', 1000, 7, 400, NULL, NULL, 0, NULL, 'x', 'x');
      INSERT INTO orders VALUES (1, 1, 3000, '2026-11-10T09:00:00.000Z', 'nakit', NULL);
      INSERT INTO order_lines VALUES (1, 1, 1, '111', 'Eski', 1000, 400, 3, 3000, 0);
    `);
    old.close();

    const db = repo.openDatabase(file);
    const order = repo.getOrder(db, 1);
    expect(order).toMatchObject({ total_kurus: 3000, cart_discount_kind: null, cart_discount_value: null, cart_discount_kurus: null, discount_kurus: 0 });
    expect(order.lines[0]).toMatchObject({ line_total_kurus: 3000, discount_kind: null, discount_value: null, discount_kurus: null });
    expect(repo.listOrders(db)[0]!.discount_kurus).toBe(0);
    const report = salesReport(db, "month", "2026-11-10");
    expect(report.totals).toMatchObject({ revenue_kurus: 3000, discount_kurus: 0, profit_kurus: 1800 });

    // New orders with discounts work on the migrated database; cancelling the old order gives stock back.
    const added = repo.createOrder(db, {
      payment_type: "kart",
      lines: [{ product_id: 1, quantity: 1, unit_price_kurus: 1000, discount: { kind: "amount", value: 100 } }],
    });
    expect(added.total_kurus).toBe(900);
    repo.cancelOrder(db, 1);
    expect(repo.getProductByBarcode(db, "111")!.stock_qty).toBe(7 - 1 + 3);
    db.close();

    // A second start changes nothing.
    const again = repo.openDatabase(file);
    expect(repo.getOrder(again, added.id).lines[0]!.discount_kurus).toBe(100);
    again.close();
  });
});

describe("reports with discounts", () => {
  const at = (db: Database, id: number, iso: string) => db.query("UPDATE orders SET created_at = ? WHERE id = ?").run(iso, id);

  test("revenue is the net paid; the cart discount is spread over the lines for profit and products", () => {
    const { db, tea, pen } = setup();
    // Lines: tea 3 × 1000 − 10 % = 2700; pen 2 × 500 − ₺1,50 = 850. Subtotal 3550; cart ₺3,55 → spread 270 / 85.
    const o = repo.createOrder(db, {
      payment_type: "nakit",
      lines: [
        { product_id: tea.id, quantity: 3, unit_price_kurus: 1000, discount: { kind: "percent", value: 1000 } },
        { product_id: pen.id, quantity: 2, unit_price_kurus: 500, discount: { kind: "amount", value: 150 } },
      ],
      cart_discount: { kind: "amount", value: 355 },
    });
    at(db, o.id, "2026-11-10T09:00:00.000Z");
    const plain = repo.createOrder(db, { payment_type: "kart", lines: [{ product_id: tea.id, quantity: 1, unit_price_kurus: 1000 }] });
    at(db, plain.id, "2026-11-11T09:00:00.000Z");

    const r = salesReport(db, "month", "2026-11-21");
    expect(r.totals).toMatchObject({
      revenue_kurus: 3195 + 1000,
      discount_kurus: 300 + 150 + 355,
      cost_kurus: 4 * 600 + 2 * 200,
      profit_kurus: 4195 - 2800,
      unknown_cost_revenue_kurus: 0,
      orders: 2,
      pieces: 6,
    });
    const product = (name: string) => r.products.find((p) => p.name === name)!;
    expect([product("Çay").revenue_kurus, product("Çay").profit_kurus]).toEqual([2430 + 1000, 2430 + 1000 - 4 * 600]);
    expect([product("Kalem").revenue_kurus, product("Kalem").profit_kurus]).toEqual([765, 765 - 400]);
    expect(r.payments.find((p) => p.payment_type === "nakit")!.revenue_kurus).toBe(3195);
    expect(r.buckets.find((b) => b.key === "2026-11-10")!.revenue_kurus).toBe(3195);
    // Revenue in the report = the stored order totals.
    expect(r.totals.revenue_kurus).toBe(repo.listOrders(db).reduce((s, x) => s + x.total_kurus, 0));
  });

  test("spread of the cart discount always sums to the cart discount", () => {
    const row = (order_id: number, line_total_kurus: number, line_discount_kurus: number | null, cart_discount_kurus: number | null) => ({
      order_id,
      created_at: "x",
      payment_type: null,
      product_id: 1,
      name: "A",
      barcode: "1",
      quantity: 1,
      line_total_kurus,
      unit_cost_kurus: null,
      line_discount_kurus,
      cart_discount_kurus,
    });
    const lines = withPaidAmounts([row(1, 100, null, 100), row(1, 100, 0, 100), row(1, 100, null, 100), row(2, 999, 999, 0), row(3, 500, null, null)]);
    expect(lines.map((l) => l.paid_kurus)).toEqual([66, 67, 67, 0, 500]);
    expect(lines.slice(0, 3).reduce((s, l) => s + l.discount_kurus, 0)).toBe(100);
  });
});
