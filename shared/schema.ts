// Column layout of every Sheet tab, plus how to coerce cell text back into typed values.
// Cells are stored as plain text in the Sheet so Google never auto-converts them.
import type { WriteOp } from './api';
import type { Db, TableName } from './model';

/** s = string, n = number, n? = number or null, b = boolean */
export type ColType = 's' | 'n' | 'n?' | 'b';

export const SCHEMA: { [T in TableName]: Record<keyof Db[T][number] & string, ColType> } = {
  Settings: { key: 's', value: 's' },
  Units: { id: 's', name: 's', sort_order: 'n', notes: 's', media_url: 's' },
  Tenants: {
    id: 's',
    name: 's',
    whatsapp: 's',
    documents_folder_id: 's',
    created_at: 's',
    archived: 'b',
  },
  Tenancies: {
    id: 's',
    tenant_id: 's',
    unit_id: 's',
    move_in_date: 's',
    move_out_date: 's',
    rent: 'n',
    unit_rate: 'n?',
    security_deposit: 'n',
    opening_balance: 'n',
    first_billing_month: 's',
    opening_reading_id: 's',
    status: 's',
  },
  Readings: {
    id: 's',
    unit_id: 's',
    value: 'n',
    taken_at: 's',
    kind: 's',
    photo_file_id: 's',
    ai_value: 'n?',
    edited_by_landlord: 'b',
    billing_month: 's',
  },
  Bills: {
    id: 's',
    tenancy_id: 's',
    billing_month: 's',
    kind: 's',
    prev_reading_id: 's',
    curr_reading_id: 's',
    units: 'n',
    unit_rate: 'n',
    electricity: 'n',
    rent: 'n',
    extras_total: 'n',
    charges_total: 'n',
    previous_dues: 'n',
    total_payable: 'n',
    status: 's',
    revision: 'n',
    sent_at: 's',
  },
  Skips: { id: 's', unit_id: 's', tenancy_id: 's', billing_month: 's', kind: 's', rent: 'n' },
  BillLines: { id: 's', bill_id: 's', label: 's', amount: 'n' },
  Payments: { id: 's', tenancy_id: 's', amount: 'n', date: 's', method: 's', note: 's' },
  Settlements: {
    id: 's',
    tenancy_id: 's',
    final_bill_id: 's',
    deposit: 'n',
    balance_at_exit: 'n',
    deductions_total: 'n',
    refund: 'n',
    sent_at: 's',
  },
  Deductions: { id: 's', settlement_id: 's', label: 's', amount: 'n' },
  Templates: { id: 's', body: 's' },
  ChangeLog: {
    id: 's',
    at: 's',
    entity: 's',
    entity_id: 's',
    field: 's',
    old: 's',
    new: 's',
    reason: 's',
  },
};

export const TABLES = Object.keys(SCHEMA) as TableName[];

/** Primary key column for each table. Settings is keyed by `key`. */
export function keyColumn(table: TableName): string {
  return table === 'Settings' ? 'key' : 'id';
}

export function columns(table: TableName): string[] {
  return Object.keys(SCHEMA[table]);
}

export function toCell(value: unknown, type: ColType): string {
  if (value === null || value === undefined) return '';
  if (type === 'b') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

/** Numbers typed by hand may carry "₹", commas or spaces ("₹8,000"). Anything else unreadable becomes NaN. */
export function fromCell(cell: unknown, type: ColType): unknown {
  const text = cell === null || cell === undefined ? '' : String(cell).trim();
  const number = () => Number(text.replace(/[₹,\s]/g, '') || NaN);
  switch (type) {
    case 's':
      return text;
    case 'n':
      return text === '' ? 0 : number();
    case 'n?':
      return text === '' ? null : number();
    case 'b':
      return text.toUpperCase() === 'TRUE';
  }
}

/** A copy of `db` with one write applied. */
export function applyWrite(db: Db, op: WriteOp): Db {
  const key = keyColumn(op.table);
  let list = [...(db[op.table] as unknown as Record<string, unknown>[])];
  if (op.kind === 'upsert') {
    for (const row of op.rows) {
      const i = list.findIndex((r) => r[key] === row[key]);
      if (i >= 0) list[i] = row;
      else list.push(row);
    }
  } else {
    list = list.filter((r) => !op.ids.includes(r[key] as string));
  }
  return { ...db, [op.table]: list };
}

/** Validate a row before writing it. Returns an error message or null. */
export function validateRow(table: TableName, row: Record<string, unknown>): string | null {
  const schema = SCHEMA[table] as Record<string, ColType>;
  const key = keyColumn(table);
  if (typeof row[key] !== 'string' || row[key] === '') return `${table}: missing ${key}`;
  for (const [col, type] of Object.entries(schema)) {
    const v = row[col];
    if (v === undefined) return `${table}: missing column ${col}`;
    if (type === 'n' && (typeof v !== 'number' || !Number.isFinite(v))) return `${table}.${col} must be a number`;
    if (type === 'n?' && v !== null && (typeof v !== 'number' || !Number.isFinite(v)))
      return `${table}.${col} must be a number or empty`;
    if (type === 'b' && typeof v !== 'boolean') return `${table}.${col} must be true/false`;
    if (type === 's' && typeof v !== 'string') return `${table}.${col} must be text`;
  }
  for (const col of Object.keys(row)) {
    if (!(col in schema)) return `${table}: unknown column ${col}`;
  }
  return null;
}
