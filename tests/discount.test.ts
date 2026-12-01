import { describe, expect, test } from "bun:test";
import {
  describeDiscount,
  discountError,
  discountKurus,
  discountShapeError,
  parseDiscountValue,
  spreadKurus,
  type Discount,
} from "../src/shared/discount";
import { MAX_PRICE_KURUS } from "../src/shared/money";
import { addToCart, mergedDiscount, priceOrder, setLineDiscount, setLineHelium, type CartLine } from "../src/shared/order";

const pct = (p: number): Discount => ({ kind: "percent", value: p * 100 });
const amt = (kurus: number): Discount => ({ kind: "amount", value: kurus });

describe("discountKurus", () => {
  test("percent of the base, rounded to the nearest kuruş, half up", () => {
    expect(discountKurus(10000, pct(10))).toBe(1000);
    expect(discountKurus(1250, pct(10))).toBe(125);
    expect(discountKurus(5, pct(10))).toBe(1); // 0,5 kuruş goes up
    expect(discountKurus(4, pct(10))).toBe(0); // 0,4 kuruş goes down
    expect(discountKurus(15, pct(10))).toBe(2); // 1,5 → 2
    expect(discountKurus(999, { kind: "percent", value: 750 })).toBe(75); // %7,5 of 9,99 = 74,925 → 75
    expect(discountKurus(1234, pct(100))).toBe(1234);
    expect(discountKurus(1234, pct(0))).toBe(0);
  });

  test("amount is used as it is, never above the base", () => {
    expect(discountKurus(1000, amt(250))).toBe(250);
    expect(discountKurus(1000, amt(1000))).toBe(1000);
    expect(discountKurus(1000, amt(5000))).toBe(1000);
    expect(discountKurus(0, amt(5))).toBe(0);
  });

  test("no discount is 0", () => {
    expect(discountKurus(1000, null)).toBe(0);
    expect(discountKurus(1000, undefined)).toBe(0);
  });

  test("exact for very large amounts (BigInt)", () => {
    const base = MAX_PRICE_KURUS * 100000; // 1e15: base × 10000 is above Number.MAX_SAFE_INTEGER
    expect(discountKurus(base, { kind: "percent", value: 3333 })).toBe(333_300_000_000_000);
    expect(discountKurus(base + 1, { kind: "percent", value: 5000 })).toBe(500_000_000_000_001); // x,5 → up
  });
});

describe("discount validation", () => {
  test("shape: kind and value range, Turkish messages", () => {
    expect(discountShapeError(pct(10))).toBeNull();
    expect(discountShapeError(pct(100))).toBeNull();
    expect(discountShapeError(pct(0))).toBeNull();
    expect(discountShapeError(amt(0))).toBeNull();
    expect(discountShapeError({ kind: "percent", value: 10001 })).toContain("0 ile 100");
    expect(discountShapeError({ kind: "percent", value: -1 })).toContain("0 ile 100");
    expect(discountShapeError({ kind: "amount", value: -1 })).toContain("eksi");
    expect(discountShapeError({ kind: "amount", value: MAX_PRICE_KURUS + 1 })).toContain("en fazla");
    expect(discountShapeError({ kind: "amount", value: 1.5 })).toContain("geçersiz");
    expect(discountShapeError({ kind: "amount", value: "5" })).toContain("geçersiz");
    expect(discountShapeError({ kind: "fixed", value: 5 })).toContain("türü");
    expect(discountShapeError(null)).toContain("geçersiz");
    expect(discountShapeError("10")).toContain("geçersiz");
  });

  test("an amount above its base is refused; a percent never is", () => {
    expect(discountError(1000, amt(1000), "satır tutarından")).toBeNull();
    expect(discountError(1000, amt(1001), "satır tutarından")).toContain("büyük olamaz");
    expect(discountError(1000, pct(100), "satır tutarından")).toBeNull();
    expect(discountError(1000, null, "satır tutarından")).toBeNull();
  });

  test("typed values", () => {
    expect(parseDiscountValue("percent", "10")).toBe(1000);
    expect(parseDiscountValue("percent", "7,5")).toBe(750);
    expect(parseDiscountValue("percent", "%12.25")).toBe(1225);
    expect(parseDiscountValue("percent", "100")).toBe(10000);
    expect(parseDiscountValue("percent", "0")).toBe(0);
    expect(parseDiscountValue("percent", "100,01")).toContain("0 ile 100");
    expect(parseDiscountValue("percent", "-5")).toContain("eksi");
    expect(parseDiscountValue("percent", "1,234")).toContain("anlaşılamadı");
    expect(parseDiscountValue("percent", "")).toContain("Oranı");
    // A barcode scanned into the box is not a valid value.
    expect(typeof parseDiscountValue("percent", "8690000000005")).toBe("string");
    expect(parseDiscountValue("amount", "2,50")).toBe(250);
    expect(parseDiscountValue("amount", "₺5")).toBe(500);
    expect(parseDiscountValue("amount", "abc")).toContain("anlaşılamadı");
    expect(typeof parseDiscountValue("amount", "8690000000005")).toBe("string");
  });

  test("short text", () => {
    expect(describeDiscount(pct(10))).toBe("%10");
    expect(describeDiscount({ kind: "percent", value: 750 })).toBe("%7,5");
    expect(describeDiscount(amt(250)).replace(/\s/g, "")).toBe("₺2,50");
  });
});

