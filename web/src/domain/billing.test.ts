import { describe, expect, test } from 'bun:test';
import type { Bill, Payment, Reading, Tenancy } from '../../../shared/model';
import {
  balanceOf,
  balanceStatus,
  chargesTotal,
  electricityCharge,
  expectedMonthForDate,
  isUnusual,
  landlordOwnUse,
  localDate,
  nextBillingMonth,
  readingCheck,
  resolveUnitRate,
  settlementRefund,
  unitsBetween,
  usualUnits,
} from './billing';

let seq = 0;
const reading = (value: number, kind: Reading['kind'] = 'regular', unit_id = 'U1'): Reading => ({
  id: `R${++seq}`,
  unit_id,
  value,
  taken_at: new Date(Date.UTC(2026, 0, 1) + seq * 60_000).toISOString(),
  kind,
  photo_file_id: '',
  ai_value: null,
  edited_by_landlord: false,
  billing_month: '',
});

const tenancy = (over: Partial<Tenancy> = {}): Tenancy => ({
  id: 'T1',
  tenant_id: 'P1',
  unit_id: 'U1',
  move_in_date: '2026-03-12',
  move_out_date: '',
  rent: 8000,
  unit_rate: null,
  security_deposit: 20000,
  opening_balance: 0,
  first_billing_month: '2026-03',
  opening_reading_id: '',
  status: 'Active',
  ...over,
});

const bill = (over: Partial<Bill> = {}): Bill => ({
  id: `B${++seq}`,
  tenancy_id: 'T1',
  billing_month: '2026-03',
  kind: 'Regular',
  prev_reading_id: '',
  curr_reading_id: '',
  units: 0,
  unit_rate: 11,
  electricity: 0,
  rent: 8000,
  extras_total: 0,
  charges_total: 8000,
  previous_dues: 0,
  total_payable: 8000,
  status: 'Sent',
  revision: 0,
  sent_at: '',
  ...over,
});

const payment = (amount: number): Payment => ({
  id: `P${++seq}`,
  tenancy_id: 'T1',
  amount,
  date: '2026-04-05',
  method: 'UPI',
  note: '',
});

describe('Unit Rate resolution', () => {
  test('bill override wins', () => {
    expect(resolveUnitRate({ billOverride: 9, tenancyRate: 12, defaultRate: 11 })).toBe(9);
  });
  test('tenancy rate next', () => {
    expect(resolveUnitRate({ billOverride: null, tenancyRate: 12, defaultRate: 11 })).toBe(12);
  });
  test('default last', () => {
    expect(resolveUnitRate({ billOverride: null, tenancyRate: null, defaultRate: 11 })).toBe(11);
  });
});

describe('Units Consumed', () => {
  test('simple difference', () => {
    const a = reading(4210);
    const b = reading(4522);
    expect(unitsBetween([a, b], a.id, b.id)).toEqual({ ok: true, units: 312 });
  });

  test('meter replacement in between', () => {
    const prev = reading(4210);
    const oldFinal = reading(4300, 'meter_final');
    const newStart = reading(0, 'meter_start');
    const curr = reading(87);
    expect(unitsBetween([curr, newStart, prev, oldFinal], prev.id, curr.id)).toEqual({ ok: true, units: 177 });
  });

  test('intermediate regular readings of another month are ignored', () => {
    const prev = reading(100, 'move_in');
    const mid = reading(150);
    const curr = reading(220);
    expect(unitsBetween([prev, mid, curr], prev.id, curr.id)).toEqual({ ok: true, units: 120 });
  });

  test('negative segment is an error', () => {
    const a = reading(500);
    const b = reading(450);
    const r = unitsBetween([a, b], a.id, b.id);
    expect(r.ok).toBe(false);
  });

  test('ignores readings of other units', () => {
    const a = reading(10);
    const other = reading(9999, 'meter_final', 'U2');
    const b = reading(20);
    expect(unitsBetween([a, other, b], a.id, b.id)).toEqual({ ok: true, units: 10 });
  });

  test('missing reading is an error', () => {
    const a = reading(10);
    expect(unitsBetween([a], a.id, 'nope').ok).toBe(false);
  });
});

describe('charges', () => {
  test('electricity rounds to nearest rupee', () => {
    expect(electricityCharge(312, 11)).toBe(3432);
    expect(electricityCharge(3, 10.5)).toBe(32); // 31.5 → 32
    expect(electricityCharge(1, 10.49)).toBe(10);
  });
  test('charges total adds extras', () => {
    expect(chargesTotal({ rent: 8000, electricity: 3432, extras: [150, 350] })).toBe(11932);
  });
});

