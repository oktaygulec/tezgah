import { describe, expect, test } from "bun:test";
import { buildPpla, pplaHeat, pplaRows, pplaSpeed } from "../src/shared/ppla";
import { packMonochrome } from "../src/shared/tspl";

/** A packed TSPL label from rows of "#" (black) and "." (white), as the page sends it. */
function label(rows: string[], copies = 1) {
  const width = rows[0]!.length;
  const rgba = new Uint8ClampedArray(width * rows.length * 4);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const v = ch === "#" ? 0 : 255;
      rgba.set([v, v, v, 255], (y * width + x) * 4);
    }),
  );
  return { bitmap: packMonochrome(rgba, width, rows.length), width, height: rows.length, copies };
}

const hex = (rows: Uint8Array[]) => rows.map((r) => [...r].map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(""));

// 10 dots wide (2 bytes per row), 3 rows; not symmetric, so a wrong turn or flip shows.
const SAMPLE = ["#.........", "..........", "###......."];
const settings = { density: 8, speed: 4, rotate180: false, centerOnHeadDots: 0 };

describe("PPLA rows", () => {
  test("bottom row first, 1 bit = black, MSB = left dot", () => {
    expect(hex(pplaRows(label(SAMPLE), false, 0))).toEqual(["E000", "0000", "8000"]);
  });

  test("180° turn", () => {
    // turned image: ".......###" / ".........." / ".........#", sent bottom row first
    expect(hex(pplaRows(label(SAMPLE), true, 0))).toEqual(["0040", "0000", "01C0"]);
  });

  test("moved right by blank dots", () => {
    // "###......." moved 3 dots: dots 3-5 black = 00011100
    expect(hex(pplaRows(label(SAMPLE), false, 3))).toEqual(["1C00", "0000", "1000"]);
    // 10 + 7 dots need 3 bytes
    expect(hex(pplaRows(label(SAMPLE), false, 7))).toEqual(["01C000", "000000", "010000"]);
  });

  test("rejects a row wider than one HEX record (255 bytes)", () => {
    expect(() => pplaRows(label([".".repeat(2041)]), false, 0)).toThrow("çok geniş");
    expect(pplaRows(label([".".repeat(2040)]), false, 0)[0]).toHaveLength(255);
  });
});

describe("buildPpla", () => {
  test("exact bytes for one label: download, format, print, delete", () => {
    const out = buildPpla(settings, [label(SAMPLE, 3)]);
    expect(new TextDecoder("latin1").decode(out)).toBe(
      "\x02IAFTEZGAH1\r" +
        "8002E000\r8002" + "0000\r8002" + "8000\r" +
        "FFFF\r" +
        "\x02L\rD11\rH11\rPG\r1Y1100000000000TEZGAH1\rQ0003\rE\r" +
        "\x02xAGTEZGAH1\r",
    );
  });

  test("two labels use two graphic names; settings change heat, speed, turn and position", () => {
    const text = new TextDecoder().decode(
      buildPpla({ density: 15, speed: 2, rotate180: true, centerOnHeadDots: 16 }, [label(SAMPLE), label(["#"])]),
    );
    // Head 16 dots, label 10 dots: moved (16 - 10) / 2 = 3 dots. Label 2 is 1 dot wide: moved 7 dots.
    expect(text).toBe(
      "\x02IAFTEZGAH1\r8002" + "0008\r8002" + "0000\r8002" + "0038\rFFFF\r" +
        "\x02L\rD11\rH20\rPC\r1Y1100000000000TEZGAH1\rQ0001\rE\r\x02xAGTEZGAH1\r" +
        "\x02IAFTEZGAH2\r800101\rFFFF\r" +
        "\x02L\rD11\rH20\rPC\r1Y1100000000000TEZGAH2\rQ0001\rE\r\x02xAGTEZGAH2\r",
    );
  });

  test("only 7-bit ASCII: no image byte can be taken as a control code", () => {
    const noisy = label(["#.#.##..#...###.", ".##.#..##..#.#.#", "################"]);
    const out = buildPpla(settings, [noisy]);
    const allowed = new Set([0x02, 0x0d]);
    expect([...out].every((b) => allowed.has(b) || (b >= 0x20 && b < 0x7f))).toBe(true);
  });

  test("rejects a bitmap of the wrong size", () => {
    expect(() => buildPpla(settings, [{ bitmap: new Uint8Array(3), width: 16, height: 1, copies: 1 }])).toThrow("hatalı");
  });
});

describe("PPLA values", () => {
  test("darkness 0-15 → heat 00-20", () => {
    expect([0, 1, 8, 15].map(pplaHeat)).toEqual([0, 1, 11, 20]);
  });

  test("speed in ips → letter (A = 1.0, C = 2.0 … K = 6.0)", () => {
    expect([1, 2, 3, 4, 5, 6].map(pplaSpeed).join("")).toBe("ACEGIK");
  });
});
