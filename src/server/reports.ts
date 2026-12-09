// Sales reports and the low-stock list. Cancelled orders are left out of every sales number.
// Revenue is the net amount paid. The cart discount of an order is spread over its lines in proportion
// to their net line totals (spreadKurus: largest remainder, ties to the earlier line), so the profit and
// the per-product figures of an order add up to exactly what the customer paid.
// Tips (bahşiş) are revenue with no cost: they are added to the revenue and the profit of the totals,
// the buckets and the payment rows (not to any product). totals.tip_kurus shows how much of it is tips.

import type { Database } from "bun:sqlite";
import { spreadKurus } from "../shared/discount";
import { bucketKey, bucketsFor, istanbulMidnightUtc, periodFor, shiftPeriod, type Period, type PeriodKind } from "../shared/report";
import { PAYMENT_TYPES, type LowStockItem, type PaymentTotal, type PaymentType, type ReportTotals, type SalesReport, type TopProduct } from "../shared/types";
import { HttpError, isPaymentType } from "./db";

const KINDS: PeriodKind[] = ["day", "week", "month", "year"];

export interface SaleLine {
  order_id: number;
  created_at: string;
  payment_type: PaymentType | null;
  product_id: number;
  name: string;
  barcode: string;
  quantity: number;
  /** Unit price × quantity, before discounts. */
  line_total_kurus: number;
  unit_cost_kurus: number | null;
  /** Line discount + this line's part of the cart discount (0 for old orders). */
  discount_kurus: number;
  /** What the customer paid for this line: line total − discount_kurus. */
  paid_kurus: number;
}

/** The tip of one order that was not cancelled. */
export interface TipRow {
  order_id: number;
  created_at: string;
  payment_type: PaymentType | null;
  tip_kurus: number;
}

type SaleRow = Omit<SaleLine, "discount_kurus" | "paid_kurus"> & { line_discount_kurus: number | null; cart_discount_kurus: number | null };

/**
 * Adds the paid amount to each line. Rows must be grouped by order, lines in their saved order.
 * The cart discount of an order is spread over its lines in proportion to their net line totals.
 */
export function withPaidAmounts(rows: readonly SaleRow[]): SaleLine[] {
  const out: SaleLine[] = [];
  for (let start = 0; start < rows.length; ) {
    let end = start;
    while (end < rows.length && rows[end]!.order_id === rows[start]!.order_id) end++;
    const group = rows.slice(start, end);
    const nets = group.map((r) => r.line_total_kurus - (r.line_discount_kurus ?? 0));
    const shares = spreadKurus(group[0]!.cart_discount_kurus ?? 0, nets);
    group.forEach(({ line_discount_kurus, cart_discount_kurus: _, ...r }, i) => {
      const discount = (line_discount_kurus ?? 0) + shares[i]!;
      out.push({ ...r, discount_kurus: discount, paid_kurus: r.line_total_kurus - discount });
    });
    start = end;
  }
  return out;
}

function salesBetween(db: Database, p: Period): SaleLine[] {
  const rows = db
    .query(
      `SELECT o.id AS order_id, o.created_at, o.payment_type, l.product_id, COALESCE(pr.name, l.name) AS name,
              COALESCE(pr.barcode, l.barcode) AS barcode, l.quantity, l.line_total_kurus, l.unit_cost_kurus,
              l.discount_kurus AS line_discount_kurus, o.cart_discount_kurus
       FROM order_lines l
       JOIN orders o ON o.id = l.order_id
       LEFT JOIN products pr ON pr.id = l.product_id
       WHERE o.cancelled_at IS NULL AND o.created_at >= ? AND o.created_at < ?
       ORDER BY o.id, l.id`,
    )
    .all(istanbulMidnightUtc(p.start), istanbulMidnightUtc(p.end)) as SaleRow[];
  return withPaidAmounts(rows);
}

/** Profit of one line (net of all discounts), or null when the purchase price was not known at sale time. */
const lineProfit = (l: SaleLine) => (l.unit_cost_kurus === null ? null : l.paid_kurus - l.unit_cost_kurus * l.quantity);