describe('Balance', () => {
  test('opening + non-draft charges − payments', () => {
    const t = tenancy({ opening_balance: 500 });
    const bills = [bill({ charges_total: 8000 }), bill({ charges_total: 8200, status: 'Draft' })];
    expect(balanceOf(t, bills, [payment(5000)])).toBe(3500);
  });

  test('can exclude a bill (for Previous Dues)', () => {
    const t = tenancy();
    const nov = bill({ charges_total: 8000 });
    const dec = bill({ charges_total: 8200, billing_month: '2026-04' });
    expect(balanceOf(t, [nov, dec], [payment(5000)], dec.id)).toBe(3000);
  });

  test('overpayment becomes credit', () => {
    const t = tenancy();
    const bills = [bill({ charges_total: 8000 }), bill({ charges_total: 8200 })];
    const bal = balanceOf(t, bills, [payment(5000), payment(12000)]);
    expect(bal).toBe(-800);
    expect(balanceStatus(bal)).toBe('Credit');
    expect(balanceStatus(0)).toBe('Clear');
    expect(balanceStatus(1)).toBe('Unpaid');
  });

  test('only this tenancy counts', () => {
    const t = tenancy();
    const other = bill({ tenancy_id: 'T2', charges_total: 999 });
    expect(balanceOf(t, [other], [{ ...payment(5), tenancy_id: 'T2' }])).toBe(0);
  });
});

describe('Billing Month', () => {
  test('no bills → first billing month', () => {
    expect(nextBillingMonth(tenancy({ move_in_date: '2026-03-12', first_billing_month: '2026-03' }), [])).toBe('2026-03');
  });
  test('existing tenant at go-live starts at first billing month, not move-in', () => {
    expect(nextBillingMonth(tenancy({ move_in_date: '2023-05-01', first_billing_month: '2026-10' }), [])).toBe('2026-10');
  });
  test('month after last non-draft bill', () => {
    const bills = [bill({ billing_month: '2026-03' }), bill({ billing_month: '2026-11' }), bill({ billing_month: '2026-12', status: 'Draft' })];
    expect(nextBillingMonth(tenancy(), bills)).toBe('2026-12');
  });
  test('year rollover', () => {
    expect(nextBillingMonth(tenancy(), [bill({ billing_month: '2026-12' })])).toBe('2027-01');
  });
  test('date check: early month expects last month, late month expects this month', () => {
    expect(expectedMonthForDate(new Date(2026, 11, 2))).toBe('2026-11');
    expect(expectedMonthForDate(new Date(2026, 10, 30))).toBe('2026-11');
    expect(expectedMonthForDate(new Date(2027, 0, 4))).toBe('2026-12');
    expect(expectedMonthForDate(new Date(2026, 0, 15))).toBe('2025-12');
    expect(expectedMonthForDate(new Date(2026, 0, 16))).toBe('2026-01');
  });
});

test('localDate is the calendar date here, even just after midnight', () => {
  expect(localDate(new Date(2026, 11, 1, 2, 0))).toBe('2026-12-01');
  expect(localDate(new Date(2026, 0, 9, 23, 59))).toBe('2026-01-09');
});

describe('unusual usage', () => {
  test('usual = average of the last 3 months, bridging a meter replacement', () => {
    const months = [reading(0), reading(900), reading(1000), reading(1050, 'meter_final'), reading(0, 'meter_start'), reading(60), reading(150)];
    expect(usualUnits(months, 'U1')).toBe(100); // 100, 50 + 60, 90; the first 900 is too old
    expect(usualUnits(months.slice(0, 1), 'U1')).toBeNull();
    expect(usualUnits(months, 'U1', months[2].taken_at)).toBe(900);
  });
  test('flags far above normal, not small wobbles', () => {
    expect(isUnusual(250, 120)).toBe(true);
    expect(isUnusual(240, 120)).toBe(false);
    expect(isUnusual(40, 10)).toBe(false);
    expect(isUnusual(900, null)).toBe(false);
    expect(isUnusual(9000, null)).toBe(true);
  });
});

describe('reading check', () => {
  test('lower than last → meter replaced?', () => {
    expect(readingCheck(4210, 87)).toBe('lower');
    expect(readingCheck(4210, 4210)).toBe('ok');
    expect(readingCheck(null, 5)).toBe('ok');
  });
});

describe("Landlord's own use", () => {
  test('units between move_out and next reading while Vacant', () => {
    const out = reading(1000, 'move_out');
    const vacantRead = reading(1012);
    const moveIn = reading(1020, 'move_in');
    const later = reading(1100);
    expect(landlordOwnUse([out, vacantRead, moveIn, later])).toBe(20);
  });
  test('no move-out → 0', () => {
    expect(landlordOwnUse([reading(1), reading(5)])).toBe(0);
  });
});

describe('Settlement', () => {
  test('refund = deposit − balance − deductions', () => {
    expect(settlementRefund({ deposit: 20000, balanceAtExit: 9200, deductions: [1500, 300] })).toBe(9000);
  });
  test('negative means tenant owes', () => {
    expect(settlementRefund({ deposit: 5000, balanceAtExit: 9200, deductions: [] })).toBe(-4200);
  });
  test('credit increases refund', () => {
    expect(settlementRefund({ deposit: 5000, balanceAtExit: -800, deductions: [] })).toBe(5800);
  });
});
