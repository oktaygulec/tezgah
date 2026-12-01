import { describe, expect, test } from "bun:test";
import {
  categoryFormatError,
  categoryPrefix,
  detectBarcodeFormat,
  ean13Warning,
  gs1CheckDigit,
  isValidEan13,
  isValidEan8,
  isValidUpcA,
  makeCategoryBarcode,
  makeInStoreEan13,
  nextCategoryBarcode,
  nextInStoreEan13,
} from "../src/shared/barcode";

describe("check digits", () => {
  test("EAN-13", () => {
    expect(gs1CheckDigit("400638133393")).toBe(1);
    expect(gs1CheckDigit("869000000000")).toBe(5);
    expect(isValidEan13("4006381333931")).toBe(true);
    expect(isValidEan13("4006381333932")).toBe(false);
    expect(isValidEan13("400638133393")).toBe(false); // 12 digits
    expect(isValidEan13("40063813339A1")).toBe(false);
  });

  test("EAN-8", () => {
    expect(gs1CheckDigit("9638507")).toBe(4);
    expect(isValidEan8("96385074")).toBe(true);
    expect(isValidEan8("96385075")).toBe(false);
  });

  test("UPC-A", () => {
    expect(isValidUpcA("036000291452")).toBe(true);
    expect(isValidUpcA("036000291453")).toBe(false);
  });

  test("check digit 0 case", () => {
    expect(gs1CheckDigit("000000000000")).toBe(0);
  });

  test("rejects non-digits", () => {
    expect(() => gs1CheckDigit("12a")).toThrow();
  });

  test("warning only for 13 digits with a wrong check digit", () => {
    expect(ean13Warning("4006381333931")).toBeNull();
    expect(ean13Warning("4006381333932")).toContain("1 olmalı");
    expect(ean13Warning("ABC123")).toBeNull();
    expect(ean13Warning("96385075")).toBeNull();
  });
});

describe("in-store EAN-13", () => {
  test("prefix 2, 11-digit sequence and a valid check digit", () => {
    expect(makeInStoreEan13(1)).toBe("2000000000015");
    expect(makeInStoreEan13(2)).toBe("2000000000022");
    expect(makeInStoreEan13(123456)).toMatch(/^200000123456\d$/);
    for (const seq of [1, 9, 10, 99999, 12345678901]) expect(isValidEan13(makeInStoreEan13(seq))).toBe(true);
  });

  test("rejects bad sequence numbers", () => {
    expect(() => makeInStoreEan13(0)).toThrow();
    expect(() => makeInStoreEan13(1.5)).toThrow();
    expect(() => makeInStoreEan13(100000000000)).toThrow();
  });

  test("next free code", () => {
    expect(nextInStoreEan13([])).toBe("2000000000015");
    expect(nextInStoreEan13(["2000000000015", "2000000000022"])).toBe(makeInStoreEan13(3));
    // Other barcodes and invalid "2..." codes do not count.
    expect(nextInStoreEan13(["4006381333931", "2999999999990", "ABC"])).toBe("2000000000015");
    expect(nextInStoreEan13([makeInStoreEan13(41)])).toBe(makeInStoreEan13(42));
  });
});

describe("barcode type detection", () => {
  test.each([
    ["4006381333931", "EAN13"],
    ["2000000000015", "EAN13"],
    ["4006381333932", "CODE128"], // wrong check digit
    ["96385074", "EAN8"],
    ["96385075", "CODE128"],
    ["036000291452", "CODE128"], // UPC-A is printed as Code 128
    ["ABC-123", "CODE128"],
    ["12345", "CODE128"],
  ])("%s -> %s", (code, format) => {
    expect(detectBarcodeFormat(code)).toBe(format as never);
  });
});

describe("category based barcodes", () => {
  const f22 = { main_digits: 2, sub_digits: 2, length: 12 };
  const f11 = { main_digits: 1, sub_digits: 1, length: 12 };

  test("prefix: main number, then sub number or zeros, each with its own width", () => {
    expect(categoryPrefix(f22, 1, 1)).toBe("0101");
    expect(categoryPrefix(f22, 2)).toBe("0200");
    expect(categoryPrefix(f22, 99, 99)).toBe("9999");
    expect(categoryPrefix(f11, 1, 2)).toBe("12");
    expect(categoryPrefix({ main_digits: 3, sub_digits: 2, length: 12 }, 150, 7)).toBe("15007");
    expect(() => categoryPrefix(f22, 0)).toThrow();
    expect(() => categoryPrefix(f22, 100)).toThrow();
    expect(() => categoryPrefix(f11, 1, 10)).toThrow();
  });

  test("the example with 2 + 2 digits and 12 in total", () => {
    const next = (main: number, sub: number | null, used: string[] = []) => nextCategoryBarcode(categoryPrefix(f22, main, sub), 12, used);
    expect(next(1, 1)).toBe("010100000001"); // altın küpe
    expect(next(1, 1, ["010100000001"])).toBe("010100000002"); // gümüş küpe
    expect(next(1, 2, ["010100000001", "010100000002"])).toBe("010200000001"); // gümüş kolye
    expect(next(2, null)).toBe("020000000001"); // dior çanta
  });

  test("1 + 1 digits give the short form", () => {
    expect(nextCategoryBarcode(categoryPrefix(f11, 1, 1), 12, [])).toBe("110000000001");
    expect(nextCategoryBarcode(categoryPrefix(f11, 2), 12, [])).toBe("200000000001");
  });

  test("continues after the highest code and ignores other lengths and prefixes", () => {
    expect(nextCategoryBarcode("10", 8, ["10000007", "10000003", "100000099", "1000001", "2000000000015"])).toBe("10000008");
    expect(() => nextCategoryBarcode("0101", 6, ["010199"])).toThrow("tükendi");
  });

  test("format check: widths 1-3, length up to 12 with at least 2 product digits", () => {
    expect(categoryFormatError(f22)).toBeNull();
    expect(categoryFormatError({ main_digits: 3, sub_digits: 3, length: 8 })).toBeNull();
    expect(categoryFormatError({ main_digits: 3, sub_digits: 3, length: 7 })).toContain("8 ile 12");
    expect(categoryFormatError({ main_digits: 2, sub_digits: 2, length: 13 })).toContain("12");
    expect(categoryFormatError({ main_digits: 4, sub_digits: 2, length: 12 })).toContain("hane");
  });
});
