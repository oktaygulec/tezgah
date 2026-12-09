// Shapes shared by the API and the web app.

import { BARCODE_MODES, categoryFormatError, MAX_CATEGORY_BARCODE_LENGTH, MAX_CATEGORY_DIGITS, MIN_CATEGORY_BARCODE_LENGTH, MIN_CATEGORY_DIGITS, type BarcodeMode, type CategoryCodeFormat } from "./barcode";
import type { Discount, DiscountKind } from "./discount";
import type { BucketDef, Period } from "./report";

export interface Product {
  id: number;
  barcode: string;
  name: string;
  price_kurus: number;
  /** Pieces in stock. Can be below zero when more was sold than recorded. */
  stock_qty: number;
  /** Purchase price (alış fiyatı). Null when not entered. */
  cost_kurus: number | null;
  /** Category; null = no category. */
  category_id: number | null;
  /** Second sale price "with helium". Set only for products in a category with helium pricing. */
  helium_price_kurus: number | null;
  /** 1 = shown in the "Ürün seç" dialog of Satış. */
  favorite: 0 | 1;
  /** Time of the last photo change; null = no photo. Also used to refresh the cached photo. */
  image_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: number;
  name: string;
  /** 1 = products have two sale prices: empty and with helium (balloons). */
  helium_pricing: 0 | 1;
  /** Main category of a sub category; null for a main category. Only one level. */
  parent_id: number | null;
  /** Barcode number of the category, 1-9 (unique among its siblings); null = none. */
  code: number | null;
  /** 2-digit barcode prefix ("10" main, "11" sub), or null when the category or its main category has no number. */
  prefix: string | null;
  /** "Takı" for a main category, "Takı / Küpe" for a sub category. */
  full_name: string;
  /** Number of products in the category (its sub categories not included). */
  product_count: number;
  /** Number of sub categories. */
  sub_count: number;
}

export interface CategoryInput {
  name: string;
  helium_pricing: boolean;
  /** null or missing = main category. */
  parent_id?: number | null;
  /** 1-9, null = no number. Missing: the next free number (new category) or the saved number (edit). */
  code?: number | null;
}

/** URL of the product photo, or null when the product has none. */
export function productImageUrl(p: { id: number; image_at: string | null }): string | null {
  return p.image_at ? `/api/products/${p.id}/image?v=${encodeURIComponent(p.image_at)}` : null;
}

/** The sale price of a product, empty or with helium. */
export function salePrice(p: { price_kurus: number; helium_price_kurus: number | null }, helium: boolean): number {
  return helium && p.helium_price_kurus !== null ? p.helium_price_kurus : p.price_kurus;
}

export interface ProductInput {
  barcode: string;
  name: string;
  price_kurus: number;
  /** Purchase price; null or missing = not known. */
  cost_kurus?: number | null;
  category_id?: number | null;
  /** Required when the category has helium pricing; must be null otherwise. */
  helium_price_kurus?: number | null;
  favorite?: boolean;
}

/** How the customer paid. Orders saved before 1.9.0 have no payment type (null). "iban" (bank transfer) since 1.15.0. */
export type PaymentType = "nakit" | "kart" | "iban";

export const PAYMENT_TYPES: PaymentType[] = ["nakit", "kart", "iban"];

/** Text shown for a payment type. Null = an old order without a payment type. */
export const PAYMENT_LABELS: Record<PaymentType, string> = { nakit: "Nakit", kart: "Kredi Kartı", iban: "IBAN" };
export const NO_PAYMENT_LABEL = "Belirtilmemiş";

export function paymentLabel(p: PaymentType | null): string {
  return p ? PAYMENT_LABELS[p] : NO_PAYMENT_LABEL;
}

export interface Order {
  id: number;
  order_no: number;
  /** The net amount the customer paid (after all discounts). */
  total_kurus: number;
  created_at: string;
  /** Null only for orders saved before payment types existed. */
  payment_type: PaymentType | null;
  /** Set when the order was cancelled after it was saved. */
  cancelled_at: string | null;
  line_count: number;
  /** Cart discount (sepet indirimi). All three are null when the order has none (and for orders before 1.10.0). */
  cart_discount_kind: DiscountKind | null;
  /** Percent: hundredths of a percent (1000 = %10). Amount: kuruş. */
  cart_discount_value: number | null;
  cart_discount_kurus: number | null;
  /** Bahşiş (tip) in kuruş, on top of total_kurus. Null = no tip (and for orders before 1.13.0). Reports count it as revenue. */
  tip_kurus: number | null;
  /** All discounts of the order in kuruş: line discounts + cart discount (computed; 0 when none). */
  discount_kurus: number;
  /** Free text from the cashier (1.15.0). Null = no note (and for older orders). */
  note: string | null;
}

