import { describe, expect, test } from "bun:test";
import * as repo from "../src/server/db";
import { lowStock, salesReport } from "../src/server/reports";
import { addDays, bucketKey, bucketsFor, istanbulMidnightUtc, percentChange, periodFor, shiftPeriod } from "../src/shared/report";
import { istanbulDay } from "../src/shared/time";
import type { PaymentType } from "../src/shared/types";

describe("periods (Istanbul time)", () => {
  test("day, week (Monday start), month, year", () => {
    expect(periodFor("day", "2026-11-21")).toMatchObject({ start: "2026-11-21", end: "2026-11-22", label: "21 Kasım 2026" });
    // 2026-11-21 is a Saturday; its week is Monday 16th to Sunday 22nd.
    expect(periodFor("week", "2026-11-21")).toMatchObject({ start: "2026-11-16", end: "2026-11-23" });
    expect(periodFor("week", "2026-11-23").start).toBe("2026-11-23");
    expect(periodFor("month", "2026-02-14")).toMatchObject({ start: "2026-02-01", end: "2026-03-01", label: "Şubat 2026" });
    expect(periodFor("year", "2026-07-01")).toMatchObject({ start: "2026-01-01", end: "2027-01-01", label: "2026" });
    expect(() => periodFor("day", "2026-13-40")).toThrow("Geçersiz tarih");
  });

  test("previous and next period", () => {
    expect(shiftPeriod(periodFor("month", "2026-01-15"), -1).label).toBe("Aralık 2025");
    expect(shiftPeriod(periodFor("week", "2026-11-21"), 1).start).toBe("2026-11-23");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });

  test("buckets and bucket keys", () => {
    expect(bucketsFor(periodFor("day", "2026-11-21"))).toHaveLength(24);
    expect(bucketsFor(periodFor("week", "2026-11-21")).map((b) => b.label)[0]).toBe("Pzt 16 Kas");
    expect(bucketsFor(periodFor("month", "2026-02-01"))).toHaveLength(28);
    expect(bucketsFor(periodFor("year", "2026-02-01"))[11]).toEqual({ key: "2026-12", label: "Aralık" });
    // 22:30 UTC on 31 Dec is 01:30 on 1 Jan in Istanbul.
    expect(bucketKey("day", "2025-12-31T22:30:00.000Z")).toBe("01");
    expect(bucketKey("month", "2025-12-31T22:30:00.000Z")).toBe("2026-01-01");
    expect(bucketKey("year", "2025-12-31T22:30:00.000Z")).toBe("2026-01");
    expect(istanbulMidnightUtc("2026-01-01")).toBe("2025-12-31T21:00:00.000Z");
  });

  test("percent change", () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(10, 0)).toBeNull();
  });
});

