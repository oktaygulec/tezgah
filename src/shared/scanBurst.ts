// Tells a USB barcode scanner from a person by keystroke timing.
//
// The scanner acts as a keyboard: it types all characters of the code with a few milliseconds
// between keys and ends with Enter. A person needs far more than 35 ms between keys.
// A scan is: at least SCAN_MIN_CHARS character keys, each one less than SCAN_MAX_GAP_MS after
// the one before, and then Enter less than SCAN_MAX_GAP_MS after the last character.
// Pure logic (no DOM), so the tests can drive it with plain numbers.

/** Largest gap between two keys of a scan, in milliseconds (the gap must be smaller). */
export const SCAN_MAX_GAP_MS = 35;
/** Smallest number of character keys in a scan. */
export const SCAN_MIN_CHARS = 4;

export interface ScanBurstDetector {
  /** Call on each character key, before the box changes. `valueBefore` is the box text at that time. */
  char(time: number, valueBefore: string): void;
  /** Call on any other key (Backspace, arrows, a held key that repeats). It ends the current burst. */
  reset(): void;
  /**
   * Call on Enter. Returns the box text from before the burst when the keys were a scan,
   * or null when a person typed them. The detector starts again after each Enter.
   */
  enter(time: number): string | null;
}

export function createScanBurstDetector(maxGapMs = SCAN_MAX_GAP_MS, minChars = SCAN_MIN_CHARS): ScanBurstDetector {
  let count = 0; // character keys in the current burst
  let last = 0; // time of the last character key
  let before = ""; // box text before the first key of the current burst
  const fast = (time: number) => time >= last && time - last < maxGapMs;
  return {
    char(time, valueBefore) {
      if (count === 0 || !fast(time)) {
        count = 0;
        before = valueBefore;
      }
      count++;
      last = time;
    },
    reset() {
      count = 0;
    },
    enter(time) {
      const scan = count >= minChars && fast(time);
      count = 0;
      return scan ? before : null;
    },
  };
}