export function totalsOf(lines: SaleLine[], tips: readonly TipRow[] = []): Omit<ReportTotals, "cancelled_orders" | "cancelled_kurus"> {
  const totals = { revenue_kurus: 0, discount_kurus: 0, cost_kurus: 0, profit_kurus: 0, unknown_cost_revenue_kurus: 0, orders: 0, pieces: 0, tip_kurus: 0 };
  const orders = new Set<number>();
  for (const l of lines) {
    orders.add(l.order_id);
    totals.revenue_kurus += l.paid_kurus;
    totals.discount_kurus += l.discount_kurus;
    totals.pieces += l.quantity;
    const profit = lineProfit(l);
    if (profit === null) totals.unknown_cost_revenue_kurus += l.paid_kurus;
    else {
      totals.cost_kurus += l.unit_cost_kurus! * l.quantity;
      totals.profit_kurus += profit;
    }
  }
  for (const t of tips) {
    totals.tip_kurus += t.tip_kurus;
    totals.revenue_kurus += t.tip_kurus;
    totals.profit_kurus += t.tip_kurus;
  }
  totals.orders = orders.size;
  return totals;
}

/** Sales by payment type: "nakit", "kart", then "iban" (zeros allowed), then null only when old orders without a type exist. */
export function paymentsOf(lines: SaleLine[], tips: readonly TipRow[] = []): PaymentTotal[] {
  const rows = new Map<PaymentType | null, PaymentTotal & { ids: Set<number> }>();
  const row = (p: PaymentType | null) => {
    let r = rows.get(p);
    if (!r) {
      r = { payment_type: p, orders: 0, revenue_kurus: 0, profit_kurus: 0, ids: new Set() };
      rows.set(p, r);
    }
    return r;
  };
  for (const p of PAYMENT_TYPES) row(p);
  for (const l of lines) {
    const r = row(l.payment_type);
    r.ids.add(l.order_id);
    r.revenue_kurus += l.paid_kurus;
    r.profit_kurus += lineProfit(l) ?? 0;
  }
  for (const t of tips) {
    const r = row(t.payment_type);
    r.revenue_kurus += t.tip_kurus;
    r.profit_kurus += t.tip_kurus;
  }
  return [...rows.values()].map(({ ids, ...r }) => ({ ...r, orders: ids.size }));
}

function cancelledBetween(db: Database, p: Period, payment: PaymentType | null) {
  return db
    .query(
      `SELECT COUNT(*) AS n, COALESCE(SUM(total_kurus + COALESCE(tip_kurus, 0)), 0) AS kurus FROM orders
       WHERE cancelled_at IS NOT NULL AND created_at >= ? AND created_at < ?${payment ? " AND payment_type = ?" : ""}`,
    )
    .get(istanbulMidnightUtc(p.start), istanbulMidnightUtc(p.end), ...(payment ? [payment] : [])) as { n: number; kurus: number };
}

/** Tips (bahşiş) of the orders that were not cancelled, oldest first. */
function tipsBetween(db: Database, p: Period): TipRow[] {
  return db
    .query(
      `SELECT id AS order_id, created_at, payment_type, tip_kurus FROM orders
       WHERE cancelled_at IS NULL AND tip_kurus > 0 AND created_at >= ? AND created_at < ? ORDER BY id`,
    )
    .all(istanbulMidnightUtc(p.start), istanbulMidnightUtc(p.end)) as TipRow[];
}

function fullTotals(db: Database, p: Period, lines: SaleLine[], tips: TipRow[], payment: PaymentType | null): ReportTotals {
  const cancelled = cancelledBetween(db, p, payment);
  return { ...totalsOf(lines, tips), cancelled_orders: cancelled.n, cancelled_kurus: cancelled.kurus };
}

/**
 * The sales report of one period. With a payment type, the totals, buckets, products and cancelled numbers
 * count only orders paid that way; the payment rows, unsold products and stock value are not filtered.
 */
