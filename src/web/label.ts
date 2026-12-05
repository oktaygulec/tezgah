// Draws one product label as a black-and-white image at the printer's resolution (203 dpi).
// The same image is the on-screen preview, the direct print data (TSPL or PPLA), and the browser print fallback.
//
// The image is as wide as the roll (label type paper_width_mm). The printable part starts at print_x_mm;
// for a normal label both are the same, so the image is the label itself.
// Layouts: "standart" (name, price, barcode), "katlanir" (two halves with the same content, for jewelry
// labels that are folded around the item, so each half shows on one side), "katlanir_barkod"
// (folded, the barcode on one half and the price on the other) and "katlanir_barkod_fiyat"
// (folded, each half has the barcode and the price, side by side or one over the other).

import JsBarcode from "jsbarcode";
import { detectBarcodeFormat, type BarcodeFormat } from "../shared/barcode";
import { isFolded, type LabelTypeInput } from "../shared/labelTypes";
import { formatMoney } from "../shared/money";
import { DOTS_PER_MM, packMonochrome } from "../shared/tspl";
import type { PrintLabelInput, Settings } from "../shared/types";
import { h } from "./ui";

const DOTS_PER_PT = (DOTS_PER_MM * 25.4) / 72; // ≈ 2.82
const MIN_MODULE = 2; // narrowest bar: 2 dots = 0.25 mm
const MAX_MODULE = 4;
const MIN_FONT_PT = 4;
const FONT = "Arial, Helvetica, sans-serif";
const THRESHOLD = 160;

/** Quiet zones in modules. EAN-13 already draws 12 blank modules on its left for the first digit. */
const QUIET_ZONE: Record<BarcodeFormat, [number, number]> = {
  EAN13: [0, 7],
  EAN8: [7, 7],
  CODE128: [10, 10],
};

export interface LabelProduct {
  barcode: string;
  name: string;
  price_kurus: number;
  /** Balloons: a second, smaller price line "Helyumlu … ₺". */
  helium_price_kurus?: number | null;
}

/** The helium line is this much of the price font size. */
const HELIUM_SCALE = 0.6;

/** The printer settings that change the drawing. */
export type LabelPrinterSettings = Pick<Settings, "print_offset_x_mm" | "print_offset_y_mm">;

export interface RenderedLabel {
  canvas: HTMLCanvasElement;
  /** Turkish warnings for the preview (barcode too wide, text shrunk). */
  warnings: string[];
  type: LabelTypeInput;
}

function drawBarcode(code: string, format: BarcodeFormat, module: number, heightDots: number, fontDots: number, text: boolean) {
  const canvas = document.createElement("canvas");
  const [left, right] = QUIET_ZONE[format];
  try {
    JsBarcode(canvas, code, {
      format,
      width: module,
      height: heightDots,
      fontSize: fontDots,
      textMargin: 2,
      margin: 0,
      marginLeft: left * module,
      marginRight: right * module,
      displayValue: text,
      font: FONT,
      background: "#ffffff",
    });
  } catch (e) {
    throw new Error(`Barkod çizilemedi (${code}): ${(e as Error).message ?? e}`);
  }
  return canvas;
}

/** Splits text into at most `maxLines` lines that fit `maxWidth`; the last line ends with "…" if cut. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const fits = (t: string) => ctx.measureText(t).width <= maxWidth;
  const lines: string[] = [];
  let rest = text.trim().split(/\s+/);
  while (rest.length && lines.length < maxLines) {
    let line = rest[0]!;
    let used = 1;
    while (used < rest.length && fits(`${line} ${rest[used]}`)) line += ` ${rest[used++]}`;
    rest = rest.slice(used);
    if (lines.length === maxLines - 1 && (rest.length || !fits(line))) {
      // last allowed line: cut and add an ellipsis
      let cut = rest.length ? `${line} ${rest.join(" ")}` : line;
      while (cut.length > 1 && !fits(`${cut}…`)) cut = cut.slice(0, -1);
      line = `${cut.trimEnd()}…`;
      rest = [];
    } else if (!fits(line)) {
      // one word wider than the label: cut it by characters
      let cut = line;
      while (cut.length > 1 && !fits(cut)) cut = cut.slice(0, -1);
      rest = [line.slice(cut.length), ...rest];
      line = cut;
    }
    lines.push(line);
  }
  return lines;
}

/** Short price for small labels: "550₺", "12,50₺", "1.250₺". */
export function shortPrice(kurus: number): string {
  const whole = kurus % 100 === 0;
  const number = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(kurus / 100);
  return `${number}₺`;
}