export interface OrderLine {
  id: number;
  order_id: number;
  product_id: number;
  barcode: string;
  name: string;
  unit_price_kurus: number;
  /** Purchase price at the time of sale; null when it was not known. */
  unit_cost_kurus: number | null;
  quantity: number;
  /** Unit price × quantity, before the line discount. */
  line_total_kurus: number;
  /** 1 = sold with helium (at the helium price). */
  helium: 0 | 1;
  /** Line discount (satır indirimi). All three are null when the line has none (and for orders before 1.10.0). */
  discount_kind: DiscountKind | null;
  /** Percent: hundredths of a percent (1000 = %10). Amount: kuruş. */
  discount_value: number | null;
  discount_kurus: number | null;
}

export interface OrderWithLines extends Order {
  lines: OrderLine[];
}

export interface NewOrderLine {
  product_id: number;
  quantity: number;
  /** The price the cashier saw; the server refuses the order when it differs. */
  unit_price_kurus: number;
  /** Sold with helium, at the helium price. */
  helium?: boolean;
  /** Line discount; the server computes the kuruş itself. */
  discount?: Discount | null;
}

/** Body of POST /api/orders. Totals sent by a client are ignored: the server prices the order itself. */
export interface NewOrder {
  lines: NewOrderLine[];
  payment_type: PaymentType;
  /** Cart discount, taken from the subtotal after the line discounts. */
  cart_discount?: Discount | null;
  /** Bahşiş (tip) in kuruş, added on top of the total. Missing, null or 0 = no tip. */
  tip_kurus?: number | null;
  /** Note of the order. Missing, null or only spaces = no note. At most ORDER_NOTE_MAX characters. */
  note?: string | null;
}

/** Longest order note, in characters. */
export const ORDER_NOTE_MAX = 500;

/** Trims a note; an empty note becomes null. */
export function normalizeNote(note: string): string | null {
  const t = note.trim();
  return t === "" ? null : t;
}

/** The problem with a note from a client, or null when it is fine (a string, or null for no note). */
export function orderNoteError(note: unknown): string | null {
  if (note === null) return null;
  if (typeof note !== "string") return "Not geçersiz.";
  if (note.trim().length > ORDER_NOTE_MAX) return `Not en fazla ${ORDER_NOTE_MAX} karakter olabilir.`;
  return null;
}

/** The discount of a saved line or order, or null (also for old rows with NULL columns). */
export function savedDiscount(kind: DiscountKind | null, value: number | null): Discount | null {
  return kind && value !== null ? { kind, value } : null;
}

export interface ImportResult {
  added: number;
  updated: number;
  failed: { line: number; text: string; reason: string }[];
}

/** Answer of POST /api/restore. */
export interface RestoreResult {
  /** File name in the backups folder that holds the data from before the restore. */
  backup: string;
  products: number;
  orders: number;
}

/** Command language of the label printer. TSPL: Xprinter, TSC and similar. PPLA: Argox (Datamax DPL compatible). */
export type PrinterLanguage = "tspl" | "ppla";

export const PRINTER_LANGUAGES: PrinterLanguage[] = ["tspl", "ppla"];

export const PRINTER_LANGUAGE_NAMES: Record<PrinterLanguage, string> = {
  tspl: "TSPL (Xprinter, TSC ve benzerleri)",
  ppla: "PPLA (Argox)",
};

export interface Settings {
  shop_name: string;
  /** Label type used on Etiket (the last choice). 0 = the first label type. */
  label_type_id: number;
  /** Windows printer name for direct printing. Empty: print through the browser dialog. */
  printer_name: string;
  printer_language: PrinterLanguage;
  print_density: number;
  print_speed: number;
  print_offset_x_mm: number;
  print_offset_y_mm: number;
  print_rotate_180: boolean;
  /**
   * PPLA only. PPLA has no label width command: X = 0 is the left end of the print head.
   * When the roll sits in the middle of the head, the image is moved right by (head width - roll width) / 2.
   */
  ppla_center_media: boolean;
  /** PPLA only: print head width. OS-214EX: 4.2" (108 mm), from its user manual. */
  ppla_head_width_mm: number;
  /** Products with this stock or less are listed in Azalan Stok. */
  low_stock_threshold: number;
  /** How "Barkod oluştur" makes a new code. */
  barcode_mode: BarcodeMode;
  /** Kategori bazlı: total number of digits of a new barcode. */
  category_barcode_length: number;
  /** Kategori bazlı: digits of the main category number (2 -> 01-99). */
  category_main_digits: number;
  /** Kategori bazlı: digits of the sub category number (2 -> 01-99). */
  category_sub_digits: number;
}

