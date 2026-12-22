// Pure billing rules (BUILD-PLAN.md §4). No UI, no I/O.
import type { Bill, Id, IsoDate, Month, Payment, Reading, Skip, Tenancy } from '../../../shared/model';

// ---------- Months ----------

export function monthOf(date: Date): Month {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Calendar date on this device (toISOString would give yesterday before 5:30 am in India). */
export function localDate(date = new Date()): IsoDate {
  return `${monthOf(date)}-${String(date.getDate()).padStart(2, '0')}`;
}

export function addMonths(month: Month, n: number): Month {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return monthOf(d);
}

/** Rule 8: started on the 1st–15th → last month; 16th–31st → this month. */
export function expectedMonthForDate(today: Date): Month {
  const m = monthOf(today);
  return today.getDate() <= 15 ? addMonths(m, -1) : m;
}

/** Rule 7: month after the last non-draft Bill or Ignored Month; else the Tenancy's first billing month. */
export function nextBillingMonth(tenancy: Tenancy, bills: Bill[], skips: Skip[] = []): Month {
  const months = [
    ...bills.filter((b) => b.tenancy_id === tenancy.id && b.status !== 'Draft'),
    ...skips.filter((s) => s.tenancy_id === tenancy.id && s.kind === 'ignored'),
  ]
    .map((x) => x.billing_month)
    .sort();
  const last = months[months.length - 1];
  return last ? addMonths(last, 1) : tenancy.first_billing_month || tenancy.move_in_date.slice(0, 7);
}

// ---------- Electricity ----------

/** Rule 1 */
export function resolveUnitRate(p: { billOverride: number | null; tenancyRate: number | null; defaultRate: number }): number {
  return p.billOverride ?? p.tenancyRate ?? p.defaultRate;
}

export function sortReadings(readings: Reading[]): Reading[] {
  return [...readings].sort((a, b) => (a.taken_at < b.taken_at ? -1 : a.taken_at > b.taken_at ? 1 : 0));
}

export type UnitsResult = { ok: true; units: number } | { ok: false; error: string };

/**
 * Rule 2: Units Consumed between two readings of the same Unit,
 * bridging any Meter Replacement (meter_final → meter_start) in between.
 */
export function unitsBetween(readings: Reading[], prevId: Id, currId: Id): UnitsResult {
  const prev = readings.find((r) => r.id === prevId);
  const curr = readings.find((r) => r.id === currId);
  if (!prev || !curr) return { ok: false, error: 'Reading not found' };
  const chain = sortReadings(readings.filter((r) => r.unit_id === prev.unit_id)).filter(
    (r) => r.taken_at > prev.taken_at && r.taken_at < curr.taken_at,
  );

  let units = 0;
  let start = prev.value;
  for (const r of chain) {
    if (r.kind === 'meter_final') {
      if (r.value < start) return { ok: false, error: `Old meter final reading ${r.value} is below ${start}` };
      units += r.value - start;
      start = r.value; // counted once, even if the swap was recorded twice or left half done
    } else if (r.kind === 'meter_start') {
      start = r.value;
    }
  }
  if (curr.value < start) return { ok: false, error: `Reading ${curr.value} is below previous ${start}` };
  return { ok: true, units: units + curr.value - start };
}

/** Rule 9 */
export function readingCheck(previous: number | null, current: number): 'ok' | 'lower' {
  return previous !== null && current < previous ? 'lower' : 'ok';
}

/** Average monthly units over the last 3 months before a timestamp; null without history. */
export function usualUnits(readings: Reading[], unitId: Id, before = '9999'): number | null {
  const months = sortReadings(readings.filter((r) => r.unit_id === unitId && r.kind === 'regular' && r.taken_at < before)).slice(-4);
  const used = months.slice(1).map((r, i) => unitsBetween(readings, months[i].id, r.id)).flatMap((r) => (r.ok ? [r.units] : []));
  return used.length ? used.reduce((s, u) => s + u, 0) / used.length : null;
}

/** Far above normal: a likely misread digit, a leak or a faulty meter. */
export function isUnusual(units: number, usual: number | null): boolean {
  return usual === null ? units > 1000 : units > Math.max(usual * 2, usual + 50);
}

/** Latest reading of a Unit (optionally before a timestamp). */
export function latestReading(readings: Reading[], unitId: Id, before?: string): Reading | undefined {
  const list = sortReadings(readings.filter((r) => r.unit_id === unitId && (!before || r.taken_at < before)));
  return list[list.length - 1];
}

/** Rule 10: units used on a Unit while Vacant (from each move_out to the next move_in, or the latest reading). */
export function landlordOwnUse(unitReadings: Reading[]): number {
  const sorted = sortReadings(unitReadings);
  let total = 0;
  sorted.forEach((r, i) => {
    if (r.kind !== 'move_out') return;
    const rest = sorted.slice(i + 1);
    const end = rest.find((x) => x.kind === 'move_in') ?? rest[rest.length - 1];
    if (!end) return;
    const res = unitsBetween(sorted, r.id, end.id);
    if (res.ok) total += res.units;
  });
  return total;
}

// ---------- Money ----------

/** Rule 3 */
export function electricityCharge(units: number, rate: number): number {
  return Math.round(units * rate + 1e-9);
}

/** Rule 4 */
export function chargesTotal(p: { rent: number; electricity: number; extras: number[] }): number {
  return p.rent + p.electricity + p.extras.reduce((s, x) => s + x, 0);
}

/** Rule 5: opening balance + charges of non-draft Bills − Payments. Optionally leave one Bill out (rule 6). */
export function balanceOf(tenancy: Tenancy, bills: Bill[], payments: Payment[], excludeBillId?: Id): number {
  const charged = bills
    .filter((b) => b.tenancy_id === tenancy.id && b.status !== 'Draft' && b.id !== excludeBillId)
    .reduce((s, b) => s + b.charges_total, 0);
  const paid = payments.filter((p) => p.tenancy_id === tenancy.id).reduce((s, p) => s + p.amount, 0);
  return tenancy.opening_balance + charged - paid;
}

export type BalanceStatus = 'Unpaid' | 'Clear' | 'Credit';

export function balanceStatus(balance: number): BalanceStatus {
  return balance > 0 ? 'Unpaid' : balance < 0 ? 'Credit' : 'Clear';
}

/** Rule 11 */
export function settlementRefund(p: { deposit: number; balanceAtExit: number; deductions: number[] }): number {
  return p.deposit - p.balanceAtExit - p.deductions.reduce((s, x) => s + x, 0);
}
