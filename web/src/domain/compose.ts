// Builds Bills and message variables from the whole Db. Pure functions.
import type { Bill, BillLine, Db, Id, Month, Reading, Tenancy, Tenant, TemplateType, Unit } from '../../../shared/model';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATES } from '../../../shared/defaults';
import {
  balanceOf,
  chargesTotal,
  electricityCharge,
  resolveUnitRate,
  sortReadings,
  unitsBetween,
} from './billing';
import { formatDate, formatInr, formatMonth, payLink, renderTemplate } from './messages';

export function setting(db: Db, key: string): string {
  return db.Settings.find((s) => s.key === key)?.value ?? DEFAULT_SETTINGS[key] ?? '';
}

export function defaultRate(db: Db): number {
  const n = Number(setting(db, 'default_unit_rate'));
  return Number.isFinite(n) && n > 0 ? n : 11;
}

export function template(db: Db, type: TemplateType): string {
  return db.Templates.find((t) => t.id === type)?.body ?? DEFAULT_TEMPLATES[type];
}

export function sortedUnits(db: Db): Unit[] {
  return [...db.Units].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
}

export function activeTenancy(db: Db, unitId: Id): Tenancy | undefined {
  return db.Tenancies.find((t) => t.unit_id === unitId && t.status === 'Active');
}

export function tenantOf(db: Db, tenancy: Tenancy): Tenant | undefined {
  return db.Tenants.find((p) => p.id === tenancy.tenant_id);
}

export function unitOf(db: Db, tenancy: Tenancy): Unit | undefined {
  return db.Units.find((u) => u.id === tenancy.unit_id);
}

export function balance(db: Db, tenancy: Tenancy, excludeBillId?: Id): number {
  return balanceOf(tenancy, db.Bills, db.Payments, excludeBillId);
}

/** What the Tenant owes today. After move-out the deposit and Deductions count too. */
export function owedNow(db: Db, tenancy: Tenancy): number {
  const s = db.Settlements.find((x) => x.tenancy_id === tenancy.id);
  return balance(db, tenancy) - (s ? s.deposit - s.deductions_total : 0);
}

export function unitReadings(db: Db, unitId: Id): Reading[] {
  return sortReadings(db.Readings.filter((r) => r.unit_id === unitId));
}

/** Units used up to each monthly reading, oldest first. Null when there is nothing to compare with. */
export function usageHistory(db: Db, unitId: Id): { reading: Reading; units: number | null }[] {
  const all = unitReadings(db, unitId);
  const monthly = all.filter((r) => r.kind === 'regular');
  return monthly.map((reading, i) => {
    const from = monthly[i - 1] ?? all[0];
    const res = from === reading ? null : unitsBetween(all, from.id, reading.id);
    return { reading, units: res?.ok ? res.units : null };
  });
}

/** The reading a Bill for `month` starts from: the previous Bill's closing reading, else the opening reading. */
export function prevReadingFor(db: Db, tenancy: Tenancy, month: Month): Reading | undefined {
  const earlier = db.Bills.filter((b) => b.tenancy_id === tenancy.id && b.billing_month < month).sort((a, b) =>
    a.billing_month.localeCompare(b.billing_month),
  );
  const id = earlier.length ? earlier[earlier.length - 1].curr_reading_id : tenancy.opening_reading_id;
  return db.Readings.find((r) => r.id === id);
}

/** The Billing Run reading for a Unit in a month, if taken. One from before the current Tenant moved in isn't theirs. */
export function runReading(db: Db, unitId: Id, month: Month): Reading | undefined {
  const openingId = activeTenancy(db, unitId)?.opening_reading_id;
  const since = db.Readings.find((r) => r.id === openingId)?.taken_at ?? '';
  const list = db.Readings.filter((r) => r.unit_id === unitId && r.kind === 'regular' && r.billing_month === month && r.taken_at >= since);
  return sortReadings(list).pop();
}

export function billLines(db: Db, billId: Id): BillLine[] {
  return db.BillLines.filter((l) => l.bill_id === billId);
}

export function billFor(db: Db, tenancyId: Id, month: Month, kind: Bill['kind'] = 'Regular'): Bill | undefined {
  return db.Bills.find((b) => b.tenancy_id === tenancyId && b.billing_month === month && b.kind === kind);
}

