// Read and write Sheet tabs as typed rows. All cells are plain text (format '@').
import type { WriteOp } from '../../shared/api';
import type { Db, TableName } from '../../shared/model';
import { SCHEMA, TABLES, columns, fromCell, keyColumn, toCell, validateRow, type ColType } from '../../shared/schema';
import { ApiError, requireProp } from './errors';

const TEXT = '@';

export function spreadsheet(): GoogleAppsScript.Spreadsheet.Spreadsheet {
  return SpreadsheetApp.openById(requireProp('SHEET_ID'));
}

function sheetFor(table: TableName): GoogleAppsScript.Spreadsheet.Sheet {
  const sh = spreadsheet().getSheetByName(table);
  if (!sh) throw new ApiError('SERVER', `Tab "${table}" is missing. Run setup() again.`);
  return sh;
}

function schemaOf(table: TableName): Record<string, ColType> {
  return SCHEMA[table] as Record<string, ColType>;
}

const isBlank = (row: unknown[]) => row.every((c) => String(c ?? '').trim() === '');

export function readTable<T extends TableName>(table: T): Db[T] {
  const values = sheetFor(table).getDataRange().getValues();
  if (values.length < 2) return [] as unknown as Db[T];
  const header = values[0].map(String);
  const schema = schemaOf(table);
  const rows: Record<string, unknown>[] = [];
  values.forEach((r, i) => {
    if (i === 0 || isBlank(r)) return;
    const obj: Record<string, unknown> = {};
    for (const [col, type] of Object.entries(schema)) {
      const idx = header.indexOf(col);
      const value = fromCell(idx >= 0 ? r[idx] : '', type);
      // Never guess an amount: a bad cell read as 0 would send out a bill without rent.
      const empty = type === 'n' && idx >= 0 && String(r[idx] ?? '').trim() === '';
      if (empty || Number.isNaN(value))
        throw new ApiError('SERVER', `Fix the Sheet: tab "${table}", row ${i + 1}, column "${col}" ${empty ? 'is empty' : `has "${r[idx]}"`}. It must be a number.`);
      obj[col] = value;
    }
    rows.push(obj);
  });
  return rows as unknown as Db[T];
}

export function readAll(): Db {
  const db = {} as Record<TableName, unknown>;
  for (const t of TABLES) db[t] = readTable(t);
  return db as Db;
}

/** Make sure the header row holds every schema column (appending any missing ones). */
function ensureHeader(sh: GoogleAppsScript.Spreadsheet.Sheet, table: TableName): string[] {
  const lastCol = sh.getLastColumn();
  const header = lastCol > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  const missing = columns(table).filter((c) => !header.includes(c));
  if (missing.length) {
    sh.getRange(1, header.length + 1, 1, missing.length).setNumberFormat(TEXT).setValues([missing]);
    header.push(...missing);
  }
  return header;
}

function withLock<T>(fn: () => T): T {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new ApiError('SERVER', 'Busy, please try again.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** Check every row first, then save all the writes under one lock. */
export function commit(ops: WriteOp[]): { count: number } {
  for (const op of ops) {
    if (op.kind !== 'upsert') continue;
    for (const row of op.rows) {
      const err = validateRow(op.table, row);
      if (err) throw new ApiError('BAD_REQUEST', err);
    }
  }
  return withLock(() => ({
    count: ops.reduce((n, op) => n + (op.kind === 'upsert' ? upsertRows(op.table, op.rows) : removeRows(op.table, op.ids)), 0),
  }));
}

export const upsert = (table: TableName, rows: Record<string, unknown>[]) => commit([{ kind: 'upsert', table, rows }]);
export const remove = (table: TableName, ids: string[]) => commit([{ kind: 'remove', table, ids }]);

function upsertRows(table: TableName, rows: Record<string, unknown>[]): number {
  const key = keyColumn(table);
  const schema = schemaOf(table);
  // Same key twice in one request: last one wins.
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of rows) byKey.set(String(row[key]), row);

  const sh = sheetFor(table);
  const header = ensureHeader(sh, table);
  const data = sh.getDataRange().getValues();
  const keyIdx = header.indexOf(key);
  const rowNumByKey = new Map<string, number>();
  for (let i = 1; i < data.length; i++) {
    const k = String(data[i][keyIdx] ?? '').trim();
    if (k) rowNumByKey.set(k, i + 1);
  }

  const toLine = (row: Record<string, unknown>, existing?: unknown[]) =>
    header.map((h, i) => (h in schema ? toCell(row[h], schema[h]) : String(existing?.[i] ?? '')));

  const appends: string[][] = [];
  for (const [k, row] of byKey) {
    const rowNum = rowNumByKey.get(k);
    if (rowNum) {
      sh.getRange(rowNum, 1, 1, header.length).setNumberFormat(TEXT).setValues([toLine(row, data[rowNum - 1])]);
    } else {
      appends.push(toLine(row));
    }
  }
  if (appends.length) {
    const start = Math.max(sh.getLastRow(), 1) + 1;
    sh.getRange(start, 1, appends.length, header.length).setNumberFormat(TEXT).setValues(appends);
  }
  return byKey.size;
}

function removeRows(table: TableName, ids: string[]): number {
  const wanted = new Set(ids.map(String));
  const sh = sheetFor(table);
  const data = sh.getDataRange().getValues();
  const keyIdx = data[0]?.map(String).indexOf(keyColumn(table)) ?? -1;
  if (keyIdx < 0) return 0;
  const rowNums: number[] = [];
  for (let i = 1; i < data.length; i++) if (wanted.has(String(data[i][keyIdx]).trim())) rowNums.push(i + 1);
  rowNums.sort((a, b) => b - a).forEach((n) => sh.deleteRow(n));
  return rowNums.length;
}

/** Create every tab with its header, plain-text formatting and frozen header row. */
export function ensureTabs(ss: GoogleAppsScript.Spreadsheet.Spreadsheet): void {
  for (const table of TABLES) {
    const sh = ss.getSheetByName(table) ?? ss.insertSheet(table);
    sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat(TEXT);
    ensureHeader(sh, table);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold');
  }
  const stray = ss.getSheetByName('Sheet1');
  if (stray && ss.getSheets().length > 1) ss.deleteSheet(stray);
}