/** Where the printable part is, in dots. */
interface Area {
  left: number;
  width: number;
  height: number;
  margin: number;
}

/** Standard layout: name (2 lines), price (and helium price), barcode at the bottom. */
function drawStandard(ctx: CanvasRenderingContext2D, product: LabelProduct, t: LabelTypeInput, area: Area, warnings: string[], prepare: () => void) {
  const { left, width, height, margin } = area;
  const innerW = width - 2 * margin;
  const innerH = height - 2 * margin;
  const format = detectBarcodeFormat(product.barcode);

  // 1. Barcode: measure the width in modules, then use the widest whole number of dots per module that fits.
  const modules = drawBarcode(product.barcode, format, 1, 10, 10, false).width;
  const fit = Math.floor(innerW / modules);
  const module = Math.min(MAX_MODULE, Math.max(MIN_MODULE, fit));
  if (fit < MIN_MODULE) {
    warnings.push(`Barkod etikete sığmıyor: ${((modules * MIN_MODULE) / DOTS_PER_MM).toFixed(1)} mm genişlik gerekiyor, ${(innerW / DOTS_PER_MM).toFixed(1)} mm var.`);
  }
  const barcode = drawBarcode(
    product.barcode,
    format,
    module,
    Math.round(t.barcode_height_mm * DOTS_PER_MM),
    Math.round(t.digits_font_pt * DOTS_PER_PT),
    true,
  );
  if (barcode.height > innerH) warnings.push("Barkod etiketin yüksekliğine sığmıyor. Barkod yüksekliğini azaltın.");

  // 2. Text: shrink the fonts (never the bars) when there is not enough room above the barcode.
  const gap = 4;
  const textSpace = Math.max(0, innerH - barcode.height - gap);
  let namePx = t.name_font_pt * DOTS_PER_PT;
  let pricePx = t.price_font_pt * DOTS_PER_PT;
  const helium = t.show_price && product.helium_price_kurus !== null && product.helium_price_kurus !== undefined ? product.helium_price_kurus : null;
  const priceLines = helium === null ? 1.1 : 1.1 + HELIUM_SCALE * 1.15;
  const needed = (t.show_name ? 2 * namePx * 1.15 : 0) + (t.show_price ? pricePx * priceLines : 0);
  if (needed > textSpace) {
    const scale = textSpace / needed;
    const minPx = MIN_FONT_PT * DOTS_PER_PT;
    namePx = Math.max(minPx, namePx * scale);
    pricePx = Math.max(minPx, pricePx * scale);
    const minNeeded = (t.show_name ? 2 * minPx * 1.15 : 0) + (t.show_price ? minPx * priceLines : 0);
    warnings.push(
      textSpace < minNeeded
        ? "Yazılar için yer çok az. Barkod yüksekliğini azaltın veya etiketi büyütün."
        : "Yer az olduğu için yazılar küçültüldü.",
    );
  }

  // 3. Draw.
  prepare();
  const centerX = left + width / 2;
  const barcodeTop = height - margin - barcode.height;

  let y = margin;
  if (t.show_name) {
    ctx.font = `bold ${namePx}px ${FONT}`;
    for (const line of wrapText(ctx, product.name, innerW, 2)) {
      ctx.fillText(line, centerX, y);
      y += namePx * 1.15;
    }
  }
  if (t.show_price) {
    ctx.font = `bold ${pricePx}px ${FONT}`;
    // Centre the price (and the helium line) in the space between the name and the barcode.
    const heliumPx = Math.max(MIN_FONT_PT * DOTS_PER_PT, pricePx * HELIUM_SCALE);
    const block = pricePx + (helium === null ? 0 : heliumPx * 1.15);
    const top = y + Math.max(0, (barcodeTop - gap - y - block) / 2);
    ctx.fillText(formatMoney(product.price_kurus), centerX, top);
    if (helium !== null) {
      ctx.font = `bold ${heliumPx}px ${FONT}`;
      ctx.fillText(`Helyumlu ${formatMoney(helium)}`, centerX, top + pricePx * 1.1, innerW);
    }
  }
  ctx.drawImage(barcode, left + Math.round((width - barcode.width) / 2), barcodeTop);
}

