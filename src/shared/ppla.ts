// PPLA: the command language of Argox label printers (for example the OS-214EX), compatible with Datamax DPL.
// Like the TSPL path, each label is sent as one 1-bit image, so the printout matches the on-screen preview.
//
// Sources (page numbers are the printed page numbers of the manuals):
// - [PPLA] Argox "PPLA Programmer's Manual, Mercury Series", Revision V1.00, 9/9/2016.
// - [OS]   Argox "OS-214EX / OS-214plus / OX-100EX Series User's Manual" V1.1 (SC), technical reference p.40-43:
//          203 dpi (8 dots/mm), max print width 4.2" (108 mm), PPLA graphics formats: PCX, BMP, IMG, HEX.
// - [DPL]  Datamax "Class Series Programmer's Manual" (the language PPLA copies), p.11 and p.18.
//
// One job, for each label:
//   <STX>IAF<name><CR>           download a graphic to RAM ("A"), 7-bit HEX format ("F")      [PPLA p.19-20]
//   80nn<hex bytes><CR>          one record per dot row, nn = byte count in hex                [PPLA p.124]
//   FFFF<CR>                     end of the HEX graphic                                        [PPLA p.124]
//   <STX>L<CR>                   start a label format                                          [PPLA p.26]
//   D11<CR>                      1 x 1 dot size, so the graphic is not enlarged                [PPLA p.46]
//   Hhh<CR>                      heat (darkness) 00-20                                         [PPLA p.49]
//   Ps<CR>                       speed letter, A = 1.0 ips ... K = 6.0 ips                      [PPLA p.51]
//   1Y1100000000000<name><CR>    print the graphic, rotation 1, at Y = 0, X = 0                [PPLA p.73]
//   Qnnnn<CR>                    number of copies                                              [PPLA p.52]
//   E<CR>                        end the format and print                                      [PPLA p.47]
//   <STX>xAG<name><CR>           delete the graphic from RAM, so memory does not fill up       [PPLA p.38]
//
// Why the 7-bit HEX format and not BMP or PCX: it is plain ASCII (0-9, A-F, CR), so no byte of the image
// can be read as a control code. Datamax notes that 8-bit image data can hold sequences that the printer
// takes as <SOH> immediate commands, and needs <SOH>D first [DPL p.11, p.18]; the Argox manual has no <SOH>D.
// HEX is also the format of every graphic example in the Argox manual, and the OS-214EX lists it [OS p.41, p.43].
//
// HEX graphic details, from the example on [PPLA p.73-74] and its printed output (Fig. A6-6):
// - A 1 bit is a black dot. (The example's last row FFFFFF00…00FFFFFF prints as two black squares.)
// - The first record is the BOTTOM dot row (Y = 0; the PPLA origin is the lower left corner [PPLA p.6]).
// - The most significant bit is the leftmost dot.
// The repeat record (0000FFnn) is not used: Argox says it repeats the NEXT record [PPLA p.124], Datamax says
// the PREVIOUS one [DPL p.203]. Every row is sent in full instead.
//
// Things this job leaves to the printer's own settings (not sent):
// - Gap or mark sensing (<STX>e / <STX>r / <STX>c) and the label length: the printer finds the gap itself
//   after its calibration. The OS-214EX calibrates when it is switched on with FEED held down [OS p.16].
// - Start of print (<STX>O) and tear-off stop position (<STX>f): wrong values move every label; the defaults
//   are model dependent [DPL p.21]. The app's "Sağa kaydır" / "Aşağı kaydır" move the image instead.
// - Units (<STX>m / <STX>n, m / n): the only position sent is 0,0, which is the same in inches and mm.
// Line ends are CR only, as in every example of [PPLA]; the default end-of-line code is 0x0D [PPLA p.55].
// 180° rotation is done on the image here, not with the printer's rotation codes, so the image stays at 0,0.

import { bytesPerRow, type TsplLabel } from "./tspl";

