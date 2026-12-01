import { describe, expect, test } from "bun:test";
import { SCAN_MAX_GAP_MS, SCAN_MIN_CHARS, createScanBurstDetector } from "../src/shared/scanBurst";

/** Types `text` into a box that holds `start`, one key each `gap` ms from `t0`. Returns the time of the last key. */
function type(d: ReturnType<typeof createScanBurstDetector>, start: string, text: string, t0: number, gap: number): number {
  let value = start;
  let t = t0;
  for (const [i, c] of [...text].entries()) {
    t = t0 + i * gap;
    d.char(t, value);
    value += c;
  }
  return t;
}

describe("scan burst detection", () => {
  test("thresholds", () => {
    expect(SCAN_MAX_GAP_MS).toBe(35);
    expect(SCAN_MIN_CHARS).toBe(4);
  });

  test("a fast burst that ends with a fast Enter is a scan; the text before the burst comes back", () => {
    const d = createScanBurstDetector();
    const last = type(d, "", "8690000000005", 1000, 8);
    expect(d.enter(last + 8)).toBe("");
  });

  test("a short code (4 characters) is a scan", () => {
    const d = createScanBurstDetector();
    const last = type(d, "10", "1234", 1000, 5);
    expect(d.enter(last + 5)).toBe("10");
  });

  test("3 fast characters are not a scan", () => {
    const d = createScanBurstDetector();
    const last = type(d, "", "123", 1000, 5);
    expect(d.enter(last + 5)).toBeNull();
  });

  test("human typing is not a scan", () => {
    const d = createScanBurstDetector();
    const last = type(d, "", "12345", 1000, 120);
    expect(d.enter(last + 200)).toBeNull();
  });

  test("a gap of exactly the limit breaks the burst", () => {
    const d = createScanBurstDetector();
    const last = type(d, "", "1234", 1000, SCAN_MAX_GAP_MS);
    expect(d.enter(last + 1)).toBeNull();
  });

  test("a slow Enter after a fast burst is not a scan (for example a held key, then Enter)", () => {
    const d = createScanBurstDetector();
    const last = type(d, "", "00000", 1000, 30);
    expect(d.enter(last + 300)).toBeNull();
  });

  test("a scan after human typing restores the typed text", () => {
    const d = createScanBurstDetector();
    type(d, "", "5", 1000, 0);
    const last = type(d, "5", "123456", 2000, 6);
    expect(d.enter(last + 6)).toBe("5");
  });

  test("another key ends the burst", () => {
    const d = createScanBurstDetector();
    type(d, "", "12", 1000, 5);
    d.reset();
    const last = type(d, "1", "34", 1015, 5);
    expect(d.enter(last + 5)).toBeNull();
  });

  test("the detector starts again after each Enter", () => {
    const d = createScanBurstDetector();
    let last = type(d, "", "123456", 1000, 5);
    expect(d.enter(last + 5)).toBe("");
    expect(d.enter(last + 10)).toBeNull(); // a second Enter right away has no burst
    last = type(d, "", "25", 5000, 150);
    expect(d.enter(last + 150)).toBeNull();
  });

  test("a clock that goes back is not a scan", () => {
    const d = createScanBurstDetector();
    const last = type(d, "", "1234", 1000, 5);
    expect(d.enter(last - 1)).toBeNull();
  });
});
