// The monthly Walk: which month is next, what state each Unit is in, and the Bills it produces. Pure functions.
import type { WriteOp } from '../../../shared/api';
import type { Bill, BillLine, Db, Id, Month, Skip, SkipKind, Tenancy } from '../../../shared/model';
import { addMonths, latestReading, monthOf, nextBillingMonth } from './billing';
import { activeTenancy, billFor, billLines, composeBill, isRentOnly, prevReadingFor, runReading, sortedUnits, withCurrentDues } from './compose';
import { formatMonth } from './messages';

/** The month to bill on a date: this month from its last 3 days, otherwise the month before. */
export function dueMonth(today: Date): Month {
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const month = monthOf(today);
  return today.getDate() > lastDay - 3 ? month : addMonths(month, -1);
}

/** The month being worked on: `dueMonth`, or a later one if its Walk was started early. */
export function runMonth(db: Db, today: Date): Month {
  const due = dueMonth(today);
  const started = [
    ...db.Readings.filter((r) => r.kind === 'regular').map((r) => r.billing_month),
    ...db.Bills.filter((b) => b.kind === 'Regular').map((b) => b.billing_month),
    ...db.Skips.map((s) => s.billing_month),
  ].filter((m) => m > due);
  return started.sort().pop() ?? due;
}

export const skipId = (unitId: Id, month: Month): Id => `${unitId}:${month}`;

/** A Unit's skip for a month. One made before the current Tenant moved in doesn't apply to them. */
export function skipFor(db: Db, unitId: Id, month: Month): Skip | undefined {
  const tenancy = activeTenancy(db, unitId);
  return db.Skips.find((s) => s.id === skipId(unitId, month) && (!tenancy || s.tenancy_id === tenancy.id));
}

export type UnitState = 'todo' | 'checked' | SkipKind;

/** Where a Unit stands in a month's Walk. */
export function unitState(db: Db, unitId: Id, month: Month): UnitState {
  const skip = skipFor(db, unitId, month);
  if (skip?.kind === 'ignored') return 'ignored';
  return runReading(db, unitId, month) ? 'checked' : (skip?.kind ?? 'todo');
}

/** Active Tenancies that belong in a month's Billing Run, in Unit order. */
export function tenanciesIn(db: Db, month: Month): Tenancy[] {
  return sortedUnits(db).flatMap((u) => {
    const t = activeTenancy(db, u.id);
    return t && t.first_billing_month <= month ? [t] : [];
  });
}

export const isGenerated = (db: Db, month: Month) => db.Bills.some((b) => b.billing_month === month && b.kind === 'Regular');

export type Phase = 'none' | 'start' | 'continue' | 'send' | 'later' | 'done';

/** What the Landlord should do next for a month. */
export function progress(db: Db, month: Month): { phase: Phase; read: number; units: number; toSend: Bill[]; waiting: Tenancy[] } {
  const tenancies = tenanciesIn(db, month);
  const toSend = tenancies.flatMap((t) => billFor(db, t.id, month) ?? []).filter((b) => b.status !== 'Sent');
  const waiting = tenancies.filter((t) => !billFor(db, t.id, month) && skipFor(db, t.unit_id, month)?.kind !== 'ignored');
  const read = db.Units.filter((u) => unitState(db, u.id, month) !== 'todo').length;
  const phase: Phase = !tenancies.length ? 'none'
    : toSend.length ? 'send'
    : !waiting.length ? 'done'
    : isGenerated(db, month) ? 'later'
    : read ? 'continue' : 'start';
  return { phase, read, units: db.Units.length, toSend, waiting };
}

/** Earlier months still open when `month` starts: unbilled ones are ignored, unsent Bills count as dues. */
export function leftovers(db: Db, month: Month): { ignored: Skip[]; unsent: Bill[] } {
  const ignored: Skip[] = [];
  const unsent: Bill[] = [];
  for (const t of tenanciesIn(db, month)) {
    for (let m = nextBillingMonth(t, db.Bills, db.Skips); m < month; m = addMonths(m, 1)) {
      const bill = billFor(db, t.id, m);
      if (!bill) ignored.push({ id: skipId(t.unit_id, m), unit_id: t.unit_id, tenancy_id: t.id, billing_month: m, kind: 'ignored', rent: t.rent });
      else if (bill.status === 'Draft') unsent.push({ ...withCurrentDues(db, bill), status: 'Finalised' });
    }
  }
  return { ignored, unsent };
}