export function salesReport(db: Database, kind: string, date: string, paymentFilter?: string): SalesReport {
  if (!KINDS.includes(kind as PeriodKind)) throw new HttpError(400, "Rapor dönemi geçersiz.");
  if (paymentFilter && !isPaymentType(paymentFilter)) throw new HttpError(400, "Ödeme türü geçersiz.");
  const payment: PaymentType | null = paymentFilter ? (paymentFilter as PaymentType) : null;
  let period: Period;
  try {
    period = periodFor(kind as PeriodKind, date);
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  const previous = shiftPeriod(period, -1);
  const allLines = salesBetween(db, period);
  const allPreviousLines = salesBetween(db, previous);
  const allTips = tipsBetween(db, period);
  const allPreviousTips = tipsBetween(db, previous);
  const only = <T extends { payment_type: PaymentType | null }>(rows: T[]) => (payment ? rows.filter((r) => r.payment_type === payment) : rows);
  const lines = only(allLines);
  const previousLines = only(allPreviousLines);
  const tips = only(allTips);
  const previousTips = only(allPreviousTips);

  // Breakdown rows.
  const buckets = bucketsFor(period).map((b) => ({ ...b, revenue_kurus: 0, profit_kurus: 0, orders: 0, pieces: 0 }));
  const byKey = new Map(buckets.map((b) => [b.key, b]));
  const ordersPerBucket = new Map<string, Set<number>>();
  for (const l of lines) {
    const key = bucketKey(period.kind, l.created_at);
    const b = byKey.get(key);
    if (!b) continue;
    b.revenue_kurus += l.paid_kurus;
    b.profit_kurus += lineProfit(l) ?? 0;
    b.pieces += l.quantity;
    if (!ordersPerBucket.has(key)) ordersPerBucket.set(key, new Set());
    ordersPerBucket.get(key)!.add(l.order_id);
  }
  for (const t of tips) {
    const b = byKey.get(bucketKey(period.kind, t.created_at));
    if (!b) continue;
    b.revenue_kurus += t.tip_kurus;
    b.profit_kurus += t.tip_kurus;
  }
  for (const b of buckets) b.orders = ordersPerBucket.get(b.key)?.size ?? 0;

  // Products sold in the period.
  const top = new Map<number, TopProduct>();
  for (const l of lines) {
    let t = top.get(l.product_id);
    if (!t) {
      t = { product_id: l.product_id, name: l.name, barcode: l.barcode, pieces: 0, revenue_kurus: 0, profit_kurus: 0, unknown_cost: false };
      top.set(l.product_id, t);
    }
    t.pieces += l.quantity;
    t.revenue_kurus += l.paid_kurus;
    const profit = lineProfit(l);
    if (profit === null) t.unknown_cost = true;
    else t.profit_kurus += profit;
  }

  // Products in stock that sold nothing in the period.
  const unsold = db
    .query(
      `SELECT p.id AS product_id, p.name, p.barcode, p.stock_qty, p.cost_kurus, p.price_kurus FROM products p
       WHERE p.stock_qty > 0 AND NOT EXISTS (
         SELECT 1 FROM order_lines l JOIN orders o ON o.id = l.order_id
         WHERE l.product_id = p.id AND o.cancelled_at IS NULL AND o.created_at >= ? AND o.created_at < ?)
       ORDER BY p.stock_qty * COALESCE(p.cost_kurus, p.price_kurus) DESC LIMIT 50`,
    )
    .all(istanbulMidnightUtc(period.start), istanbulMidnightUtc(period.end)) as SalesReport["unsold"];

  const stock = db
    .query(
      `SELECT COALESCE(SUM(stock_qty), 0) AS pieces,
              COALESCE(SUM(stock_qty * cost_kurus), 0) AS cost_value_kurus,
              COALESCE(SUM(stock_qty * price_kurus), 0) AS sale_value_kurus,
              COALESCE(SUM(cost_kurus IS NULL), 0) AS products_without_cost
       FROM products WHERE stock_qty > 0`,
    )
    .get() as SalesReport["stock"];

  return {
    payment,
    period,
    previous,
    totals: fullTotals(db, period, lines, tips, payment),
    previous_totals: fullTotals(db, previous, previousLines, previousTips, payment),
    buckets,
    payments: paymentsOf(allLines, allTips),
    previous_payments: paymentsOf(allPreviousLines, allPreviousTips),
    products: [...top.values()].sort((a, b) => b.pieces - a.pieces || b.revenue_kurus - a.revenue_kurus),
    unsold,
    stock,
  };
}

/** Products at or below the threshold, lowest stock first, with the pieces sold in the last 30 days. */
export function lowStock(db: Database, threshold: number): LowStockItem[] {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  return db
    .query(
      `SELECT p.*, COALESCE((
         SELECT SUM(l.quantity) FROM order_lines l JOIN orders o ON o.id = l.order_id
         WHERE l.product_id = p.id AND o.cancelled_at IS NULL AND o.created_at >= ?), 0) AS sold_30d
       FROM products p WHERE p.stock_qty <= ? ORDER BY p.stock_qty, p.name`,
    )
    .all(since, threshold) as LowStockItem[];
}