describe("sales report", () => {
  function setup() {
    const db = repo.openDatabase(":memory:");
    const tea = repo.createProduct(db, { barcode: "1", name: "Çay", price_kurus: 1000, cost_kurus: 600 }, 50);
    const pen = repo.createProduct(db, { barcode: "2", name: "Kalem", price_kurus: 500 }, 50); // no purchase price
    const order = (lines: [number, number, number][], at: string, payment_type: PaymentType = "nakit") => {
      const o = repo.createOrder(db, { payment_type, lines: lines.map(([product_id, quantity, unit_price_kurus]) => ({ product_id, quantity, unit_price_kurus })) });
      db.query("UPDATE orders SET created_at = ? WHERE id = ?").run(at, o.id);
      return o;
    };
    return { db, tea, pen, order };
  }

  test("totals, profit with known costs only, cancelled orders left out", () => {
    const { db, tea, pen, order } = setup();
    order([[tea.id, 2, 1000], [pen.id, 1, 500]], "2026-11-10T09:00:00.000Z"); // 12:00 Istanbul
    order([[tea.id, 1, 1000]], "2026-11-10T20:30:00.000Z"); // 23:30 Istanbul, same day
    const cancelled = order([[tea.id, 5, 1000]], "2026-11-10T10:00:00.000Z");
    repo.cancelOrder(db, cancelled.id);
    order([[tea.id, 4, 1000]], "2026-10-05T10:00:00.000Z"); // previous month

    const r = salesReport(db, "month", "2026-11-21");
    expect(r.period.label).toBe("Kasım 2026");
    expect(r.totals).toEqual({
      revenue_kurus: 3500,
      discount_kurus: 0,
      cost_kurus: 1800,
      profit_kurus: 1200,
      unknown_cost_revenue_kurus: 500,
      orders: 2,
      pieces: 4,
      cancelled_orders: 1,
      cancelled_kurus: 5000,
      tip_kurus: 0,
    });
    expect(r.previous_totals.revenue_kurus).toBe(4000);
    expect(r.products.map((p) => [p.name, p.pieces, p.profit_kurus, p.unknown_cost])).toEqual([
      ["Çay", 3, 1200, false],
      ["Kalem", 1, 0, true],
    ]);
    const day10 = r.buckets.find((b) => b.key === "2026-11-10")!;
    expect([day10.revenue_kurus, day10.orders, day10.pieces]).toEqual([3500, 2, 4]);

    const day = salesReport(db, "day", "2026-11-10");
    expect(day.buckets.find((b) => b.key === "23")!.revenue_kurus).toBe(1000);
    expect(day.buckets.find((b) => b.key === "12")!.revenue_kurus).toBe(2500);
  });

  test("the purchase price is copied at sale time", () => {
    const { db, tea, order } = setup();
    order([[tea.id, 1, 1000]], "2026-11-10T09:00:00.000Z");
    repo.updateProduct(db, tea.id, { barcode: "1", name: "Çay", price_kurus: 1000, cost_kurus: 900 });
    expect(salesReport(db, "month", "2026-11-01").totals.profit_kurus).toBe(400);
  });

  test("unsold products and stock value", () => {
    const { db, tea, pen, order } = setup();
    order([[tea.id, 1, 1000]], "2026-11-10T09:00:00.000Z");
    const r = salesReport(db, "month", "2026-11-01");
    expect(r.unsold.map((u) => u.product_id)).toEqual([pen.id]);
    // tea: 49 in stock at 600 cost / 1000 price; pen: 50 at no cost / 500 price
    expect(r.stock).toEqual({ pieces: 99, cost_value_kurus: 49 * 600, sale_value_kurus: 49 * 1000 + 50 * 500, products_without_cost: 1 });
  });

  test("sales by payment type", () => {
    const { db, tea, pen, order } = setup();
    order([[tea.id, 2, 1000], [pen.id, 1, 500]], "2026-11-10T09:00:00.000Z", "kart"); // profit 800 (pen cost unknown)
    order([[tea.id, 1, 1000]], "2026-11-11T09:00:00.000Z", "kart"); // profit 400
    const cancelled = order([[tea.id, 3, 1000]], "2026-11-12T09:00:00.000Z", "nakit");
    repo.cancelOrder(db, cancelled.id);
    order([[pen.id, 2, 500]], "2026-10-05T10:00:00.000Z", "nakit"); // previous month

    const r = salesReport(db, "month", "2026-11-21");
    // No nakit sales left after the cancel, but the row stays. No old orders, so no null row.
    expect(r.payments).toEqual([
      { payment_type: "nakit", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
      { payment_type: "kart", orders: 2, revenue_kurus: 3500, profit_kurus: 1200 },
      { payment_type: "iban", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
    ]);
    expect(r.payments.reduce((s, p) => s + p.revenue_kurus, 0)).toBe(r.totals.revenue_kurus);
    expect(r.payments.reduce((s, p) => s + p.profit_kurus, 0)).toBe(r.totals.profit_kurus);
    expect(r.previous_payments).toEqual([
      { payment_type: "nakit", orders: 1, revenue_kurus: 1000, profit_kurus: 0 },
      { payment_type: "kart", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
      { payment_type: "iban", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
    ]);

    // An empty period still has both rows.
    expect(salesReport(db, "month", "2026-01-01").payments).toEqual([
      { payment_type: "nakit", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
      { payment_type: "kart", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
      { payment_type: "iban", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
    ]);
  });

  test("old orders without a payment type get a null row at the end", () => {
    const { db, tea, order } = setup();
    const old = order([[tea.id, 1, 1000]], "2026-11-10T09:00:00.000Z");
    db.query("UPDATE orders SET payment_type = NULL WHERE id = ?").run(old.id);
    order([[tea.id, 2, 1000]], "2026-11-11T09:00:00.000Z", "nakit");
    const r = salesReport(db, "month", "2026-11-21");
    expect(r.payments).toEqual([
      { payment_type: "nakit", orders: 1, revenue_kurus: 2000, profit_kurus: 800 },
      { payment_type: "kart", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
      { payment_type: "iban", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
      { payment_type: null, orders: 1, revenue_kurus: 1000, profit_kurus: 400 },
    ]);
    // A cancelled old order does not add a null row.
    const oldCancelled = order([[tea.id, 1, 1000]], "2026-10-10T09:00:00.000Z");
    db.query("UPDATE orders SET payment_type = NULL WHERE id = ?").run(oldCancelled.id);
    repo.cancelOrder(db, oldCancelled.id);
    expect(salesReport(db, "month", "2026-11-21").previous_payments.map((p) => p.payment_type)).toEqual(["nakit", "kart", "iban"]);
  });

  test("a payment filter counts only orders of that type", () => {
    const { db, tea, pen, order } = setup();
    order([[tea.id, 2, 1000], [pen.id, 1, 500]], "2026-11-10T09:00:00.000Z", "kart"); // 2500, profit 800
    order([[tea.id, 1, 1000]], "2026-11-10T10:00:00.000Z", "nakit"); // 1000, profit 400
    order([[pen.id, 3, 500]], "2026-11-11T09:00:00.000Z", "nakit"); // 1500, cost unknown
    const cancelledCard = order([[tea.id, 5, 1000]], "2026-11-12T09:00:00.000Z", "kart");
    repo.cancelOrder(db, cancelledCard.id);
    const cancelledCash = order([[tea.id, 1, 1000]], "2026-11-12T10:00:00.000Z", "nakit");
    repo.cancelOrder(db, cancelledCash.id);
    const old = order([[tea.id, 1, 1000]], "2026-11-13T09:00:00.000Z"); // old order without a type
    db.query("UPDATE orders SET payment_type = NULL WHERE id = ?").run(old.id);
    order([[tea.id, 4, 1000]], "2026-10-05T10:00:00.000Z", "kart"); // previous month
    order([[tea.id, 1, 1000]], "2026-10-06T10:00:00.000Z", "nakit");

    const all = salesReport(db, "month", "2026-11-21");
    const cash = salesReport(db, "month", "2026-11-21", "nakit");
    const card = salesReport(db, "month", "2026-11-21", "kart");
    expect(all.payment).toBeNull();
    expect(salesReport(db, "month", "2026-11-21", "").payment).toBeNull();
    expect(cash.payment).toBe("nakit");

    expect(all.totals.revenue_kurus).toBe(6000);
    expect(cash.totals).toEqual({
      revenue_kurus: 2500,
      discount_kurus: 0,
      cost_kurus: 600,
      profit_kurus: 400,
      unknown_cost_revenue_kurus: 1500,
      orders: 2,
      pieces: 4,
      cancelled_orders: 1,
      cancelled_kurus: 1000,
      tip_kurus: 0,
    });
    expect(card.totals).toMatchObject({ revenue_kurus: 2500, profit_kurus: 800, orders: 1, pieces: 3, cancelled_orders: 1, cancelled_kurus: 5000 });
    expect(all.totals).toMatchObject({ cancelled_orders: 2, cancelled_kurus: 6000 });
    // The old untyped order (1000) is only in the report without a filter.
    expect(cash.totals.revenue_kurus + card.totals.revenue_kurus).toBe(all.totals.revenue_kurus - 1000);

    expect(cash.previous_totals.revenue_kurus).toBe(1000);
    expect(card.previous_totals.revenue_kurus).toBe(4000);

    const bucket = (r: typeof all, key: string) => r.buckets.find((b) => b.key === key)!;
    expect([bucket(cash, "2026-11-10").revenue_kurus, bucket(cash, "2026-11-10").orders]).toEqual([1000, 1]);
    expect(bucket(card, "2026-11-11").revenue_kurus).toBe(0);
    expect(bucket(cash, "2026-11-13").revenue_kurus).toBe(0);
    expect(card.products.map((p) => [p.name, p.pieces])).toEqual([["Çay", 2], ["Kalem", 1]]);
    expect(cash.products.map((p) => [p.name, p.pieces])).toEqual([["Kalem", 3], ["Çay", 1]]);

    // Not filtered: payment rows, unsold products, stock value.
    for (const r of [cash, card]) {
      expect(r.payments).toEqual(all.payments);
      expect(r.previous_payments).toEqual(all.previous_payments);
      expect(r.unsold).toEqual(all.unsold);
      expect(r.stock).toEqual(all.stock);
    }
    expect(all.payments.map((p) => p.payment_type)).toEqual(["nakit", "kart", "iban", null]);
  });

  test("a payment filter with a bad value is refused", () => {
    const { db } = setup();
    let error: unknown;
    try {
      salesReport(db, "month", "2026-11-21", "cek");
    } catch (e) {
      error = e;
    }
    expect((error as repo.HttpError).status).toBe(400);
    expect((error as Error).message).toBe("Ödeme türü geçersiz.");
  });

  test("changing the payment type of an order moves it in the report", () => {
    const { db, tea, order } = setup();
    const o = order([[tea.id, 2, 1000]], "2026-11-10T09:00:00.000Z", "nakit");
    expect(salesReport(db, "month", "2026-11-21", "kart").totals.revenue_kurus).toBe(0);
    repo.updateOrderPayment(db, o.id, { payment_type: "kart" });
    const r = salesReport(db, "month", "2026-11-21");
    expect(r.payments).toEqual([
      { payment_type: "nakit", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
      { payment_type: "kart", orders: 1, revenue_kurus: 2000, profit_kurus: 800 },
      { payment_type: "iban", orders: 0, revenue_kurus: 0, profit_kurus: 0 },
    ]);
    expect(salesReport(db, "month", "2026-11-21", "kart").totals.revenue_kurus).toBe(2000);
    expect(r.totals.revenue_kurus).toBe(2000);
  });

  test("bad input", () => {
    const { db } = setup();
    expect(() => salesReport(db, "decade", "2026-01-01")).toThrow("geçersiz");
    expect(() => salesReport(db, "month", "abc")).toThrow("Geçersiz tarih");
  });
});

describe("low stock", () => {
  test("at or below the threshold, lowest first, with 30-day sales", () => {
    const db = repo.openDatabase(":memory:");
    const a = repo.createProduct(db, { barcode: "1", name: "A", price_kurus: 100 }, 5);
    repo.createProduct(db, { barcode: "2", name: "B", price_kurus: 100 }, 6);
    const c = repo.createProduct(db, { barcode: "3", name: "C", price_kurus: 100 }, 0);
    repo.createOrder(db, { payment_type: "nakit", lines: [{ product_id: a.id, quantity: 2, unit_price_kurus: 100 }] });
    const list = lowStock(db, 5);
    expect(list.map((p) => [p.name, p.stock_qty, p.sold_30d])).toEqual([["C", 0, 0], ["A", 3, 2]]);
    expect(list[0]!.id).toBe(c.id);
  });
});

describe("IBAN in the sales report (1.15)", () => {
  test("IBAN orders get their own row and filter", () => {
    const db = repo.openDatabase(":memory:");
    const p = repo.createProduct(db, { barcode: "1", name: "Kalem", price_kurus: 500, cost_kurus: 200 }, 10);
    const o = repo.createOrder(db, { payment_type: "iban", lines: [{ product_id: p.id, quantity: 2, unit_price_kurus: 500 }] });
    const day = istanbulDay(new Date(o.created_at));
    const r = salesReport(db, "month", day);
    expect(r.payments.find((x) => x.payment_type === "iban")).toEqual({ payment_type: "iban", orders: 1, revenue_kurus: 1000, profit_kurus: 600 });
    expect(salesReport(db, "month", day, "iban").totals.revenue_kurus).toBe(1000);
    expect(salesReport(db, "month", day, "nakit").totals.revenue_kurus).toBe(0);
  });
});