/** What the tenant owes today apart from this Bill and any later ones. */
function duesBefore(db: Db, tenancy: Tenancy, bill: Pick<Bill, 'id' | 'billing_month' | 'kind'>): number {
  const earlier = db.Bills.filter(
    (b) => b.id !== bill.id && (b.billing_month < bill.billing_month || (b.billing_month === bill.billing_month && bill.kind === 'Final')),
  );
  return balanceOf(tenancy, earlier, db.Payments);
}

/** The Bill with dues and total as of now, so payments made since it was finalised count. */
export function withCurrentDues(db: Db, bill: Bill): Bill {
  const dues = duesBefore(db, db.Tenancies.find((t) => t.id === bill.tenancy_id)!, bill);
  return { ...bill, previous_dues: dues, total_payable: bill.charges_total + dues };
}

/** Bills not yet sent that use this Reading, recalculated with its new value. Throws if the value doesn't fit. */
export function billsAfterReading(db: Db, reading: Reading): Bill[] {
  const next = { ...db, Readings: [...db.Readings.filter((r) => r.id !== reading.id), reading] };
  return db.Bills.filter((b) => b.status !== 'Sent' && (b.curr_reading_id === reading.id || b.prev_reading_id === reading.id)).map((b) => {
    const tenancy = db.Tenancies.find((t) => t.id === b.tenancy_id)!;
    const res = composeBill(next, tenancy, { id: b.id, month: b.billing_month, kind: b.kind, currReadingId: b.curr_reading_id, existing: b });
    if (!res.ok) throw new Error(res.error);
    return res.bill;
  });
}

export type ComposeResult = { ok: true; bill: Bill } | { ok: false; error: string };

/**
 * Create or recalculate a Bill. `base` carries existing id/status/overrides when re-computing.
 * Rent and Unit Rate come from `overrides` if given, else from the existing Bill, else the Tenancy.
 */
export function composeBill(
  db: Db,
  tenancy: Tenancy,
  p: {
    month: Month;
    kind: Bill['kind'];
    currReadingId: Id;
    id: Id;
    existing?: Bill;
    rent?: number;
    unitRate?: number;
    extras?: number[];
  },
): ComposeResult {
  const prev = p.existing
    ? db.Readings.find((r) => r.id === p.existing!.prev_reading_id)
    : prevReadingFor(db, tenancy, p.month);
  if (!prev) return { ok: false, error: 'No previous meter reading for this tenancy' };
  const units = unitsBetween(db.Readings, prev.id, p.currReadingId);
  if (!units.ok) return units;

  const rate =
    p.unitRate ??
    p.existing?.unit_rate ??
    resolveUnitRate({ billOverride: null, tenancyRate: tenancy.unit_rate, defaultRate: defaultRate(db) });
  const rent = p.rent ?? p.existing?.rent ?? tenancy.rent;
  const extras = p.extras ?? (p.existing ? billLines(db, p.existing.id).map((l) => l.amount) : []);
  const electricity = electricityCharge(units.units, rate);
  const charges = chargesTotal({ rent, electricity, extras });
  const previousDues = duesBefore(db, tenancy, { id: p.id, billing_month: p.month, kind: p.kind });

  return {
    ok: true,
    bill: {
      id: p.id,
      tenancy_id: tenancy.id,
      billing_month: p.month,
      kind: p.kind,
      prev_reading_id: prev.id,
      curr_reading_id: p.currReadingId,
      units: units.units,
      unit_rate: rate,
      electricity,
      rent,
      extras_total: extras.reduce((s, x) => s + x, 0),
      charges_total: charges,
      previous_dues: previousDues,
      total_payable: charges + previousDues,
      status: p.existing?.status ?? 'Draft',
      revision: p.existing?.revision ?? 0,
      sent_at: p.existing?.sent_at ?? '',
    },
  };
}

/** Made without a new Meter Reading: the next Bill starts from the same reading, so it covers both months. */
export const isRentOnly = (bill: Bill) => bill.kind === 'Regular' && bill.prev_reading_id === bill.curr_reading_id;

// ---------- Message variables ----------

function common(db: Db, tenancy: Tenancy): Record<string, string> {
  const tenant = tenantOf(db, tenancy);
  const unit = unitOf(db, tenancy);
  const bal = owedNow(db, tenancy);
  return {
    name: tenant?.name ?? '',
    unit: unit?.name ?? '',
    rent: formatInr(tenancy.rent),
    rate: formatInr(resolveUnitRate({ billOverride: null, tenancyRate: tenancy.unit_rate, defaultRate: defaultRate(db) })),
    deposit: formatInr(tenancy.security_deposit),
    balance: formatInr(bal),
    upi_id: setting(db, 'upi_id'),
    landlord_name: setting(db, 'landlord_name'),
    pay_link: makePayLink(db, Math.max(bal, 0), `${unit?.name ?? ''}`),
  };
}

