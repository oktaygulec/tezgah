// Label types (etiket tipleri): the size, layout and content options of one kind of label roll.
// The printer settings (printer, language, darkness, speed, offsets, rotation) are in Settings.

export type LabelLayout = "standart" | "katlanir" | "katlanir_barkod" | "katlanir_barkod_fiyat";

export const LABEL_LAYOUTS: LabelLayout[] = ["standart", "katlanir", "katlanir_barkod", "katlanir_barkod_fiyat"];

export const LAYOUT_NAMES: Record<LabelLayout, string> = {
  standart: "Standart (ad, fiyat, barkod)",
  katlanir: "Katlanır (iki yarım aynı, takı etiketi)",
  katlanir_barkod: "Katlanır (bir yarım barkod, bir yarım fiyat)",
  katlanir_barkod_fiyat: "Katlanır (iki yarımda barkod ve fiyat)",
};

/** Folded layouts: the printable part is two halves, folded around the item. */
export const isFolded = (layout: LabelLayout) => layout !== "standart";

/**
 * How the barcode and the price sit in each half of the "katlanir_barkod_fiyat" layout:
 * side by side, or one over the other (and which one is on top).
 */
export type HalfDirection = "yatay" | "dikey_fiyat_ustte" | "dikey_barkod_ustte";

export const HALF_DIRECTIONS: HalfDirection[] = ["yatay", "dikey_fiyat_ustte", "dikey_barkod_ustte"];

export const HALF_DIRECTION_NAMES: Record<HalfDirection, string> = {
  yatay: "Yatay (barkod solda, fiyat sağda)",
  dikey_fiyat_ustte: "Dikey (fiyat üstte, barkod altta)",
  dikey_barkod_ustte: "Dikey (barkod üstte, fiyat altta)",
};

/** The layout has a "Yön" choice. */
export const hasDirection = (layout: LabelLayout) => layout === "katlanir_barkod_fiyat";

/** The label type uses barcode_height_mm: the standard layout and the vertical barcode + price halves. */
export const usesBarcodeHeight = (t: Pick<LabelTypeInput, "layout" | "direction">) =>
  t.layout === "standart" || (hasDirection(t.layout) && t.direction !== "yatay");

export interface LabelTypeInput {
  name: string;
  layout: LabelLayout;
  /** "katlanir_barkod_fiyat" only: the barcode and the price side by side or one over the other. */
  direction: HalfDirection;
  /** Width of the printable part. On a folded label: both halves together. */
  width_mm: number;
  height_mm: number;
  /**
   * Full width of the roll (backing paper), with an unprintable tail if the label has one.
   * The printer is told this width, and the printable part sits at print_x_mm from its left edge.
   * Equal to width_mm for a normal label.
   */
  paper_width_mm: number;
  /** Distance from the left edge of the roll to the left edge of the printable part. */
  print_x_mm: number;
  /** Gap between two labels on the roll. */
  gap_mm: number;
  margin_mm: number;
  show_name: boolean;
  show_price: boolean;
  /**
   * Height of the bars: the standard layout and the vertical barcode + price halves.
   * (The other folded barcodes use all the height they have.)
   */
  barcode_height_mm: number;
  name_font_pt: number;
  price_font_pt: number;
  /** Standard layout and the barcode half of a folded label. */
  digits_font_pt: number;
}

export interface LabelType extends LabelTypeInput {
  id: number;
}

/** The first label type of a new database; also the old single label setting defaults (before 1.10). */
export const DEFAULT_LABEL_TYPE: LabelTypeInput = {
  name: "Standart 40×30",
  layout: "standart",
  direction: "yatay",
  width_mm: 40,
  height_mm: 30,
  paper_width_mm: 40,
  print_x_mm: 0,
  gap_mm: 2,
  margin_mm: 1.5,
  show_name: true,
  show_price: true,
  barcode_height_mm: 10,
  name_font_pt: 8,
  price_font_pt: 16,
  digits_font_pt: 7,
};

/** Jewelry "rat-tail" label: 45 × 10 mm printable part in two halves, folded around the item. */
export const FOLDED_LABEL_TYPE: LabelTypeInput = {
  name: "Takı 45×10 (katlanır)",
  layout: "katlanir",
  direction: "yatay",
  width_mm: 45,
  height_mm: 10,
  paper_width_mm: 45,
  print_x_mm: 0,
  gap_mm: 2,
  margin_mm: 0.5,
  show_name: false,
  show_price: true,
  barcode_height_mm: 3,
  name_font_pt: 5,
  price_font_pt: 16,
  digits_font_pt: 7,
};

export type LabelTypeNumberKey = { [K in keyof LabelTypeInput]: LabelTypeInput[K] extends number ? K : never }[keyof LabelTypeInput];

