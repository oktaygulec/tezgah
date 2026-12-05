import { describe, expect, test } from "bun:test";
import { DEFAULT_LABEL_TYPE, FOLDED_LABEL_TYPE, labelTypeErrors } from "../src/shared/labelTypes";
import { DEFAULT_SETTINGS, settingsErrors, validateSettings } from "../src/shared/types";
import { barcodeError, nameError, priceKurusError, priceTextError } from "../src/shared/validate";

describe("product field rules", () => {
  test("barcode", () => {
    expect(barcodeError("4006381333931")).toBeNull();
    expect(barcodeError("ABC-12/34.5")).toBeNull();
    expect(barcodeError("")).toContain("boş");
    expect(barcodeError("12 34")).toContain("boşluk");
    expect(barcodeError("X".repeat(65))).toContain("64");
    expect(barcodeError("ÇAY123")).toContain("Türkçe harf");
  });

  test("name", () => {
    expect(nameError("Çay Rize 500 g")).toBeNull();
    expect(nameError("")).toContain("boş");
    expect(nameError("a".repeat(201))).toContain("200");
    expect(nameError("a\tb")).toContain("geçersiz");
  });

  test("price text", () => {
    expect(priceTextError("12,50")).toBeNull();
    expect(priceTextError("0")).toBeNull();
    expect(priceTextError("")).toContain("boş");
    expect(priceTextError("-5")).toContain("eksi");
    expect(priceTextError("abc")).toContain("Örnek");
    expect(priceTextError("12,505,1")).toContain("anlaşılamadı");
  });

  test("price in kuruş", () => {
    expect(priceKurusError(1250)).toBeNull();
    expect(priceKurusError(-1)).toContain("eksi");
    expect(priceKurusError(1.5)).toContain("geçersiz");
    expect(priceKurusError("12")).toContain("geçersiz");
    expect(priceKurusError(100_000_000_01)).toContain("en fazla");
  });
});

describe("settings rules", () => {
  test("defaults are valid", () => {
    expect(settingsErrors(DEFAULT_SETTINGS)).toEqual({});
    expect(validateSettings(DEFAULT_SETTINGS)).toBeNull();
  });

  test("one message per invalid field", () => {
    const errors = settingsErrors({ ...DEFAULT_SETTINGS, print_offset_x_mm: Number.NaN, print_density: 3.5, print_speed: 9 });
    expect(Object.keys(errors).sort()).toEqual(["print_density", "print_offset_x_mm", "print_speed"]);
    expect(errors.print_offset_x_mm).toContain("sayı");
    expect(errors.print_density).toContain("tam sayı");
    expect(errors.print_speed).toContain("1 ile 6");
  });

  test("printer language and PPLA head width", () => {
    expect(settingsErrors({ ...DEFAULT_SETTINGS, printer_language: "zpl" as never }).printer_language).toContain("dili");
    expect(settingsErrors({ ...DEFAULT_SETTINGS, printer_language: "ppla" })).toEqual({});
    expect(settingsErrors({ ...DEFAULT_SETTINGS, ppla_head_width_mm: 10 }).ppla_head_width_mm).toContain("25 ile 220");
  });
});

describe("label type rules", () => {
  test("defaults are valid", () => {
    expect(labelTypeErrors(DEFAULT_LABEL_TYPE)).toEqual({});
    expect(labelTypeErrors(FOLDED_LABEL_TYPE)).toEqual({});
  });

  test("one message per invalid field, in Turkish", () => {
    const errors = labelTypeErrors({ ...DEFAULT_LABEL_TYPE, name: " ", width_mm: Number.NaN, height_mm: 200 });
    expect(Object.keys(errors).sort()).toEqual(["height_mm", "name", "width_mm"]);
    expect(errors.name).toContain("ad verin");
    expect(errors.width_mm).toContain("sayı");
    expect(errors.height_mm).toContain("5 ile 120");
  });

  test("fields that depend on each other", () => {
    expect(labelTypeErrors({ ...DEFAULT_LABEL_TYPE, height_mm: 20, margin_mm: 10 }).margin_mm).toContain("çok büyük");
    expect(labelTypeErrors({ ...DEFAULT_LABEL_TYPE, height_mm: 15, barcode_height_mm: 13 }).barcode_height_mm).toContain("iç yüksekliğinden");
    // The folded layout has no barcode, but each half must hold the margins.
    expect(labelTypeErrors({ ...FOLDED_LABEL_TYPE, barcode_height_mm: 20 })).toEqual({});
    expect(labelTypeErrors({ ...FOLDED_LABEL_TYPE, margin_mm: 5 }).margin_mm).toContain("çok büyük");
    expect(labelTypeErrors({ ...FOLDED_LABEL_TYPE, show_name: false, show_price: false }).show_price).toContain("en az biri");
    // Barcode + price folded layout: the same half rules; the bars use the height of the half.
    const barcodeHalf = { ...FOLDED_LABEL_TYPE, layout: "katlanir_barkod" as const };
    expect(labelTypeErrors({ ...barcodeHalf, barcode_height_mm: 20 })).toEqual({});
    expect(labelTypeErrors({ ...barcodeHalf, margin_mm: 5 }).margin_mm).toContain("çok büyük");
    expect(labelTypeErrors({ ...barcodeHalf, show_name: false, show_price: false }).show_price).toContain("en az biri");
    // Barcode and price on each half: the same half rules.
    const barcodePrice = { ...FOLDED_LABEL_TYPE, layout: "katlanir_barkod_fiyat" as const };
    expect(labelTypeErrors({ ...barcodePrice, barcode_height_mm: 20 })).toEqual({});
    expect(labelTypeErrors({ ...barcodePrice, margin_mm: 5 }).margin_mm).toContain("çok büyük");
    expect(labelTypeErrors({ ...barcodePrice, show_name: false, show_price: false }).show_price).toContain("en az biri");
    // Vertical halves use the barcode height, which must leave room in the half.
    const vertical = { ...barcodePrice, direction: "dikey_fiyat_ustte" as const, height_mm: 30, barcode_height_mm: 10 };
    expect(labelTypeErrors(vertical)).toEqual({});
    expect(labelTypeErrors({ ...vertical, direction: "dikey_barkod_ustte" })).toEqual({});
    expect(labelTypeErrors({ ...vertical, barcode_height_mm: 29 }).barcode_height_mm).toContain("iç yüksekliğinden");
    expect(labelTypeErrors({ ...vertical, direction: "yan" as never }).direction).toContain("yönü");
    // The printable part must fit on the roll.
    expect(labelTypeErrors({ ...FOLDED_LABEL_TYPE, paper_width_mm: 80, print_x_mm: 10 })).toEqual({});
    expect(labelTypeErrors({ ...FOLDED_LABEL_TYPE, paper_width_mm: 50, print_x_mm: 10 }).paper_width_mm).toContain("55 mm");
  });
});