/** What each half of a folded label shows: the name/price text, the barcode, or both side by side. */
type FoldedPart = "text" | "barcode" | "barcode_text";
const FOLDED_PARTS: Record<Exclude<LabelTypeInput["layout"], "standart">, [FoldedPart, FoldedPart]> = {
  katlanir: ["text", "text"],
  katlanir_barkod: ["barcode", "text"],
  katlanir_barkod_fiyat: ["barcode_text", "barcode_text"],
};

/**
 * Folded layouts: the printable part is two halves side by side, folded around the item.
 * "katlanir": each half gets the same text (an optional small product name and the price).
 * "katlanir_barkod": the left half gets the barcode, the right half gets the text.
 * "katlanir_barkod_fiyat": each half gets the barcode and the text, side by side or one over the other
 * (label type "direction").
 */
function drawFolded(ctx: CanvasRenderingContext2D, product: LabelProduct, t: LabelTypeInput, area: Area, warnings: string[], prepare: () => void) {
  const { left, width, height, margin } = area;
  const half = width / 2;
  prepare();
  FOLDED_PARTS[t.layout as keyof typeof FOLDED_PARTS].forEach((kind, part) => {
    const partLeft = left + part * half;
    const box = { left: partLeft + margin, width: half - 2 * margin, top: margin, height: height - 2 * margin };
    if (kind === "text") drawText(ctx, product, t, box, warnings);
    else if (kind === "barcode") {
      const left = Math.round(partLeft);
      drawBarcodeBox(ctx, product.barcode, t, { left: left + margin, width: Math.round(half) - 2 * margin, top: margin, height: height - 2 * margin }, warnings);
    } else if (t.direction === "yatay") drawBarcodeBesideText(ctx, product, t, box, warnings);
    else drawBarcodeOverText(ctx, product, t, box, warnings);
  });
}

/** Where one part of a folded label is drawn, in dots, with the margins already taken off. */
interface Box {
  left: number;
  width: number;
  top: number;
  height: number;
}

/**
 * The text of a folded label part: an optional small product name (one line) over the large bold price.
 * The fonts get smaller when the text does not fit the box. The text is centred in the box.
 */