export interface PplaSettings {
  /** App darkness 0-15 (the TSPL scale); sent as heat 00-20. */
  density: number;
  /** Inches per second, 1-6. */
  speed: number;
  rotate180: boolean;
  /**
   * Print head width in dots, when the roll sits in the middle of the head: each label image is then moved right
   * by (head - image width) / 2 with blank dots. 0 = the roll is at the left end of the head (no move).
   */
  centerOnHeadDots: number;
}

const STX = "\x02";
const CR = "\r";
/** One HEX record holds at most 255 bytes (nn is two hex digits) = 2040 dots. */
const MAX_ROW_BYTES = 255;

/** Darkness 0-15 → PPLA heat 00-20. */
export const pplaHeat = (density: number) => Math.min(20, Math.max(0, Math.round((density * 20) / 15)));

/** Speed in ips (1-6) → PPLA speed letter: A = 1.0, B = 1.5, C = 2.0 … K = 6.0 ips [PPLA p.51]. */
export const pplaSpeed = (ips: number) => String.fromCharCode(65 + Math.min(18, Math.max(0, Math.round((ips - 1) * 2))));

/** Reads one dot of a packed TSPL bitmap: true = black. */
function isBlack(label: TsplLabel, x: number, y: number): boolean {
  const byte = label.bitmap[y * bytesPerRow(label.width) + (x >> 3)]!;
  return (byte & (0x80 >> (x & 7))) === 0; // TSPL: 0 bit = black
}

/**
 * Converts a packed TSPL bitmap (top row first, 0 = black) to PPLA HEX rows:
 * bottom row first, 1 = black, optionally turned 180° and moved right by `left` blank dots.
 */
export function pplaRows(label: TsplLabel, rotate180: boolean, left: number): Uint8Array[] {
  const rowBytes = Math.ceil((left + label.width) / 8);
  if (rowBytes > MAX_ROW_BYTES) throw new Error(`Etiket görüntüsü PPLA için çok geniş: ${left + label.width} nokta (en çok ${MAX_ROW_BYTES * 8}).`);
  const rows: Uint8Array[] = [];
  // Output row 0 is the bottom of the label. Without rotation that is the last image row.
  for (let r = 0; r < label.height; r++) {
    const y = rotate180 ? r : label.height - 1 - r;
    const row = new Uint8Array(rowBytes);
    for (let x = 0; x < label.width; x++) {
      const sourceX = rotate180 ? label.width - 1 - x : x;
      if (isBlack(label, sourceX, y)) {
        const dot = left + x;
        row[dot >> 3]! |= 0x80 >> (dot & 7);
      }
    }
    rows.push(row);
  }
  return rows;
}

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, "0");

/** Builds one PPLA print job for the labels (see the command list at the top of this file). */
export function buildPpla(settings: PplaSettings, labels: TsplLabel[]): Uint8Array {
  const heat = String(pplaHeat(settings.density)).padStart(2, "0");
  const speed = pplaSpeed(settings.speed);
  let text = "";
  labels.forEach((label, i) => {
    const expected = bytesPerRow(label.width) * label.height;
    if (label.bitmap.length !== expected) {
      throw new Error(`Etiket görüntüsü hatalı: ${label.bitmap.length} bayt, ${expected} olmalı.`);
    }
    if (!Number.isInteger(label.copies) || label.copies < 1 || label.copies > 9999) throw new Error("Kopya sayısı hatalı.");
    const left = settings.centerOnHeadDots > label.width ? Math.floor((settings.centerOnHeadDots - label.width) / 2) : 0;
    const name = `TEZGAH${i + 1}`; // up to 16 characters [PPLA p.19]
    text += `${STX}IAF${name}${CR}`;
    for (const row of pplaRows(label, settings.rotate180, left)) {
      text += `80${hex2(row.length)}`;
      for (const byte of row) text += hex2(byte);
      text += CR;
    }
    text += `FFFF${CR}`;
    text += `${STX}L${CR}D11${CR}H${heat}${CR}P${speed}${CR}`;
    text += `1Y1100000000000${name}${CR}`;
    text += `Q${String(label.copies).padStart(4, "0")}${CR}E${CR}`;
    text += `${STX}xAG${name}${CR}`;
  });
  return new TextEncoder().encode(text); // ASCII only
}
