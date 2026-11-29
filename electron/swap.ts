// Update swap for the portable Tezgah.exe on Windows.
//
// The electron-builder portable launcher keeps its own Tezgah.exe open while the program runs, so
// nothing inside the program can rename or replace that file (EBUSY). The helper therefore only
// downloads the new version to "Tezgah.exe.new". When the window program exits, it starts this
// small batch script, detached. The script waits until Tezgah.exe is free, swaps the files and
// starts the new Tezgah.exe.
//
// The paths go in as arguments (Unicode), never into the script text: the script stays ASCII, so
// the console code page cannot break a path with Turkish letters.

/** Seconds the script waits for the old Tezgah.exe to close before it gives up. */
export const SWAP_WAIT_SECONDS = 120;

const LINES = [
  "@echo off",
  "rem Tezgah update: replaces Tezgah.exe after the old program has closed, then starts it.",
  "rem %1 = full path of Tezgah.exe, %2 = port of the old server (can be empty).",
  "setlocal",
  'set "EXE=%~1"',
  'set "PORT=%~2"',
  "set /a TRIES=0",
  ":wait_old",
  'move /y "%EXE%" "%EXE%.old" >nul 2>&1 && goto move_new',
  "set /a TRIES+=1",
  // Gave up: Tezgah.exe is still the old version. Start it so the shop is not left without a program.
  `if %TRIES% geq ${SWAP_WAIT_SECONDS} goto run`,
  "ping -n 2 127.0.0.1 >nul",
  "goto wait_old",
  ":move_new",
  "set /a TRIES=0",
  ":try_new",
  'move /y "%EXE%.new" "%EXE%" >nul 2>&1 && goto run',
  "set /a TRIES+=1",
  // An antivirus program can hold the new file for a moment.
  "if %TRIES% lss 20 (ping -n 2 127.0.0.1 >nul & goto try_new)",
  // The new file could not be moved in: put the old version back.
  'move /y "%EXE%.old" "%EXE%" >nul 2>&1',
  ":run",
  'if "%PORT%"=="" (start "" "%EXE%") else (start "" "%EXE%" --updated %PORT%)',
  // Deletes this script file.
  '(goto) 2>nul & del "%~f0"',
];

/** The batch script, with Windows line ends. */
export const SWAP_SCRIPT = LINES.join("\r\n") + "\r\n";

/**
 * Arguments for cmd.exe (use with windowsVerbatimArguments). "/s" makes cmd remove only the outer
 * quotes, so paths with spaces stay whole.
 */
export function swapCommandArgs(script: string, exe: string, port: string): string[] {
  for (const value of [script, exe, port]) {
    if (/["\r\n]/.test(value)) throw new Error(`Geçersiz karakter: ${value}`);
  }
  if (port && !/^\d+$/.test(port)) throw new Error(`Geçersiz port: ${port}`);
  return ["/d", "/s", "/c", `""${script}" "${exe}" ${port}"`];
}