/** Rent of Ignored Months since the Tenancy's previous Bill, as lines for the Bill being made. */
export function ignoredRent(db: Db, tenancy: Tenancy, month: Month, billId: Id): BillLine[] {
  const lastBilled = db.Bills.filter((b) => b.tenancy_id === tenancy.id && b.billing_month < month).map((b) => b.billing_month).sort().pop() ?? '';
  return db.Skips.filter((s) => s.tenancy_id === tenancy.id && s.kind === 'ignored' && s.billing_month > lastBilled && s.billing_month < month)
    .sort((a, b) => a.billing_month.localeCompare(b.billing_month))
    .map((s) => ({ id: `${billId}:${s.billing_month}`, bill_id: billId, label: `Rent for ${formatMonth(s.billing_month)}`, amount: s.rent }));
}

/**
 * Bills still to be made for `month`: one per Tenancy with a checked reading or a rent-only skip.
 * A Rent-only Bill that hasn't gone out yet takes in a reading that arrived later. Safe to repeat.
 */
export function billsToMake(db: Db, month: Month, newId: () => Id): { bills: Bill[]; lines: BillLine[]; errors: string[] } {
  const bills: Bill[] = [];
  const lines: BillLine[] = [];
  const errors: string[] = [];
  for (const t of tenanciesIn(db, month)) {
    const existing = billFor(db, t.id, month);
    const state = unitState(db, t.unit_id, month);
    const readLate = existing && state === 'checked' && isRentOnly(existing) && existing.status !== 'Sent' && existing.revision === 0;
    if (state !== 'checked' && state !== 'rent') continue;
    if (existing && !readLate) continue;
    const id = existing?.id ?? newId();
    const extra = existing ? [] : ignoredRent(db, t, month, id);
    const reading = state === 'checked' ? runReading(db, t.unit_id, month) : prevReadingFor(db, t, month);
    const res = composeBill(db, t, {
      id, month, kind: 'Regular', existing, currReadingId: reading?.id ?? '', extras: existing ? undefined : extra.map((l) => l.amount),
    });
    if (!res.ok) {
      errors.push(`${db.Units.find((u) => u.id === t.unit_id)?.name}: ${res.error}`);
      continue;
    }
    bills.push(res.bill);
    lines.push(...extra);
  }
  return { bills, lines, errors };
}

/** A Bill marked as not sent after all. It keeps counting as owed if it was corrected, is final, or a later Bill builds on it. */
export function unsent(db: Db, bill: Bill): Bill {
  const counts = bill.revision > 0 || bill.kind === 'Final' || db.Bills.some((b) => b.tenancy_id === bill.tenancy_id && b.billing_month > bill.billing_month);
  return { ...bill, status: counts ? 'Finalised' : 'Draft', sent_at: '' };
}

/** Deletes a Bill that never went out, with its lines. */
export function dropBill(db: Db, bill: Bill): WriteOp[] {
  return [
    { kind: 'remove', table: 'BillLines', ids: billLines(db, bill.id).map((l) => l.id) },
    { kind: 'remove', table: 'Bills', ids: [bill.id] },
  ];
}

/**
 * Where a month's reading sits in the Unit's history. A retake keeps its original time, so later readings stay later;
 * but once the meter was replaced after that time, the number comes from the new meter and must count after it.
 */
export function readingSlot(db: Db, unitId: Id, month: Month, shotAt: string, now: string) {
  const existing = runReading(db, unitId, month);
  const at = existing?.taken_at ?? shotAt;
  const replaced = db.Readings.some((r) => r.unit_id === unitId && r.kind === 'meter_start' && r.taken_at >= at);
  const takenAt = replaced ? now : at;
  return { existing, takenAt, last: latestReading(db.Readings.filter((r) => r.id !== existing?.id), unitId, takenAt) };
}
