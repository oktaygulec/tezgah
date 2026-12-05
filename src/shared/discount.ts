// İndirim (discount) arithmetic for order lines and for the whole cart. All amounts are integer kuruş.
//
// A discount is a kind and a value:
//   - "percent": value = hundredths of a percent (1000 = %10, 750 = %7,5), from 0 to 10000 (%100).
//   - "amount":  value = kuruş (250 = ₺2,50), from 0 up to the amount it is taken from.
//
// Rounding rule: a percent discount is base × percent / 100, rounded to the nearest whole kuruş,
// and a half kuruş goes up (to the customer). The arithmetic uses BigInt, so it is exact for every
// amount. An amount discount is used as it is. A discount is never more than its base, so a line or
// an order never becomes negative (validation refuses an amount that is too large).

import { MAX_PRICE_KURUS, formatMoney, parseMoney } from "./money";

export type DiscountKind = "percent" | "amount";
export const DISCOUNT_KINDS: readonly DiscountKind[] = ["percent", "amount"];

export interface Discount {
  kind: DiscountKind;
  /** Percent: hundredths of a percent (1000 = %10). Amount: kuruş. */
  value: number;
}

/** %100 in hundredths of a percent. */
export const MAX_PERCENT_VALUE = 10000;

export const isDiscountKind = (v: unknown): v is DiscountKind => DISCOUNT_KINDS.includes(v as DiscountKind);

/** Percent text without needless zeros: 1000 → "10", 750 → "7,5". */
export const percentText = (hundredths: number) => (hundredths / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 });

/** Short text for a discount: "%10" or "5,00 ₺". */
export function describeDiscount(d: Discount): string {
  return d.kind === "percent" ? `%${percentText(d.value)}` : formatMoney(d.value);
}

/** Checks the shape of a discount sent by a client (kind and value range). Null = valid. */
export function discountShapeError(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return "İndirim bilgisi geçersiz.";
  const { kind, value } = input as { kind?: unknown; value?: unknown };
  if (!isDiscountKind(kind)) return "İndirim türü geçersiz. Yüzde veya tutar seçin.";
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return "İndirim değeri geçersiz.";
  if (kind === "percent") {
    if (value < 0 || value > MAX_PERCENT_VALUE) return "İndirim oranı 0 ile 100 arasında olmalı.";
  } else {
    if (value < 0) return "İndirim tutarı eksi olamaz.";
    if (value > MAX_PRICE_KURUS) return `İndirim tutarı en fazla ${formatMoney(MAX_PRICE_KURUS)} olabilir.`;
  }
  return null;
}

/**
 * Checks a discount against the amount it is taken from. `from` names the base in the ablative
 * ("satır tutarından", "ara toplamdan"). Null = valid. A missing discount is always valid.
 */
export function discountError(base: number, d: Discount | null | undefined, from: string): string | null {
  if (!d) return null;
  const shape = discountShapeError(d);
  if (shape) return shape;
  if (d.kind === "amount" && d.value > base) return `İndirim tutarı (${formatMoney(d.value)}), ${from} (${formatMoney(base)}) büyük olamaz.`;
  return null;
}

/** The discount in kuruş taken from `base` (see the rounding rule at the top). Never more than base, never below 0. */
export function discountKurus(base: number, d: Discount | null | undefined): number {
  if (!d || base <= 0) return 0;
  const raw = d.kind === "percent" ? Number((BigInt(base) * BigInt(d.value) + 5000n) / 10000n) : d.value;
  return Math.min(Math.max(raw, 0), base);
}

/** A discount with value 0 is no discount. */
export function normalizeDiscount(d: Discount | null | undefined): Discount | null {
  return d && d.value > 0 ? { kind: d.kind, value: d.value } : null;
}

export const sameDiscount = (a: Discount | null | undefined, b: Discount | null | undefined) =>
  (!a && !b) || (!!a && !!b && a.kind === b.kind && a.value === b.value);

/**
 * Reads a discount value typed by a person. Percent: "10", "7,5", "%10" (up to 2 decimals).
 * Amount: "5", "2,50", "₺2,50". Returns the value (see Discount.value), or a Turkish error text.
 */
export function parseDiscountValue(kind: DiscountKind, text: string): number | string {
  const trimmed = text.trim();
  if (!trimmed) return kind === "percent" ? "Oranı yazın. Örnek: 10" : "Tutarı yazın. Örnek: 5,00";
  if (trimmed.startsWith("-")) return "İndirim eksi olamaz.";
  if (kind === "percent") {
    const t = trimmed.replace(/^%\s*/, "").replace(",", ".");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return "Oran anlaşılamadı. Örnek: 10 veya 7,5";
    const hundredths = Math.round(Number(t) * 100);
    if (hundredths > MAX_PERCENT_VALUE) return "İndirim oranı 0 ile 100 arasında olmalı.";
    return hundredths;
  }
  const kurus = parseMoney(trimmed);
  if (kurus === null) return "Tutar anlaşılamadı. Örnek: 2,50";
  return kurus;
}

/**
 * Splits `total` kuruş over parts in proportion to `weights` (largest remainder method).
 * Each part first gets floor(total × weight / sum). The kuruş that are left go one each to the parts
 * with the largest remainders; on a tie, the earlier part gets it. The parts always sum to `total`.
 * When all weights are 0, the parts are 0 (total must then be 0 too; a non-zero total goes to the first part).
 */
export function spreadKurus(total: number, weights: readonly number[]): number[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((s, w) => s + BigInt(w), 0n);
  if (sum === 0n) return weights.map((_, i) => (i === 0 ? total : 0));
  const t = BigInt(total);
  const parts = weights.map((w) => {
    const product = t * BigInt(w);
    return { share: product / sum, remainder: product % sum };
  });
  let left = Number(t - parts.reduce((s, p) => s + p.share, 0n));
  const order = parts.map((_, i) => i).sort((a, b) => (parts[b]!.remainder > parts[a]!.remainder ? 1 : parts[b]!.remainder < parts[a]!.remainder ? -1 : a - b));
  for (const i of order) {
    if (left <= 0) break;
    parts[i]!.share += 1n;
    left--;
  }
  return parts.map((p) => Number(p.share));
}
