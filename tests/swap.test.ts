import { describe, expect, test } from "bun:test";
import { SWAP_SCRIPT, swapCommandArgs } from "../electron/swap";

describe("update swap script (Windows)", () => {
  test("is ASCII with Windows line ends", () => {
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(SWAP_SCRIPT)).toBe(true);
    expect(SWAP_SCRIPT.split("\r\n").length).toBeGreaterThan(10);
    expect(SWAP_SCRIPT.replace(/\r\n/g, "")).not.toContain("\n");
  });

  test("waits for the old file, swaps, restores on failure, starts the program", () => {
    expect(SWAP_SCRIPT).toContain('move /y "%EXE%" "%EXE%.old"');
    expect(SWAP_SCRIPT).toContain('move /y "%EXE%.new" "%EXE%"');
    expect(SWAP_SCRIPT).toContain('move /y "%EXE%.old" "%EXE%"');
    expect(SWAP_SCRIPT).toContain('start "" "%EXE%" --updated %PORT%');
  });

  test("command keeps paths with spaces and Turkish letters whole", () => {
    const args = swapCommandArgs("C:\\Users\\Şule Öz\\AppData\\Local\\Temp\\t.cmd", "C:\\Dükkan Programı\\Tezgah.exe", "5757");
    expect(args).toEqual([
      "/d",
      "/s",
      "/c",
      '""C:\\Users\\Şule Öz\\AppData\\Local\\Temp\\t.cmd" "C:\\Dükkan Programı\\Tezgah.exe" 5757"',
    ]);
    expect(swapCommandArgs("s.cmd", "T.exe", "")[3]).toBe('""s.cmd" "T.exe" "');
  });

  test("refuses quotes in paths and a bad port", () => {
    expect(() => swapCommandArgs('a".cmd', "T.exe", "1")).toThrow();
    expect(() => swapCommandArgs("s.cmd", "T.exe", "1 & calc")).toThrow();
  });
});