/** Allowed range for each number: [min, max]. */
export const LABEL_TYPE_RANGES: Record<LabelTypeNumberKey, [number, number]> = {
  width_mm: [10, 120],
  height_mm: [5, 120],
  paper_width_mm: [10, 120],
  print_x_mm: [0, 110],
  gap_mm: [0, 20],
  margin_mm: [0, 10],
  barcode_height_mm: [3, 60],
  name_font_pt: [4, 30],
  price_font_pt: [4, 60],
  digits_font_pt: [4, 20],
};

export const LABEL_TYPE_LABELS: Record<LabelTypeNumberKey, string> = {
  width_mm: "Etiket genişliği (mm)",
  height_mm: "Etiket yüksekliği (mm)",
  paper_width_mm: "Rulo genişliği (mm)",
  print_x_mm: "Etiketin soldan uzaklığı (mm)",
  gap_mm: "Etiketler arası boşluk (mm)",
  margin_mm: "Kenar boşluğu (mm)",
  barcode_height_mm: "Barkod yüksekliği (mm)",
  name_font_pt: "Ürün adı yazı boyu (pt)",
  price_font_pt: "Fiyat yazı boyu (pt)",
  digits_font_pt: "Barkod rakamları yazı boyu (pt)",
};

export const MAX_LABEL_TYPE_NAME = 60;

export type LabelTypeErrors = Partial<Record<keyof LabelTypeInput, string>>;

/** Checks a label type; returns one Turkish message per invalid field. */
export function labelTypeErrors(t: LabelTypeInput): LabelTypeErrors {
  const errors: LabelTypeErrors = {};
  if (typeof t.name !== "string" || !t.name.trim()) errors.name = "Etiket tipine bir ad verin.";
  else if (t.name.trim().length > MAX_LABEL_TYPE_NAME) errors.name = `Etiket tipinin adı en fazla ${MAX_LABEL_TYPE_NAME} karakter olabilir.`;
  if (!LABEL_LAYOUTS.includes(t.layout)) errors.layout = "Etiket düzeni hatalı.";
  if (!HALF_DIRECTIONS.includes(t.direction)) errors.direction = "Etiket yönü hatalı.";
  for (const [key, [min, max]] of Object.entries(LABEL_TYPE_RANGES) as [LabelTypeNumberKey, [number, number]][]) {
    const value = t[key];
    if (typeof value !== "number" || !Number.isFinite(value)) errors[key] = `${LABEL_TYPE_LABELS[key]}: bir sayı yazın.`;
    else if (value < min || value > max) errors[key] = `${LABEL_TYPE_LABELS[key]}: ${min} ile ${max} arasında olmalı.`;
  }
  for (const key of ["show_name", "show_price"] as const) {
    if (typeof t[key] !== "boolean") errors[key] = "Seçenek değeri hatalı.";
  }
  // Fields that depend on each other.
  if (!errors.paper_width_mm && !errors.print_x_mm && !errors.width_mm && t.print_x_mm + t.width_mm > t.paper_width_mm + 1e-9) {
    errors.paper_width_mm = `${LABEL_TYPE_LABELS.paper_width_mm}: etiket genişliği ile soldan uzaklığın toplamından (${round1(t.print_x_mm + t.width_mm)} mm) küçük olamaz.`;
  }
  if (!errors.margin_mm && !errors.width_mm && !errors.height_mm) {
    const partWidth = isFolded(t.layout) ? t.width_mm / 2 : t.width_mm;
    if (t.margin_mm * 2 >= Math.min(partWidth, t.height_mm)) errors.margin_mm = `${LABEL_TYPE_LABELS.margin_mm}: etiket için çok büyük.`;
  }
  if (usesBarcodeHeight(t) && !errors.barcode_height_mm && !errors.margin_mm && !errors.height_mm) {
    if (t.barcode_height_mm >= t.height_mm - 2 * t.margin_mm) {
      errors.barcode_height_mm = `${LABEL_TYPE_LABELS.barcode_height_mm}: etiketin iç yüksekliğinden küçük olmalı.`;
    }
  }
  if (isFolded(t.layout) && t.show_name === false && t.show_price === false) {
    errors.show_price = "Katlanır etikette ürün adı veya fiyattan en az biri gösterilmeli.";
  }
  return errors;
}

/** The first error of a label type, or null when it is valid. */
export function validateLabelType(t: LabelTypeInput): string | null {
  return Object.values(labelTypeErrors(t))[0] ?? null;
}

const round1 = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** "40×30" style size text for names. */
export const sizeText = (w: number, h: number) => `${round1(w)}×${round1(h)}`;