describe("spreadKurus", () => {
  test("parts are in proportion and always sum to the total", () => {
    expect(spreadKurus(100, [100, 100, 100])).toEqual([34, 33, 33]); // tie: the earlier part gets the extra kuruş
    expect(spreadKurus(100, [300, 100])).toEqual([75, 25]);
    expect(spreadKurus(10, [1, 1, 1, 1, 1, 1])).toEqual([2, 2, 2, 2, 1, 1]);
    expect(spreadKurus(7, [5, 0, 10])).toEqual([2, 0, 5]); // 2,33 / 0 / 4,67 → the largest remainder (0,67) gets the last kuruş
    expect(spreadKurus(0, [5, 10])).toEqual([0, 0]);
    expect(spreadKurus(0, [0, 0])).toEqual([0, 0]);
    expect(spreadKurus(5, [])).toEqual([]);
  });

  test("sum is exact for many random cases", () => {
    let seed = 42;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let i = 0; i < 500; i++) {
      const weights = Array.from({ length: 1 + rnd(8) }, () => rnd(100000));
      const sum = weights.reduce((s, w) => s + w, 0);
      const total = sum === 0 ? 0 : rnd(sum + 1);
      const parts = spreadKurus(total, weights);
      expect(parts.reduce((s, p) => s + p, 0)).toBe(total);
      parts.forEach((p, k) => {
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(weights[k]!);
      });
    }
  });
});

describe("priceOrder", () => {
  test("no discounts: the total is the sum of the lines", () => {
    const t = priceOrder([{ unit_price_kurus: 1250, quantity: 3 }, { unit_price_kurus: 199, quantity: 1 }]);
    expect(t).toMatchObject({ gross_kurus: 3949, line_discount_kurus: 0, subtotal_kurus: 3949, cart_discount_kurus: 0, discount_kurus: 0, total_kurus: 3949, errors: [] });
  });

  test("line discounts on the line total, cart discount on the subtotal after them", () => {
    const t = priceOrder(
      [
        { unit_price_kurus: 1000, quantity: 3, discount: pct(10) }, // 3000 − 300 = 2700
        { unit_price_kurus: 500, quantity: 2, discount: amt(150) }, // 1000 − 150 = 850 (amount on the line total, not per piece)
        { unit_price_kurus: 450, quantity: 1 }, // 450
      ],
      pct(10), // 10 % of 4000 = 400
    );
    expect(t.gross_kurus).toBe(4450);
    expect(t.line_discount_kurus).toBe(450);
    expect(t.subtotal_kurus).toBe(4000);
    expect(t.cart_discount_kurus).toBe(400);
    expect(t.discount_kurus).toBe(850);
    expect(t.total_kurus).toBe(3600);
    expect(t.lines.map((l) => [l.net_kurus, l.cart_share_kurus, l.paid_kurus])).toEqual([
      [2700, 270, 2430],
      [850, 85, 765],
      [450, 45, 405],
    ]);
    expect(t.lines.reduce((s, l) => s + l.paid_kurus, 0)).toBe(t.total_kurus);
  });

  test("a percent discount follows the quantity; an amount does not", () => {
    const one = priceOrder([{ unit_price_kurus: 999, quantity: 1, discount: pct(10) }]);
    const three = priceOrder([{ unit_price_kurus: 999, quantity: 3, discount: pct(10) }]);
    expect(one.line_discount_kurus).toBe(100); // 99,9 → 100
    expect(three.line_discount_kurus).toBe(300); // 299,7 → 300
    expect(priceOrder([{ unit_price_kurus: 999, quantity: 3, discount: amt(100) }]).line_discount_kurus).toBe(100);
  });

  test("100 % makes a free line; never negative", () => {
    const t = priceOrder([{ unit_price_kurus: 700, quantity: 2, discount: pct(100) }], amt(0));
    expect(t.total_kurus).toBe(0);
    expect(t.errors).toEqual([]);
    expect(priceOrder([{ unit_price_kurus: 700, quantity: 1 }], pct(100)).total_kurus).toBe(0);
  });

  test("an amount above its base is an error, and the result stays at 0, not below", () => {
    const line = priceOrder([{ name: "Kalem", unit_price_kurus: 500, quantity: 1, discount: amt(600) }]);
    expect(line.errors).toHaveLength(1);
    expect(line.errors[0]).toStartWith("Kalem: ");
    expect(line.total_kurus).toBe(0);
    const cart = priceOrder([{ unit_price_kurus: 500, quantity: 2, discount: amt(200) }], amt(900));
    expect(cart.errors[0]).toStartWith("Sepet indirimi: ");
    expect(cart.errors[0]).toContain("ara toplam");
    expect(cart.total_kurus).toBe(0);
  });
});

