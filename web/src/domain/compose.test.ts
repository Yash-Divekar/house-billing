import { describe, expect, test } from 'bun:test';
import type { Db, Reading } from '../../../shared/model';
import { nextBillingMonth } from './billing';
import { billMessage, billsAfterReading, composeBill, settlementMessage, withCurrentDues } from './compose';

function emptyDb(): Db {
  return {
    Settings: [
      { key: 'default_unit_rate', value: '11' },
      { key: 'upi_id', value: 'me@upi' },
      { key: 'landlord_name', value: 'Yash' },
      { key: 'pay_page_url', value: 'https://h.pages.dev/pay/' },
    ],
    Units: [{ id: 'U1', name: 'Flat 1', sort_order: 1, notes: '', media_url: '' }],
    Tenants: [{ id: 'P1', name: 'Asha', whatsapp: '919876543210', documents_folder_id: '', created_at: '', archived: false }],
    Tenancies: [
      {
        id: 'T1',
        tenant_id: 'P1',
        unit_id: 'U1',
        move_in_date: '2026-10-12',
        move_out_date: '',
        rent: 8000,
        unit_rate: null,
        security_deposit: 20000,
        opening_balance: 500,
        first_billing_month: '2026-10',
        opening_reading_id: 'R0',
        status: 'Active',
      },
    ],
    Readings: [],
    Bills: [],
    Skips: [],
    BillLines: [],
    Payments: [],
    Settlements: [],
    Deductions: [],
    Templates: [],
    ChangeLog: [],
  };
}

const r = (id: string, value: number, at: string, kind: Reading['kind'] = 'regular', month = ''): Reading => ({
  id,
  unit_id: 'U1',
  value,
  taken_at: at,
  kind,
  photo_file_id: '',
  ai_value: null,
  edited_by_landlord: false,
  billing_month: month,
});

