// Barcode helpers shared by server, web and tests.

export type BarcodeFormat = "EAN13" | "EAN8" | "CODE128";

/** In-store EAN-13 codes start with this digit (GS1 "restricted circulation" range). */
export const IN_STORE_PREFIX = "2";
const IN_STORE_SEQ_DIGITS = 11; // 1 prefix + 11 sequence + 1 check = 13
export const IN_STORE_MAX_SEQ = 10 ** IN_STORE_SEQ_DIGITS - 1;

/**
 * GS1 check digit for a payload without its check digit
 * (12 digits for EAN-13, 7 for EAN-8, 11 for UPC-A).
 * Weights alternate 3,1,3,1... starting from the rightmost payload digit.
 */
export function gs1CheckDigit(payload: string): number {
  if (!/^\d+$/.test(payload)) throw new Error(`Barkod yalnızca rakam içermeli: ${payload}`);
  let sum = 0;
  for (let i = 0; i < payload.length; i++) {
    const digit = payload.charCodeAt(payload.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheckDigit(code: string, length: number): boolean {
  if (code.length !== length || !/^\d+$/.test(code)) return false;
  return gs1CheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

export const isValidEan13 = (code: string) => hasValidCheckDigit(code, 13);
export const isValidEan8 = (code: string) => hasValidCheckDigit(code, 8);
export const isValidUpcA = (code: string) => hasValidCheckDigit(code, 12);

/** Which symbology to print for a stored barcode text. */
export function detectBarcodeFormat(code: string): BarcodeFormat {
  if (isValidEan13(code)) return "EAN13";
  if (isValidEan8(code)) return "EAN8";
  return "CODE128";
}

/**
 * Warning text for a hand-typed 13-digit code with a wrong check digit,
 * or null when there is nothing to warn about.
 */
export function ean13Warning(code: string): string | null {
  if (!/^\d{13}$/.test(code) || isValidEan13(code)) return null;
  const expected = gs1CheckDigit(code.slice(0, 12));
  return `Kontrol hanesi hatalı: son rakam ${expected} olmalı. Yine de kaydedebilirsiniz.`;
}

/** Builds the in-store EAN-13 for a sequence number: "2" + 11-digit sequence + check digit. */
export function makeInStoreEan13(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > IN_STORE_MAX_SEQ) {
    throw new Error(`Geçersiz barkod sıra numarası: ${seq}`);
  }
  const payload = IN_STORE_PREFIX + String(seq).padStart(IN_STORE_SEQ_DIGITS, "0");
  return payload + gs1CheckDigit(payload);
}

/** Next free in-store code, given every barcode already in use. */
export function nextInStoreEan13(existing: Iterable<string>): string {
  const used = new Set(existing);
  let max = 0;
  for (const code of used) {
    if (code.startsWith(IN_STORE_PREFIX) && isValidEan13(code)) {
      max = Math.max(max, Number(code.slice(1, 12)));
    }
  }
  for (let seq = max + 1; seq <= IN_STORE_MAX_SEQ; seq++) {
    const code = makeInStoreEan13(seq);
    if (!used.has(code)) return code;
  }
  throw new Error("Mağaza içi barkod numaraları tükendi.");
}

// ---------- category based barcodes ----------

/**
 * How "Barkod oluştur" makes a code (setting barcode_mode).
 * standard: in-store EAN-13 ("2" + sequence + check digit).
 * category: <main category no><sub category no, or zeros><zeros><product no>, no check digit.
 * Each part has a fixed number of digits (settings), so a code can always be read back.
 * 2 + 2 digits, 12 in total: Takı 1 / Küpe 1, product 1 -> 0101 00000001 = "010100000001".
 */
export type BarcodeMode = "standard" | "category";
export const BARCODE_MODES: BarcodeMode[] = ["standard", "category"];
export const BARCODE_MODE_NAMES: Record<BarcodeMode, string> = { standard: "Standart", category: "Kategori bazlı" };

/** The digit widths of a category based code. */
export interface CategoryCodeFormat {
  /** Digits of the main category number (1-3). */
  main_digits: number;
  /** Digits of the sub category number (1-3). */
  sub_digits: number;
  /** Total digits of the code. */
  length: number;
}

export const MIN_CATEGORY_DIGITS = 1;
export const MAX_CATEGORY_DIGITS = 3;
/** The product number has at least this many digits. */
export const MIN_PRODUCT_DIGITS = 2;
export const MIN_CATEGORY_BARCODE_LENGTH = 4;
/**
 * At most 12 digits. A 13-digit code with a valid check digit by chance would print as EAN-13, and some
 * scanners drop the first 0 of an EAN-13 (they treat it as UPC-A). Then the scan would not find the product.
 */
export const MAX_CATEGORY_BARCODE_LENGTH = 12;

/** The highest category number for a digit width: 2 digits -> 99. */
export const maxCategoryCode = (digits: number) => 10 ** digits - 1;

export const isCategoryCode = (code: unknown, digits: number): code is number =>
  typeof code === "number" && Number.isInteger(code) && code >= 1 && code <= maxCategoryCode(digits);

/** Turkish error text when the widths do not go together, or null. */
export function categoryFormatError(f: CategoryCodeFormat): string | null {
  const ok = (n: number) => Number.isInteger(n) && n >= MIN_CATEGORY_DIGITS && n <= MAX_CATEGORY_DIGITS;
  if (!ok(f.main_digits) || !ok(f.sub_digits)) return `Kategori hane sayısı ${MIN_CATEGORY_DIGITS} ile ${MAX_CATEGORY_DIGITS} arasında olmalı.`;
  const min = Math.max(MIN_CATEGORY_BARCODE_LENGTH, f.main_digits + f.sub_digits + MIN_PRODUCT_DIGITS);
  if (!Number.isInteger(f.length) || f.length < min || f.length > MAX_CATEGORY_BARCODE_LENGTH) {
    return `Barkod uzunluğu ${min} ile ${MAX_CATEGORY_BARCODE_LENGTH} arasında olmalı (kategori haneleri + en az ${MIN_PRODUCT_DIGITS} ürün hanesi).`;
  }
  return null;
}

/** The category part of a code: main 1, sub 1 -> "0101"; main 2 without sub -> "0200" (2 + 2 digits). */
export function categoryPrefix(f: CategoryCodeFormat, mainCode: number, subCode: number | null = null): string {
  if (!isCategoryCode(mainCode, f.main_digits) || (subCode !== null && !isCategoryCode(subCode, f.sub_digits))) {
    throw new Error(`Geçersiz kategori numarası: ${mainCode}/${subCode}`);
  }
  return String(mainCode).padStart(f.main_digits, "0") + String(subCode ?? 0).padStart(f.sub_digits, "0");
}

/** Category part + product number, filled with zeros to the total length: ("0101", 1, 12) -> "010100000001". */
export function makeCategoryBarcode(prefix: string, seq: number, length: number): string {
  if (!/^\d+$/.test(prefix) || length - prefix.length < 1) throw new Error(`Geçersiz kategori ön eki: ${prefix}`);
  if (!Number.isInteger(seq) || seq < 1 || seq > 10 ** (length - prefix.length) - 1) throw new Error(`Geçersiz ürün numarası: ${seq}`);
  return prefix + String(seq).padStart(length - prefix.length, "0");
}

/** Next free code of a category: one more than the highest code with this prefix and length. */
export function nextCategoryBarcode(prefix: string, length: number, existing: Iterable<string>): string {
  const used = new Set(existing);
  const digits = length - prefix.length;
  const pattern = new RegExp(`^${prefix}\\d{${digits}}$`);
  let max = 0;
  for (const code of used) if (pattern.test(code)) max = Math.max(max, Number(code.slice(prefix.length)));
  for (let seq = max + 1; seq <= 10 ** digits - 1; seq++) {
    const code = makeCategoryBarcode(prefix, seq, length);
    if (!used.has(code)) return code;
  }
  throw new Error(`${prefix} ile başlayan barkod numaraları tükendi.`);
}
