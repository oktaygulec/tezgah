// Cart / order arithmetic. All amounts are integer kuruş.
// Discounts (see discount.ts): a line discount is taken from the line total (unit price × quantity);
// the cart discount is taken from the subtotal after the line discounts.

import { discountError, discountKurus, normalizeDiscount, sameDiscount, spreadKurus, type Discount } from "./discount";

export interface CartLine {
  product_id: number;
  barcode: string;
  name: string;
  unit_price_kurus: number;
  quantity: number;
  /** Sold with helium (balloons): the unit price is the helium price. */
  helium?: boolean;
  /** Helium price of the product; set only when the product has one (shows the "Helyumlu" box). */
  helium_price_kurus?: number | null;
  /** Normal (empty) price, kept so that the line can switch back from helium. */
  base_price_kurus?: number;
  /** Photo time of the product (for the thumbnail); null = no photo. */
  image_at?: string | null;
  /** Line discount (satır indirimi); missing or null = none. */
  discount?: Discount | null;
}

/** Largest quantity of one order line (the server rejects more). */
export const MAX_QUANTITY = 100000;

/**
 * Reads a quantity typed by the user. Returns the whole number, or an error text.
 * Empty, zero, negative and decimal values are errors.
 */
export function parseQuantity(text: string): number | string {
  const value = text.trim();
  if (!/^\d+$/.test(value) || Number(value) < 1) return "Adet 1 veya daha büyük bir tam sayı olmalı.";
  const quantity = Number(value);
  if (quantity > MAX_QUANTITY) return `Adet en fazla ${MAX_QUANTITY} olabilir.`;
  return quantity;
}

/** Unit price × quantity, before any discount. */
export function lineTotal(line: { unit_price_kurus: number; quantity: number }): number {
  return line.unit_price_kurus * line.quantity;
}

/** Sum of the line totals, before any discount. */
export function orderTotal(lines: { unit_price_kurus: number; quantity: number }[]): number {
  return lines.reduce((sum, line) => sum + lineTotal(line), 0);
}

/** One priced line of an order. */
export interface PricedLine {
  /** Unit price × quantity. */
  gross_kurus: number;
  /** Line discount in kuruş. */
  line_discount_kurus: number;
  /** gross − line discount. */
  net_kurus: number;
  /** This line's part of the cart discount (spread in proportion to net, see spreadKurus). */
  cart_share_kurus: number;
  /** net − cart share: what the customer paid for this line. */
  paid_kurus: number;
}

export interface PricedOrder {
  lines: PricedLine[];
  /** Sum of the line totals before any discount. */
  gross_kurus: number;
  /** Sum of the line discounts. */
  line_discount_kurus: number;
  /** Subtotal after the line discounts: the base of the cart discount. */
  subtotal_kurus: number;
  cart_discount_kurus: number;
  /** All discounts: line discounts + cart discount. */
  discount_kurus: number;
  /** The amount to pay: subtotal − cart discount. Never negative. */
  total_kurus: number;
  /** Turkish messages for discounts that are not valid (for example an amount above its base). Empty = valid. */
  errors: string[];
}

/**
 * Prices an order with its discounts. The same function runs in the browser (Satış screen)
 * and on the server (which never trusts totals from the client).
 */
export function priceOrder(
  lines: readonly { unit_price_kurus: number; quantity: number; discount?: Discount | null; name?: string }[],
  cartDiscount?: Discount | null,
): PricedOrder {
  const errors: string[] = [];
  const priced = lines.map((l) => {
    const gross = lineTotal(l);
    const error = discountError(gross, l.discount, "satır tutarından");
    if (error) errors.push(l.name ? `${l.name}: ${error}` : error);
    const lineDiscount = discountKurus(gross, l.discount);
    return { gross_kurus: gross, line_discount_kurus: lineDiscount, net_kurus: gross - lineDiscount };
  });
  const gross = priced.reduce((s, l) => s + l.gross_kurus, 0);
  const lineDiscount = priced.reduce((s, l) => s + l.line_discount_kurus, 0);
  const subtotal = gross - lineDiscount;
  const cartError = discountError(subtotal, cartDiscount, "ara toplamdan");
  if (cartError) errors.push(`Sepet indirimi: ${cartError}`);
  const cart = discountKurus(subtotal, cartDiscount);
  const shares = spreadKurus(cart, priced.map((l) => l.net_kurus));
  return {
    lines: priced.map((l, i) => ({ ...l, cart_share_kurus: shares[i]!, paid_kurus: l.net_kurus - shares[i]! })),
    gross_kurus: gross,
    line_discount_kurus: lineDiscount,
    subtotal_kurus: subtotal,
    cart_discount_kurus: cart,
    discount_kurus: lineDiscount + cart,
    total_kurus: subtotal - cart,
    errors,
  };
}