describe('a month of billing', () => {
  test('first bill uses opening reading and opening balance', () => {
    const db = emptyDb();
    db.Readings.push(r('R0', 4210, '2026-10-12T10:00:00Z', 'move_in'), r('R1', 4522, '2026-11-02T10:00:00Z', 'regular', '2026-10'));
    expect(nextBillingMonth(db.Tenancies[0], db.Bills)).toBe('2026-10');

    const res = composeBill(db, db.Tenancies[0], { month: '2026-10', kind: 'Regular', currReadingId: 'R1', id: 'B1', rent: 5000 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.bill).toMatchObject({ units: 312, unit_rate: 11, electricity: 3432, rent: 5000, charges_total: 8432, previous_dues: 500, total_payable: 8932 });

    db.Bills.push({ ...res.bill, status: 'Finalised' });
    const msg = billMessage(db, db.Bills[0]);
    expect(msg).toContain('Hello Asha');
    expect(msg).toContain('October 2026');
    expect(msg).toContain('Units: 312 × ₹11 = *₹3,432*');
    expect(msg).toContain('*Total payable: ₹8,932*');
    expect(msg).toContain('https://h.pages.dev/pay/?am=8932');
    expect(msg).not.toMatch(/\{\w+\}/);
    expect(nextBillingMonth(db.Tenancies[0], db.Bills)).toBe('2026-11');
  });

  test('second bill continues from previous bill and carries dues', () => {
    const db = emptyDb();
    db.Readings.push(
      r('R0', 4210, '2026-10-12T10:00:00Z', 'move_in'),
      r('R1', 4522, '2026-11-02T10:00:00Z', 'regular', '2026-10'),
      r('R2', 4700, '2026-12-01T10:00:00Z', 'regular', '2026-11'),
    );
    const b1 = composeBill(db, db.Tenancies[0], { month: '2026-10', kind: 'Regular', currReadingId: 'R1', id: 'B1' });
    if (!b1.ok) throw new Error(b1.error);
    db.Bills.push({ ...b1.bill, status: 'Sent' });
    db.Payments.push({ id: 'PAY1', tenancy_id: 'T1', amount: 10000, date: '2026-11-05', method: 'UPI', note: '' });

    const b2 = composeBill(db, db.Tenancies[0], { month: '2026-11', kind: 'Regular', currReadingId: 'R2', id: 'B2', extras: [350] });
    if (!b2.ok) throw new Error(b2.error);
    // B1 charges: 8000 + 3432 = 11432; balance before B2 = 500 + 11432 − 10000 = 1932
    expect(b2.bill).toMatchObject({ prev_reading_id: 'R1', units: 178, electricity: 1958, extras_total: 350, previous_dues: 1932 });
    expect(b2.bill.total_payable).toBe(8000 + 1958 + 350 + 1932);
  });

  /** October finalised (1000 → 1900 by mistake), November drafted from the same reading. */
  function twoBills() {
    const db = emptyDb();
    db.Tenancies[0].opening_balance = 0;
    db.Readings.push(
      r('R0', 1000, '2026-10-12T10:00:00Z', 'move_in'),
      r('R1', 1900, '2026-11-02T10:00:00Z', 'regular', '2026-10'),
      r('R2', 2000, '2026-12-01T10:00:00Z', 'regular', '2026-11'),
    );
    for (const [id, month, reading, status] of [['B1', '2026-10', 'R1', 'Finalised'], ['B2', '2026-11', 'R2', 'Draft']] as const) {
      const b = composeBill(db, db.Tenancies[0], { month, kind: 'Regular', currReadingId: reading, id });
      if (!b.ok) throw new Error(b.error);
      db.Bills.push({ ...b.bill, status });
    }
    return db;
  }

  test('a corrected reading recalculates every unsent bill that uses it', () => {
    const db = twoBills();
    const fixed = billsAfterReading(db, { ...db.Readings[1], value: 1100 });
    expect(fixed.map((b) => [b.id, b.units, b.electricity, b.status])).toEqual([
      ['B1', 100, 1100, 'Finalised'],
      ['B2', 900, 9900, 'Draft'],
    ]);
    expect(() => billsAfterReading(db, { ...db.Readings[1], value: 2500 })).toThrow('below previous');
    db.Bills[0].status = 'Sent';
    expect(billsAfterReading(db, { ...db.Readings[1], value: 1100 }).map((b) => b.id)).toEqual(['B2']);
  });

  test('a message asks only for what is still owed at the time of sending', () => {
    const db = twoBills();
    db.Payments.push({ id: 'PAY1', tenancy_id: 'T1', amount: 5000, date: '2026-11-05', method: 'UPI', note: '' });
    const msg = billMessage(db, db.Bills[0]);
    expect(msg).toContain('Previous dues: ₹-5,000 (credit)');
    expect(msg).toContain('*Total payable: ₹12,900*'); // 8000 + 9900 − 5000
    expect(msg).toContain('?am=12900');
  });

  test('dues on an older bill leave out later bills', () => {
    const db = twoBills();
    db.Bills[1].status = 'Sent';
    expect(withCurrentDues(db, db.Bills[0]).previous_dues).toBe(0);
    expect(withCurrentDues(db, db.Bills[1]).previous_dues).toBe(db.Bills[0].charges_total);
  });

  test('tenant rate and bill override', () => {
    const db = emptyDb();
    db.Tenancies[0].unit_rate = 12;
    db.Readings.push(r('R0', 0, '2026-10-12T10:00:00Z', 'move_in'), r('R1', 10, '2026-11-02T10:00:00Z', 'regular', '2026-10'));
    const a = composeBill(db, db.Tenancies[0], { month: '2026-10', kind: 'Regular', currReadingId: 'R1', id: 'B1' });
    const b = composeBill(db, db.Tenancies[0], { month: '2026-10', kind: 'Regular', currReadingId: 'R1', id: 'B1', unitRate: 9 });
    expect(a.ok && a.bill.electricity).toBe(120);
    expect(b.ok && b.bill.electricity).toBe(90);
  });

  test('settlement message shows deductions and refund', () => {
    const db = emptyDb();
    const msg = settlementMessage(db, db.Tenancies[0], {
      balanceAtExit: 9200,
      deductions: [{ label: 'Paint', amount: 1500 }],
      refund: 9300,
    });
    expect(msg).toContain('Deduction – Paint: ₹1,500');
    expect(msg).toContain('Refund to you: ₹9,300');
  });
});