describe("cart lines with discounts", () => {
  const tea = { id: 1, barcode: "1", name: "Çay", price_kurus: 1000 };
  const balloon = { id: 7, barcode: "7", name: "Balon", price_kurus: 10000, helium_price_kurus: 40000 };

  test("set and remove a line discount; 0 removes", () => {
    let cart = addToCart([], tea);
    cart = setLineDiscount(cart, cart[0]!, pct(10));
    expect(cart[0]!.discount).toEqual(pct(10));
    cart = setLineDiscount(cart, cart[0]!, null);
    expect(cart[0]!.discount).toBeNull();
    cart = setLineDiscount(cart, cart[0]!, amt(0));
    expect(cart[0]!.discount).toBeNull();
  });

  test("scanning the same product again keeps the discount", () => {
    let cart = addToCart([], tea);
    cart = setLineDiscount(cart, cart[0]!, pct(10));
    cart = addToCart(cart, tea);
    expect(cart[0]).toMatchObject({ quantity: 2, discount: pct(10) });
    expect(priceOrder(cart).line_discount_kurus).toBe(200);
  });

  test("a helium switch without a merge keeps the discount; a percent follows the new price", () => {
    let cart = addToCart([], balloon);
    cart = setLineDiscount(cart, cart[0]!, pct(10));
    cart = setLineHelium(cart, cart[0]!, true);
    expect(cart[0]).toMatchObject({ helium: true, unit_price_kurus: 40000, discount: pct(10) });
    expect(priceOrder(cart).line_discount_kurus).toBe(4000);
  });

  const twoLines = (a: Discount | null, b: Discount | null): CartLine[] => {
    let cart = addToCart([], balloon); // empty, 10000
    cart = addToCart(cart, balloon, true); // helium, 40000
    cart = setLineDiscount(cart, cart[0]!, a);
    return setLineDiscount(cart, cart[1]!, b);
  };

  test("merge: same percent stays a percent", () => {
    const cart = twoLines(pct(10), pct(10));
    const merged = setLineHelium(cart, cart[0]!, true);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ helium: true, quantity: 2, discount: pct(10) });
  });

  test("merge: different discounts become one amount with the same total kuruş", () => {
    // The clicked line (empty → helium) is counted at its new price: 10 % of 40000 = 4000. The other: 2500.
    const cart = twoLines(pct(10), amt(2500));
    const merged = setLineHelium(cart, cart[0]!, true);
    expect(merged[0]).toMatchObject({ quantity: 2, discount: amt(6500) });
    // Only one line has a discount: its kuruş are kept as an amount.
    const one = twoLines(null, pct(5));
    expect(setLineHelium(one, one[0]!, true)[0]!.discount).toEqual(amt(2000)); // 5 % of 40000
    // The same amount on both lines: the amounts add up.
    const same = twoLines(amt(500), amt(500));
    expect(setLineHelium(same, same[0]!, true)[0]!.discount).toEqual(amt(1000));
    // No discounts: none after the merge.
    const none = twoLines(null, null);
    expect(setLineHelium(none, none[0]!, true)[0]!.discount).toBeNull();
  });

  test("mergedDiscount keeps the total discount", () => {
    const a: CartLine = { product_id: 1, barcode: "1", name: "A", unit_price_kurus: 333, quantity: 3, discount: amt(100) };
    const b: CartLine = { product_id: 1, barcode: "1", name: "A", unit_price_kurus: 333, quantity: 1, discount: pct(50) };
    expect(mergedDiscount(a, b)).toEqual(amt(100 + 167));
  });
});
