import { describe, expect, test } from "bun:test";
import * as repo from "../src/server/db";
import { salesReport } from "../src/server/reports";
import { describeTip, roundUpTotals, tipError, tipKurus, tipShapeError } from "../src/shared/tip";
import { istanbulDay } from "../src/shared/time";

describe("tip arithmetic", () => {
  test("total mode: the tip is the new total minus the order total", () => {
    expect(tipKurus(9500, { mode: "total", value: 10000 })).toBe(500);
    expect(tipError(9500, { mode: "total", value: 10000 })).toBeNull();
  });

  test("amount mode: the tip is the value", () => {
    expect(tipKurus(9500, { mode: "amount", value: 250 })).toBe(250);
    expect(tipError(9500, { mode: "amount", value: 250 })).toBeNull();
  });

  test("no tip is 0 and valid", () => {
    expect(tipKurus(9500, null)).toBe(0);
    expect(tipError(9500, null)).toBeNull();
  });

  test("a new total that is not above the order total is an error (tip 0)", () => {
    expect(tipError(9500, { mode: "total", value: 9500 })).toContain("büyük olmalı");
    expect(tipError(9500, { mode: "total", value: 9000 })).toContain("büyük olmalı");
    expect(tipKurus(9500, { mode: "total", value: 9000 })).toBe(0);
  });

  test("a zero amount is an error", () => {
    expect(tipError(9500, { mode: "amount", value: 0 })).toContain("sıfırdan büyük");
  });

  test("shape check refuses bad modes and values", () => {
    expect(tipShapeError({ mode: "x", value: 1 })).not.toBeNull();
    expect(tipShapeError({ mode: "amount", value: -1 })).not.toBeNull();
    expect(tipShapeError({ mode: "amount", value: 1.5 })).not.toBeNull();
    expect(tipShapeError(null)).not.toBeNull();
    expect(tipShapeError({ mode: "total", value: 100 })).toBeNull();
  });

  test("describeTip", () => {
    expect(describeTip({ mode: "amount", value: 500 })).toBe("+5,00\u00a0₺");
    expect(describeTip({ mode: "total", value: 10000 })).toBe("100,00\u00a0₺ toplam");
  });

  test("roundUpTotals gives the next whole ₺5, ₺10, ₺50, ₺100 without repeats", () => {
    expect(roundUpTotals(9250)).toEqual([9500, 10000]);
    expect(roundUpTotals(4300)).toEqual([4500, 5000, 10000]);
    // An exact amount goes to the next step up.
    expect(roundUpTotals(10000)).toEqual([10500, 11000, 15000, 20000]);
  });
});

function setup() {
  const db = repo.openDatabase(":memory:");
  const tea = repo.createProduct(db, { barcode: "1", name: "Çay", price_kurus: 1000, cost_kurus: 600 }, 50);
  return { db, tea };
}

function errorOf(f: () => unknown): repo.HttpError {
  try {
    f();
  } catch (e) {
    return e as repo.HttpError;
  }
  throw new Error("no error");
}

describe("orders with a tip", () => {
  test("the tip is stored apart; total_kurus stays the goods total", () => {
    const { db, tea } = setup();
    const order = repo.createOrder(db, {
      payment_type: "nakit",
      lines: [{ product_id: tea.id, quantity: 2, unit_price_kurus: 1000 }],
      tip_kurus: 500,
    });
    expect(order).toMatchObject({ total_kurus: 2000, tip_kurus: 500 });
    expect(repo.listOrders(db)[0]).toMatchObject({ total_kurus: 2000, tip_kurus: 500 });
  });

  test("no tip and a zero tip store NULL", () => {
    const { db, tea } = setup();
    const line = { product_id: tea.id, quantity: 1, unit_price_kurus: 1000 };
    expect(repo.createOrder(db, { payment_type: "kart", lines: [line] }).tip_kurus).toBeNull();
    expect(repo.createOrder(db, { payment_type: "kart", lines: [line], tip_kurus: 0 }).tip_kurus).toBeNull();
    expect(repo.createOrder(db, { payment_type: "kart", lines: [line], tip_kurus: null }).tip_kurus).toBeNull();
  });

  test("a negative or decimal tip is refused with 400 and nothing is saved", () => {
    const { db, tea } = setup();
    const line = { product_id: tea.id, quantity: 1, unit_price_kurus: 1000 };
    for (const tip_kurus of [-1, 1.5, "5"]) {
      const e = errorOf(() => repo.createOrder(db, { payment_type: "nakit", lines: [line], tip_kurus }));
      expect(e.status).toBe(400);
    }
    expect(repo.listOrders(db)).toHaveLength(0);
  });

  test("reports count tips in revenue and profit (no cost), not in products; cancelled orders left out", () => {
    const { db, tea } = setup(); // price 1000, cost 600
    const line = { product_id: tea.id, quantity: 1, unit_price_kurus: 1000 };
    repo.createOrder(db, { payment_type: "nakit", lines: [line], tip_kurus: 500 });
    repo.createOrder(db, { payment_type: "kart", lines: [line], tip_kurus: 200 });
    const cancelled = repo.createOrder(db, { payment_type: "nakit", lines: [line], tip_kurus: 1000 });
    repo.cancelOrder(db, cancelled.id);
    const today = istanbulDay();

    const all = salesReport(db, "day", today);
    expect(all.totals).toMatchObject({ revenue_kurus: 2700, profit_kurus: 800 + 700, cost_kurus: 1200, tip_kurus: 700, orders: 2, pieces: 2 });
    expect(all.totals.cancelled_kurus).toBe(1000 + 1000);
    expect(all.products.map((p) => [p.name, p.revenue_kurus, p.profit_kurus])).toEqual([["Çay", 2000, 800]]);
    expect(all.buckets.reduce((s, b) => s + b.revenue_kurus, 0)).toBe(2700);
    expect(all.buckets.reduce((s, b) => s + b.profit_kurus, 0)).toBe(1500);
    expect(all.payments.map((p) => [p.payment_type, p.revenue_kurus, p.profit_kurus])).toEqual([
      ["nakit", 1500, 900],
      ["kart", 1200, 600],
      ["iban", 0, 0],
    ]);

    const cash = salesReport(db, "day", today, "nakit");
    expect(cash.totals).toMatchObject({ revenue_kurus: 1500, profit_kurus: 900, tip_kurus: 500 });
    expect(salesReport(db, "day", today, "kart").totals).toMatchObject({ revenue_kurus: 1200, tip_kurus: 200 });
  });
});