export function makePayLink(db: Db, amount: number, note: string): string {
  const base = setting(db, 'pay_page_url') || (typeof location !== 'undefined' ? new URL('pay/', location.href).href : '/pay/');
  return payLink({ base, amount, note });
}

export function billVars(db: Db, saved: Bill): Record<string, string> {
  const bill = withCurrentDues(db, saved);
  const tenancy = db.Tenancies.find((t) => t.id === bill.tenancy_id)!;
  const prev = db.Readings.find((r) => r.id === bill.prev_reading_id);
  const curr = db.Readings.find((r) => r.id === bill.curr_reading_id);
  const lines = billLines(db, bill.id);
  const base = common(db, tenancy);
  const dues = bill.previous_dues;
  return {
    ...base,
    month: formatMonth(bill.billing_month),
    prev_reading: prev ? String(prev.value) : '',
    curr_reading: curr ? String(curr.value) : '',
    units: String(bill.units),
    rate: formatInr(bill.unit_rate),
    electricity: formatInr(bill.electricity),
    rent: formatInr(bill.rent),
    extras: lines.map((l) => `${l.label}: ₹${formatInr(l.amount)}\n`).join(''),
    extras_total: formatInr(bill.extras_total),
    previous_dues: dues < 0 ? `${formatInr(dues)} (credit)` : formatInr(dues),
    total: formatInr(Math.max(bill.total_payable, 0)),
    revision: String(bill.revision),
    pay_link: makePayLink(db, Math.max(bill.total_payable, 0), `${base.unit} ${formatMonth(bill.billing_month)}`),
  };
}

export function billMessage(db: Db, bill: Bill): string {
  if (isRentOnly(bill)) {
    const vars = billVars(db, bill);
    return renderTemplate(template(db, 'RentOnlyBill'), bill.revision > 0 ? { ...vars, month: `${vars.month} (corrected)` } : vars);
  }
  return renderTemplate(template(db, bill.revision > 0 ? 'RevisedBill' : 'Bill'), billVars(db, bill));
}

export function reminderMessage(db: Db, tenancy: Tenancy): string {
  return renderTemplate(template(db, 'Reminder'), common(db, tenancy));
}

export function paymentReceivedMessage(db: Db, tenancy: Tenancy, amount: number, date: string): string {
  return renderTemplate(template(db, 'PaymentReceived'), {
    ...common(db, tenancy),
    payment_amount: formatInr(amount),
    payment_date: formatDate(date),
  });
}

export function welcomeMessage(db: Db, tenancy: Tenancy): string {
  const opening = db.Readings.find((r) => r.id === tenancy.opening_reading_id);
  return renderTemplate(template(db, 'Welcome'), {
    ...common(db, tenancy),
    curr_reading: opening ? String(opening.value) : '',
  });
}

export function settlementMessage(
  db: Db,
  tenancy: Tenancy,
  s: { balanceAtExit: number; deductions: { label: string; amount: number }[]; refund: number },
): string {
  return renderTemplate(template(db, 'Settlement'), {
    ...common(db, tenancy),
    balance: formatInr(s.balanceAtExit),
    deductions: s.deductions.map((d) => `Deduction – ${d.label}: ₹${formatInr(d.amount)}\n`).join(''),
    refund: s.refund >= 0 ? formatInr(s.refund) : `0 (you owe ₹${formatInr(-s.refund)})`,
  });
}

/** Sample values for the template editor preview. */
export const SAMPLE_VARS: Record<string, string> = {
  name: 'Asha',
  unit: 'Flat 2',
  month: 'November 2026',
  prev_reading: '4210',
  curr_reading: '4522',
  units: '312',
  rate: '11',
  electricity: '3,432',
  rent: '8,000',
  extras: 'Plumber: ₹350\n',
  extras_total: '350',
  previous_dues: '0',
  total: '11,782',
  balance: '11,782',
  pay_link: 'https://example.pages.dev/pay/?am=11782',
  upi_id: 'you@upi',
  payment_amount: '11,782',
  payment_date: '5 Dec 2026',
  deposit: '20,000',
  deductions: 'Deduction – Paint: ₹1,500\n',
  refund: '6,718',
  landlord_name: 'Yash',
  revision: '1',
};