/** The digit widths of category based barcodes, from the settings. */
export const categoryCodeFormat = (s: Settings): CategoryCodeFormat => ({
  main_digits: s.category_main_digits,
  sub_digits: s.category_sub_digits,
  length: s.category_barcode_length,
});

export const DEFAULT_SETTINGS: Settings = {
  shop_name: "Tezgah",
  label_type_id: 0,
  printer_name: "",
  printer_language: "tspl",
  print_density: 8,
  print_speed: 4,
  print_offset_x_mm: 0,
  print_offset_y_mm: 0,
  print_rotate_180: false,
  ppla_center_media: true,
  ppla_head_width_mm: 108,
  low_stock_threshold: 5,
  barcode_mode: "standard",
  category_barcode_length: 12,
  category_main_digits: 2,
  category_sub_digits: 2,
};

export type NumericSettingKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];

/** Allowed range for each numeric setting: [min, max]. */
export const SETTING_RANGES: Record<NumericSettingKey, [number, number]> = {
  label_type_id: [0, Number.MAX_SAFE_INTEGER],
  print_density: [0, 15],
  print_speed: [1, 6],
  print_offset_x_mm: [-10, 10],
  print_offset_y_mm: [-10, 10],
  ppla_head_width_mm: [25, 220],
  low_stock_threshold: [0, 100000],
  category_barcode_length: [MIN_CATEGORY_BARCODE_LENGTH, MAX_CATEGORY_BARCODE_LENGTH],
  category_main_digits: [MIN_CATEGORY_DIGITS, MAX_CATEGORY_DIGITS],
  category_sub_digits: [MIN_CATEGORY_DIGITS, MAX_CATEGORY_DIGITS],
};

/** Settings that must be whole numbers. */
const INTEGER_SETTINGS: NumericSettingKey[] = ["label_type_id", "print_density", "print_speed", "low_stock_threshold", "category_barcode_length", "category_main_digits", "category_sub_digits"];

export const SETTING_LABELS: Record<NumericSettingKey, string> = {
  label_type_id: "Etiket tipi",
  print_density: "Baskı koyuluğu (0-15)",
  print_speed: "Baskı hızı (1-6)",
  print_offset_x_mm: "Sağa kaydır (mm)",
  print_offset_y_mm: "Aşağı kaydır (mm)",
  ppla_head_width_mm: "Baskı kafası genişliği (mm)",
  low_stock_threshold: "Azalan stok sınırı (adet)",
  category_barcode_length: "Barkod uzunluğu (hane)",
  category_main_digits: "Ana kategori hanesi",
  category_sub_digits: "Alt kategori hanesi",
};

/** Validates a settings object; returns a Turkish error text or null. */
export type SettingsErrors = Partial<Record<keyof Settings, string>>;

/** Checks every setting; returns one Turkish message per invalid field. */
export function settingsErrors(s: Settings): SettingsErrors {
  const errors: SettingsErrors = {};
  if (typeof s.shop_name !== "string" || s.shop_name.trim().length > 100) errors.shop_name = "Dükkan adı en fazla 100 karakter olabilir.";
  for (const [key, [min, max]] of Object.entries(SETTING_RANGES) as [NumericSettingKey, [number, number]][]) {
    const value = s[key];
    if (typeof value !== "number" || !Number.isFinite(value)) errors[key] = `${SETTING_LABELS[key]}: bir sayı yazın.`;
    else if (value < min || value > max) errors[key] = `${SETTING_LABELS[key]}: ${min} ile ${max} arasında olmalı.`;
    else if (INTEGER_SETTINGS.includes(key) && !Number.isInteger(value)) errors[key] = `${SETTING_LABELS[key]}: tam sayı olmalı.`;
  }
  for (const key of ["print_rotate_180", "ppla_center_media"] as const) {
    if (typeof s[key] !== "boolean") errors[key] = "Seçenek değeri hatalı.";
  }
  if (typeof s.printer_name !== "string" || s.printer_name.length > 200) errors.printer_name = "Yazıcı adı hatalı.";
  if (!PRINTER_LANGUAGES.includes(s.printer_language)) errors.printer_language = "Yazıcı dili hatalı.";
  if (!BARCODE_MODES.includes(s.barcode_mode)) errors.barcode_mode = "Barkod sistemi hatalı.";
  if (!errors.category_barcode_length && !errors.category_main_digits && !errors.category_sub_digits) {
    const formatError = categoryFormatError(categoryCodeFormat(s));
    if (formatError) errors.category_barcode_length = formatError;
  }
  return errors;
}