/** Sets or removes (null) the discount of one line. A value of 0 removes it. */
export function setLineDiscount(lines: CartLine[], line: CartLine, discount: Discount | null): CartLine[] {
  const d = normalizeDiscount(discount);
  return lines.map((l) => (l === line ? { ...l, discount: d } : l));
}

/**
 * The discount of two lines that become one (helium switch). The total discount in kuruş stays the same:
 *   - both lines have the same percent (or both have none) → that percent (or none);
 *   - otherwise → an amount discount equal to the sum of the two lines' discounts in kuruş
 *     (two ₺5 amounts become ₺10).
 * Pass each line with the price it has after the switch.
 */
export function mergedDiscount(a: CartLine, b: CartLine): Discount | null {
  if (sameDiscount(a.discount, b.discount) && a.discount?.kind !== "amount") return normalizeDiscount(a.discount);
  const kurus = discountKurus(lineTotal(a), a.discount) + discountKurus(lineTotal(b), b.discount);
  return kurus > 0 ? { kind: "amount", value: kurus } : null;
}

type CartProduct = { id: number; barcode: string; name: string; price_kurus: number; helium_price_kurus?: number | null; image_at?: string | null };

const sameLine = (l: CartLine, productId: number, helium: boolean) => l.product_id === productId && !!l.helium === helium;

/**
 * Adds one unit of a product: increases the quantity of an existing line or appends a new line.
 * An existing line keeps its discount: a percent then covers the new piece too; an amount stays the same.
 */
export function addToCart(lines: CartLine[], product: CartProduct, helium = false): CartLine[] {
  const heliumPrice = product.helium_price_kurus ?? null;
  const withHelium = helium && heliumPrice !== null;
  const existing = lines.find((l) => sameLine(l, product.id, withHelium));
  if (existing) {
    return lines.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l));
  }
  return [
    ...lines,
    {
      product_id: product.id,
      barcode: product.barcode,
      name: product.name,
      unit_price_kurus: withHelium ? heliumPrice : product.price_kurus,
      quantity: 1,
      helium: withHelium,
      helium_price_kurus: heliumPrice,
      base_price_kurus: product.price_kurus,
      image_at: product.image_at ?? null,
    },
  ];
}

/**
 * Switches a line between empty and with helium. The line keeps its discount (a percent is counted
 * again on the new price). When the cart already has a line for the other choice, the two lines
 * become one; mergedDiscount gives the discount of the merged line.
 */
export function setLineHelium(lines: CartLine[], line: CartLine, helium: boolean): CartLine[] {
  if (line.helium_price_kurus === null || line.helium_price_kurus === undefined || !!line.helium === helium) return lines;
  const price = helium ? line.helium_price_kurus : (line.base_price_kurus ?? line.unit_price_kurus);
  const other = lines.find((l) => l !== line && sameLine(l, line.product_id, helium));
  if (other) {
    const discount = mergedDiscount({ ...line, unit_price_kurus: price }, other);
    // The clicked line keeps its place in the list.
    return lines.filter((l) => l !== other).map((l) => (l === line ? { ...other, quantity: l.quantity + other.quantity, discount } : l));
  }
  return lines.map((l) => (l === line ? { ...l, helium, unit_price_kurus: price } : l));
}
