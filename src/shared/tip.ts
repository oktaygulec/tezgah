// Bahşiş (tip) arithmetic for the Satış screen. All amounts are integer kuruş.
//
// A tip is added on top of the order total (after all discounts). order.total_kurus stays the net amount
// of the goods and the tip is stored apart (tip_kurus). Reports count the tip as revenue with no cost.
// The cashier sets a tip in one of two modes:
//   - "total":  value = the new amount to collect (for example ₺95 → ₺100). tip = value − order total.
//   - "amount": value = the tip itself (for example +₺5).
// In "total" mode the tip follows the cart: when the order total changes, the tip changes too, and a
// new total below the order total is an error. Only the tip in kuruş goes to the server.

import { MAX_PRICE_KURUS, formatMoney } from "./money";

export type TipMode = "total" | "amount";
export const TIP_MODES: readonly TipMode[] = ["total", "amount"];

export interface Tip {
  mode: TipMode;
  /** "total": the amount to collect, in kuruş. "amount": the tip, in kuruş. */
  value: number;
}

export const isTipMode = (v: unknown): v is TipMode => TIP_MODES.includes(v as TipMode);

/** Checks the shape of a tip read from storage (mode and value range). Null = valid. */
export function tipShapeError(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return "Bahşiş bilgisi geçersiz.";
  const { mode, value } = input as { mode?: unknown; value?: unknown };
  if (!isTipMode(mode)) return "Bahşiş türü geçersiz.";
  return tipKurusError(value);
}

/** Checks a tip amount in kuruş (sent to the server). Null = valid. */
export function tipKurusError(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return "Bahşiş tutarı geçersiz.";
  if (value < 0) return "Bahşiş eksi olamaz.";
  if (value > MAX_PRICE_KURUS) return `Bahşiş en fazla ${formatMoney(MAX_PRICE_KURUS)} olabilir.`;
  return null;
}

/** Checks a tip against the order total. Null = valid. A missing tip is always valid. */
export function tipError(total: number, tip: Tip | null | undefined): string | null {
  if (!tip) return null;
  const shape = tipShapeError(tip);
  if (shape) return shape;
  if (tip.mode === "total" && tip.value <= total) {
    return `Yeni toplam (${formatMoney(tip.value)}), sipariş toplamından (${formatMoney(total)}) büyük olmalı.`;
  }
  if (tip.mode === "amount" && tip.value === 0) return "Bahşiş sıfırdan büyük olmalı.";
  return tipKurusError(tipKurus(total, tip));
}

/** The tip in kuruş for an order total. 0 when there is no tip or the tip is not valid. */
export function tipKurus(total: number, tip: Tip | null | undefined): number {
  if (!tip) return 0;
  const kurus = tip.mode === "total" ? tip.value - total : tip.value;
  return Math.max(kurus, 0);
}

/** Short text for a tip: "100,00 ₺ toplam" or "+5,00 ₺". */
export function describeTip(tip: Tip): string {
  return tip.mode === "total" ? `${formatMoney(tip.value)} toplam` : `+${formatMoney(tip.value)}`;
}

/**
 * Suggested new totals for "total" mode: the next whole ₺5, ₺10, ₺50 and ₺100 above the order total,
 * without repeats, smallest first.
 */
export function roundUpTotals(total: number): number[] {
  const steps = [500, 1000, 5000, 10000];
  const out = new Set<number>();
  for (const step of steps) out.add((Math.floor(total / step) + 1) * step);
  return [...out].sort((a, b) => a - b);
}