/** The first settings error, or null when all settings are valid. */
export function validateSettings(s: Settings): string | null {
  return Object.values(settingsErrors(s))[0] ?? null;
}

export interface PrintLabelInput {
  /** Base64 of the packed bitmap (see packMonochrome in shared/tspl.ts; 0 bit = black dot). */
  bitmap: string;
  width: number;
  height: number;
  copies: number;
}

export interface PrinterList {
  printers: string[];
  default: string | null;
}

export interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  notes: string;
  url: string;
}

export interface HealthResponse {
  app: "tezgah";
  ok: true;
  version: string;
}

// ---------- reports ----------

export interface ReportTotals {
  /** Net amount paid (after line and cart discounts), tips included. */
  revenue_kurus: number;
  /** Discounts given: line discounts + cart discounts. */
  discount_kurus: number;
  /** Purchase cost of the lines whose purchase price was known. */
  cost_kurus: number;
  /** Gross profit of the lines whose purchase price was known, tips included (a tip has no cost). */
  profit_kurus: number;
  /** Revenue of lines sold without a known purchase price (not in the profit). */
  unknown_cost_revenue_kurus: number;
  orders: number;
  pieces: number;
  cancelled_orders: number;
  cancelled_kurus: number;
  /** Bahşiş (tips) of the orders that were not cancelled. Already in revenue_kurus and profit_kurus. */
  tip_kurus: number;
}

export interface ReportBucket extends BucketDef {
  revenue_kurus: number;
  profit_kurus: number;
  orders: number;
  pieces: number;
}

export interface TopProduct {
  product_id: number;
  name: string;
  barcode: string;
  pieces: number;
  revenue_kurus: number;
  profit_kurus: number;
  /** True when some of these sales had no known purchase price. */
  unknown_cost: boolean;
}

/** Sales of one payment type in a period (cancelled orders left out). */
export interface PaymentTotal {
  /** Null = old orders without a payment type. */
  payment_type: PaymentType | null;
  orders: number;
  revenue_kurus: number;
  profit_kurus: number;
}

export interface SalesReport {
  /**
   * The payment filter of this report, or null for all orders. With a filter, totals, previous_totals,
   * buckets, products and the cancelled numbers count only orders of that type (old untyped orders are left out).
   * payments, previous_payments, unsold and stock are NOT filtered.
   */
  payment: PaymentType | null;
  period: Period;
  previous: Period;
  totals: ReportTotals;
  previous_totals: ReportTotals;
  buckets: ReportBucket[];
  /**
   * Sales by payment type: always one row for "nakit", "kart" and "iban" (in that order, zeros allowed),
   * then a null row only when the period has old orders without a payment type.
   */
  payments: PaymentTotal[];
  previous_payments: PaymentTotal[];
  /** Every product sold in the period, most pieces first. */
  products: TopProduct[];
  /** Products in stock that sold nothing in the period (up to 50, highest stock value first). */
  unsold: { product_id: number; name: string; barcode: string; stock_qty: number; cost_kurus: number | null; price_kurus: number }[];
  /** Current stock value (not tied to the period). */
  stock: { pieces: number; cost_value_kurus: number; sale_value_kurus: number; products_without_cost: number };
}

export interface LowStockItem extends Product {
  sold_30d: number;
}

/** One bulk price change (Toplu Fiyat), kept so that it can be undone. */
export interface PriceBatch {
  id: number;
  description: string;
  created_at: string;
  /** Set when the change was undone. */
  undone_at: string | null;
  /** Number of products whose prices changed. */
  product_count: number;
}

export interface PriceBatchResult {
  batch: PriceBatch;
  /** Products whose prices changed (for printing new labels). */
  product_ids: number[];
}

export interface PriceUndoResult {
  /** Prices set back to the old value. */
  restored: number;
  /** Prices left as they are, because they were changed again after the bulk change. */
  skipped: number;
  product_ids: number[];
}