function drawText(ctx: CanvasRenderingContext2D, product: LabelProduct, t: LabelTypeInput, box: Box, warnings: string[]) {
  const minPx = MIN_FONT_PT * DOTS_PER_PT;
  const price = shortPrice(product.price_kurus);
  const lineGap = 2;
  let namePx = t.name_font_pt * DOTS_PER_PT;
  let pricePx = t.price_font_pt * DOTS_PER_PT;
  const measure = (px: number) => {
    ctx.font = `bold ${px}px ${FONT}`;
    ctx.textBaseline = "alphabetic"; // the bounding box below is measured from this baseline
    const m = ctx.measureText(price);
    return { width: m.width, height: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, ascent: m.actualBoundingBoxAscent };
  };
  // The price must fit the width of the box.
  let shrunk = false;
  if (t.show_price) {
    const w = measure(pricePx).width;
    if (w > box.width) {
      pricePx *= box.width / w;
      shrunk = true;
    }
  }
  // Then the name line and the price must fit the height.
  const nameLine = () => (t.show_name ? namePx * 1.1 + (t.show_price ? lineGap : 0) : 0);
  const block = () => nameLine() + (t.show_price ? measure(pricePx).height : 0);
  if (block() > box.height) {
    const scale = box.height / block();
    namePx *= scale;
    pricePx *= scale;
    shrunk = true;
  }
  if (namePx < minPx || pricePx < minPx) {
    namePx = Math.max(minPx, namePx);
    pricePx = Math.max(minPx, pricePx);
    warnings.push("Yazılar için yer çok az. Yazı boyunu küçültün veya ürün adını kapatın.");
  } else if (shrunk) {
    warnings.push("Fiyat yarım etikete sığmadığı için küçültüldü.");
  }

  const p = measure(pricePx);
  const total = nameLine() + (t.show_price ? p.height : 0);
  const centerX = box.left + box.width / 2;
  let y = box.top + Math.max(0, (box.height - total) / 2);
  if (t.show_name) {
    ctx.font = `bold ${namePx}px ${FONT}`;
    ctx.textBaseline = "top";
    const [line] = wrapText(ctx, product.name, box.width, 1);
    if (line) ctx.fillText(line, centerX, y);
    y += nameLine();
  }
  if (t.show_price) {
    ctx.font = `bold ${pricePx}px ${FONT}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(price, centerX, y + p.ascent, box.width);
  }
}

/** The barcode gets at most this much of the half's width; a thicker bar is used only when it still fits. */
const BARCODE_SHARE = 0.6;

/**
 * One half of the "katlanir_barkod_fiyat" layout, "yatay": the barcode on the left, the text on the right.
 * The bars use the narrowest module that keeps them in BARCODE_SHARE of the half (at least 1 dot).
 * A quiet zone separates the bars from the text, so the scanner reads them.
 */
function drawBarcodeBesideText(ctx: CanvasRenderingContext2D, product: LabelProduct, t: LabelTypeInput, box: Box, warnings: string[]) {
  const format = detectBarcodeFormat(product.barcode);
  const modules = drawBars(product.barcode, format, 1, 10).width;
  const module = Math.min(MAX_MODULE, Math.max(1, Math.floor((box.width * BARCODE_SHARE) / modules)));
  const barsW = modules * module;
  const quiet = Math.max(QUIET_ZONE[format][1] * module, Math.round(DOTS_PER_MM));
  const textW = box.width - barsW - quiet;
  if (textW <= 0) {
    warnings.push(`Barkod ve fiyat yarım etikete sığmıyor: barkod için ${((modules + quiet) / DOTS_PER_MM).toFixed(1)} mm gerekiyor, ${(box.width / DOTS_PER_MM).toFixed(1)} mm var.`);
  }
  drawBarcodeBox(ctx, product.barcode, t, { ...box, width: barsW }, warnings);
  if (textW > 0) drawText(ctx, product, t, { ...box, left: box.left + barsW + quiet, width: textW }, warnings);
}

/** Space between the barcode and the text when one is over the other, in dots. */
const STACK_GAP = 4;

/**
 * One half of the "katlanir_barkod_fiyat" layout, "dikey_…": the barcode and the text one over the other,
 * both the full width of the half. The bars are barcode_height_mm high; the text gets the rest of the height.
 */
function drawBarcodeOverText(ctx: CanvasRenderingContext2D, product: LabelProduct, t: LabelTypeInput, box: Box, warnings: string[]) {
  const barsH = Math.round(t.barcode_height_mm * DOTS_PER_MM);
  const barcodeH = barsH + DIGITS_GAP + barcodeDigits(ctx, product.barcode, t, box.width).height;
  const textH = box.height - barcodeH - STACK_GAP;
  const barcodeOnTop = t.direction === "dikey_barkod_ustte";
  const barcodeTop = barcodeOnTop ? box.top : box.top + box.height - barcodeH;
  drawBarcodeBox(ctx, product.barcode, t, { ...box, top: barcodeTop, height: barcodeH }, warnings, barsH);
  if (textH <= 0) {
    warnings.push("Fiyat için yer kalmadı. Barkod yüksekliğini azaltın veya etiketi büyütün.");
    return;
  }
  drawText(ctx, product, t, { ...box, top: barcodeOnTop ? box.top + barcodeH + STACK_GAP : box.top, height: textH }, warnings);
}

/** Shortest bars that a scanner can still read, in mm. */
const MIN_HALF_BARS_MM = 3;

/** Space between the bars and the digits under them, in dots. */
const DIGITS_GAP = 3;

/** The font of the digits under the bars: the label type's size, smaller when the code is wider than `width`. */
function barcodeDigits(ctx: CanvasRenderingContext2D, code: string, t: LabelTypeInput, width: number) {
  let px = t.digits_font_pt * DOTS_PER_PT;
  ctx.font = `${px}px ${FONT}`;
  const textWidth = ctx.measureText(code).width;
  if (textWidth > width) px *= width / textWidth;
  ctx.font = `${px}px ${FONT}`;
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(code);
  return { px, height: Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent), ascent: m.actualBoundingBoxAscent };
}

/**
 * A barcode of a folded label: the bars and, under them, the digits in one line, centred in the box.
 * The bars are `barsHeight` high, or use all the height that the digits leave.
 * The white space at the two sides is the quiet zone.
 */
function drawBarcodeBox(ctx: CanvasRenderingContext2D, code: string, t: LabelTypeInput, box: Box, warnings: string[], barsHeight?: number) {
  const format = detectBarcodeFormat(code);
  const modules = drawBars(code, format, 1, 10).width;
  const fit = Math.floor(box.width / modules);
  const module = Math.min(MAX_MODULE, Math.max(1, fit));
  if (fit < 1) {
    warnings.push(`Barkod yarım etikete sığmıyor: ${(modules / DOTS_PER_MM).toFixed(1)} mm genişlik gerekiyor, ${(box.width / DOTS_PER_MM).toFixed(1)} mm var.`);
  } else if (fit < MIN_MODULE) {
    warnings.push("Barkod çizgileri çok ince (0,125 mm). Deneme etiketi yazdırıp okuyucu ile okutun.");
  }

  const digits = barcodeDigits(ctx, code, t, box.width);
  const barsH = Math.max(1, barsHeight ?? box.height - digits.height - DIGITS_GAP);
  if (barsHeight === undefined && barsH < MIN_HALF_BARS_MM * DOTS_PER_MM) {
    warnings.push("Barkod çizgileri çok kısa. Barkod rakamlarının yazı boyunu küçültün.");
  }
  const bars = drawBars(code, format, module, barsH);
  ctx.drawImage(bars, Math.round(box.left + (box.width - bars.width) / 2), Math.round(box.top));
  ctx.fillText(code, box.left + box.width / 2, box.top + barsH + DIGITS_GAP + digits.ascent, box.width);
}

/** Only the bars, with no quiet zone and no digits. "flat": the EAN guard bars are not longer than the others. */
function drawBars(code: string, format: BarcodeFormat, module: number, heightDots: number) {
  const canvas = document.createElement("canvas");
  try {
    JsBarcode(canvas, code, { format, width: module, height: heightDots, margin: 0, displayValue: false, flat: true, background: "#ffffff" });
  } catch (e) {
    throw new Error(`Barkod çizilemedi (${code}): ${(e as Error).message ?? e}`);
  }
  return canvas;
}

export function renderLabel(product: LabelProduct, t: LabelTypeInput, printer: LabelPrinterSettings): RenderedLabel {
  const warnings: string[] = [];
  const paperWidth = Math.round(t.paper_width_mm * DOTS_PER_MM);
  const area: Area = {
    left: Math.round(t.print_x_mm * DOTS_PER_MM),
    width: Math.round(t.width_mm * DOTS_PER_MM),
    height: Math.round(t.height_mm * DOTS_PER_MM),
    margin: Math.round(t.margin_mm * DOTS_PER_MM),
  };

  const canvas = document.createElement("canvas");
  canvas.width = paperWidth;
  canvas.height = area.height;
  const ctx = canvas.getContext("2d")!;
  /** White page, printer offsets and text settings; called by the layout once it has measured its parts. */
  const prepare = () => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, paperWidth, area.height);
    ctx.translate(Math.round(printer.print_offset_x_mm * DOTS_PER_MM), Math.round(printer.print_offset_y_mm * DOTS_PER_MM));
    ctx.fillStyle = "#000";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
  };
  if (isFolded(t.layout)) drawFolded(ctx, product, t, area, warnings, prepare);
  else drawStandard(ctx, product, t, area, warnings, prepare);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // Make it pure black and white, exactly as the thermal printer will print it.
  const image = ctx.getImageData(0, 0, paperWidth, area.height);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const v = 0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]! < THRESHOLD ? 0 : 255;
    px[i] = px[i + 1] = px[i + 2] = v;
    px[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  // Two halves with the same content give the same warning twice.
  return { canvas, warnings: [...new Set(warnings)], type: t };
}

/** The label as print data for /api/print. */
export function toPrintLabel(label: RenderedLabel, copies: number): PrintLabelInput {
  const { canvas } = label;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  const bits = packMonochrome(pixels, canvas.width, canvas.height, THRESHOLD);
  let binary = "";
  for (let i = 0; i < bits.length; i += 0x8000) binary += String.fromCharCode(...bits.subarray(i, i + 0x8000));
  return { bitmap: btoa(binary), width: canvas.width, height: canvas.height, copies };
}

/** Shows the label at its real size on screen (the whole roll width). */
export function labelElement(label: RenderedLabel): HTMLElement {
  const img = h("img", { class: "label", src: label.canvas.toDataURL("image/png"), alt: "Etiket" });
  img.style.width = `${label.type.paper_width_mm}mm`;
  img.style.height = `${label.type.height_mm}mm`;
  return img;
}

/** Sets the printed page size to one label (browser printing only). */
export function setPageSize(t: LabelTypeInput | null) {
  document.getElementById("label-page-size")?.remove();
  if (!t) return;
  const style = h("style", { id: "label-page-size" });
  style.textContent = `@page { size: ${t.paper_width_mm}mm ${t.height_mm}mm; margin: 0; }`;
  document.head.append(style);
}
