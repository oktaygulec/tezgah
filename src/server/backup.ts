import type { Database } from "bun:sqlite";
import { Database as SqliteDatabase } from "bun:sqlite";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { backupStamp } from "../shared/time";
import type { RestoreResult } from "../shared/types";
import { HttpError, openDatabase } from "./db";

export const KEEP_BACKUPS = 30;
const BACKUP_NAME = /^tezgah-\d{8}-\d{6}\.db$/;
/** Largest backup file that can be restored from the page. Photos are small JPEGs, so this is plenty. */
export const MAX_RESTORE_BYTES = 1024 * 1024 * 1024;
/** The first 16 bytes of every SQLite database file. */
const SQLITE_HEADER = "SQLite format 3\0";
/** Tables that every Tezgah database has had since 1.0. */
const REQUIRED_TABLES = ["products", "orders", "order_lines"];
const NOT_A_BACKUP = "Bu dosya bir Tezgah yedeği değil. Adı tezgah-....db olan bir yedek dosyası seçin.";

/** Writes a consistent copy of the open database to backups/ and keeps the newest 30. */
export function backupDatabase(db: Database, dataDir: string): string {
  const dir = path.join(dataDir, "backups");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `tezgah-${backupStamp()}.db`);
  if (!existsSync(file)) {
    // VACUUM INTO makes a clean, complete copy even while the database is open.
    db.query("VACUUM INTO ?").run(file);
  }
  pruneBackups(dir);
  return file;
}

export function pruneBackups(dir: string, keep = KEEP_BACKUPS): string[] {
  const old = readdirSync(dir)
    .filter((name) => BACKUP_NAME.test(name))
    .sort() // names hold the timestamp, so name order is time order
    .reverse()
    .slice(keep);
  for (const name of old) rmSync(path.join(dir, name));
  return old;
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

function tableNames(db: Database, schema = "main"): string[] {
  const rows = db.query(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`).all();
  return (rows as { name: string }[]).map((r) => r.name);
}

function columnNames(db: Database, table: string, schema = "main"): string[] {
  return (db.query(`PRAGMA ${schema}.table_info(${quote(table)})`).all() as { name: string }[]).map((c) => c.name);
}

/** Checks that the file is a readable, undamaged Tezgah database. */
function checkBackupFile(file: string) {
  let backup: SqliteDatabase | undefined;
  try {
    backup = new SqliteDatabase(file, { readonly: true });
    const check = backup.query("PRAGMA quick_check").all() as Record<string, string>[];
    if (check.length !== 1 || Object.values(check[0]!)[0] !== "ok") throw new HttpError(400, "Yedek dosyası bozuk. Başka bir yedek seçin.");
    const tables = tableNames(backup);
    if (!REQUIRED_TABLES.every((t) => tables.includes(t))) throw new HttpError(400, NOT_A_BACKUP);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, `Yedek dosyası açılamadı: ${(e as Error)?.message ?? e}`);
  } finally {
    backup?.close();
  }
}

/** Refuses a backup made by a newer Tezgah: its extra tables or columns would be lost. */
function assertNotNewer(db: Database) {
  const known = new Set(tableNames(db));
  for (const table of tableNames(db, "src")) {
    const columns = known.has(table) ? new Set(columnNames(db, table)) : null;
    if (!columns || columnNames(db, table, "src").some((c) => !columns.has(c))) {
      throw new HttpError(400, "Bu yedek daha yeni bir Tezgah sürümüyle alınmış. Önce Tezgah'ı güncelleyin, sonra yedeği tekrar yükleyin.");
    }
  }
}

/** Replaces every row of the open database with the rows of the attached "src" database. */
function copyAllRows(db: Database) {
  db.transaction(() => {
    for (const table of tableNames(db)) {
      db.run(`DELETE FROM main.${quote(table)}`);
      const columns = columnNames(db, table, "src").map(quote).join(", ");
      db.run(`INSERT INTO main.${quote(table)} (${columns}) SELECT ${columns} FROM src.${quote(table)}`);
    }
    // The AUTOINCREMENT counters (label_types) come from the backup too.
    db.run("DELETE FROM main.sqlite_sequence");
    db.run("INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM src.sqlite_sequence");
  })();
}

/**
 * Replaces all data of the open database with a backup file (.db, from any Tezgah version up to this one).
 * Before the change it writes a backup of the current data, so the restore can be undone.
 * The open connection stays: no restart is needed.
 */
export function restoreDatabase(db: Database, dataDir: string, bytes: Uint8Array): RestoreResult {
  if (bytes.length === 0) throw new HttpError(400, "Seçilen dosya boş.");
  if (bytes.length > MAX_RESTORE_BYTES) throw new HttpError(413, "Yedek dosyası çok büyük (en fazla 1 GB).");
  if (Buffer.from(bytes.subarray(0, SQLITE_HEADER.length)).toString("latin1") !== SQLITE_HEADER) throw new HttpError(400, NOT_A_BACKUP);

  mkdirSync(dataDir, { recursive: true });
  const temp = path.join(dataDir, `geri-yukleme-${backupStamp()}-${process.pid}.db`);
  writeFileSync(temp, bytes);
  try {
    checkBackupFile(temp);
    // A backup from an older version gets the new tables and columns, as at a normal start.
    openDatabase(temp).close();

    db.query("ATTACH DATABASE ? AS src").run(temp);
    try {
      assertNotNewer(db);
      const backup = backupDatabase(db, dataDir);
      // Foreign keys cannot be changed inside a transaction. The rows come from one consistent database.
      db.run("PRAGMA foreign_keys = OFF");
      try {
        copyAllRows(db);
      } finally {
        db.run("PRAGMA foreign_keys = ON");
      }
      const count = (table: string) => (db.query(`SELECT COUNT(*) AS n FROM main.${table}`).get() as { n: number }).n;
      return { backup: path.basename(backup), products: count("products"), orders: count("orders") };
    } finally {
      db.run("DETACH DATABASE src");
    }
  } finally {
    for (const suffix of ["", "-journal", "-wal", "-shm"]) rmSync(temp + suffix, { force: true });
  }
}
