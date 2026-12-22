import { describe, expect, test } from 'bun:test';
import type { Db, Reading, SkipKind } from '../../../shared/model';
import { TABLES, applyWrite } from '../../../shared/schema';
import { balance, billMessage, isRentOnly } from './compose';
import { billsToMake, dropBill, dueMonth, leftovers, progress, readingSlot, runMonth, skipId, unitState, unsent } from './walk';

/** Two flats (rent ₹8,000 and ₹7,500) and a vacant shop, first billed for October 2026 from a reading of 1000. */
function building(): Db {
  const db = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Db;
  ['Flat 1', 'Flat 2', 'Shop 1'].forEach((name, i) => {
    db.Units.push({ id: `U${i + 1}`, name, sort_order: i, notes: '', media_url: '' });
    db.Readings.push(reading(`R${i + 1}-0`, `U${i + 1}`, 1000, '2026-10-01T06:00:00Z', 'move_in', ''));
  });
  [8000, 7500].forEach((rent, i) => {
    const n = i + 1;
    db.Tenants.push({ id: `P${n}`, name: `Tenant ${n}`, whatsapp: '919876543210', documents_folder_id: '', created_at: '', archived: false });
    db.Tenancies.push({
      id: `T${n}`, tenant_id: `P${n}`, unit_id: `U${n}`, move_in_date: '2026-10-01', move_out_date: '', rent, unit_rate: null,
      security_deposit: 0, opening_balance: 0, first_billing_month: '2026-10', opening_reading_id: `R${n}-0`, status: 'Active',
    });
  });
  return db;
}

const reading = (id: string, unit_id: string, value: number, taken_at: string, kind: Reading['kind'], billing_month: string): Reading => ({
  id, unit_id, value, taken_at, kind, photo_file_id: '', ai_value: null, edited_by_landlord: false, billing_month,
});
const read = (db: Db, unit: number, month: string, value: number) =>
  db.Readings.push(reading(`R${unit}-${month}`, `U${unit}`, value, `${month}-28T06:00:00Z`, 'regular', month));
const skip = (db: Db, unit: number, month: string, kind: SkipKind) => {
  const t = db.Tenancies.find((x) => x.unit_id === `U${unit}`);
  db.Skips.push({ id: skipId(`U${unit}`, month), unit_id: `U${unit}`, tenancy_id: t?.id ?? '', billing_month: month, kind, rent: t?.rent ?? 0 });
};

let n = 0;
function generate(db: Db, month: string) {
  const { bills, lines, errors } = billsToMake(db, month, () => `B${++n}`);
  expect(errors).toEqual([]);
  db.Bills = [...db.Bills.filter((b) => !bills.some((x) => x.id === b.id)), ...bills];
  db.BillLines.push(...lines);
  return bills;
}
const bill = (db: Db, tenancy: string, month: string) => db.Bills.find((b) => b.tenancy_id === tenancy && b.billing_month === month)!;
const sendAll = (db: Db) => db.Bills.forEach((b) => (b.status = 'Sent'));

test('billing opens in the last 3 days of the month and stays open until the next one', () => {
  expect(dueMonth(new Date(2026, 11, 28))).toBe('2026-11');
  expect(dueMonth(new Date(2026, 11, 29))).toBe('2026-12');
  expect(dueMonth(new Date(2027, 0, 20))).toBe('2026-12');
  expect(dueMonth(new Date(2027, 1, 26))).toBe('2027-02');
  const db = building();
  expect(runMonth(db, new Date(2026, 10, 10))).toBe('2026-10');
  read(db, 1, '2026-11', 1100); // November started early
  expect(runMonth(db, new Date(2026, 10, 10))).toBe('2026-11');
});

test('the next step follows the Walk through to sending', () => {
  const db = building();
  expect(progress(db, '2026-09').phase).toBe('none');
  expect(progress(db, '2026-10').phase).toBe('start');
  read(db, 1, '2026-10', 1100);
  skip(db, 2, '2026-10', 'later');
  expect(progress(db, '2026-10')).toMatchObject({ phase: 'continue', read: 2, units: 3 });
  expect(generate(db, '2026-10').map((b) => b.tenancy_id)).toEqual(['T1']);
  expect(progress(db, '2026-10').phase).toBe('send');
  sendAll(db);
  expect(progress(db, '2026-10')).toMatchObject({ phase: 'later', waiting: [{ id: 'T2' }] });
  db.Skips[0].kind = 'ignored';
  expect(progress(db, '2026-10').phase).toBe('done');
});

describe('rent-only bill', () => {
  test('charges rent now and both months of electricity next time', () => {
    const db = building();
    skip(db, 1, '2026-10', 'rent');
    generate(db, '2026-10');
    const oct = bill(db, 'T1', '2026-10');
    expect(oct).toMatchObject({ units: 0, electricity: 0, charges_total: 8000 });
    expect(isRentOnly(oct)).toBe(true);
    const msg = billMessage(db, oct);
    expect(msg).toContain('could not be read this month');
    expect(msg).not.toMatch(/\{\w+\}/);
    sendAll(db);
    read(db, 1, '2026-11', 1250);
    generate(db, '2026-11');
    expect(bill(db, 'T1', '2026-11')).toMatchObject({ units: 250, electricity: 2750, previous_dues: 8000 });
  });

  test('takes in a late reading only while it is unsent', () => {
    const db = building();
    skip(db, 1, '2026-10', 'rent');
    skip(db, 2, '2026-10', 'rent');
    generate(db, '2026-10');
    bill(db, 'T2', '2026-10').status = 'Sent';
    db.Skips = [];
    read(db, 1, '2026-10', 1100);
    read(db, 2, '2026-10', 1100);
    expect(generate(db, '2026-10').map((b) => [b.tenancy_id, b.units, b.charges_total])).toEqual([['T1', 100, 9100]]);
    expect(generate(db, '2026-10')).toEqual([]); // repeating changes nothing
    sendAll(db);
    read(db, 2, '2026-11', 1180);
    generate(db, '2026-11');
    expect(bill(db, 'T2', '2026-11').units).toBe(180); // October's 100 are not lost
  });
});

describe('ignored month', () => {
  test('its rent and electricity go on the next bill, once', () => {
    const db = building();
    skip(db, 1, '2026-10', 'ignored');
    db.Tenancies[0].rent = 9000; // raised later: October still costs what it did
    read(db, 1, '2026-10', 1100); // ignoring wins over a reading
    expect(unitState(db, 'U1', '2026-10')).toBe('ignored');
    expect(generate(db, '2026-10')).toEqual([]);
    read(db, 1, '2026-11', 1200);
    generate(db, '2026-11');
    const nov = bill(db, 'T1', '2026-11');
    expect(nov).toMatchObject({ units: 200, rent: 9000, extras_total: 8000, charges_total: 9000 + 2200 + 8000 });
    expect(billMessage(db, nov)).toContain('Rent for October 2026: ₹8,000');
    sendAll(db);
    read(db, 1, '2026-12', 1300);
    generate(db, '2026-12');
    expect(bill(db, 'T1', '2026-12')).toMatchObject({ units: 100, extras_total: 0 });
  });

  test('starting a new month ignores unbilled ones and carries unsent bills as dues', () => {
    const db = building();
    read(db, 1, '2026-10', 1100);
    generate(db, '2026-10'); // Flat 1 billed but never sent, Flat 2 never read
    expect(balance(db, db.Tenancies[0])).toBe(0);
    const left = leftovers(db, '2026-12');
    expect(left.ignored.map((s) => [s.tenancy_id, s.billing_month])).toEqual([['T1', '2026-11'], ['T2', '2026-10'], ['T2', '2026-11']]);
    expect(left.unsent.map((b) => [b.tenancy_id, b.status])).toEqual([['T1', 'Finalised']]);

    db.Skips.push(...left.ignored);
    db.Bills = left.unsent;
    expect(leftovers(db, '2026-12')).toEqual({ ignored: [], unsent: [] });
    read(db, 1, '2026-12', 1300);
    read(db, 2, '2026-12', 1300);
    generate(db, '2026-12');
    expect(bill(db, 'T1', '2026-12')).toMatchObject({ units: 200, extras_total: 8000, previous_dues: 9100 });
    expect(bill(db, 'T2', '2026-12')).toMatchObject({ units: 300, extras_total: 15000, previous_dues: 0 });
  });
});

test('a reading taken before a new tenant moved in is not used for their bill', () => {
  const db = building();
  read(db, 3, '2026-10', 1010); // the empty shop, read on the 28th
  db.Readings.push(reading('IN', 'U3', 1012, '2026-10-29T09:00:00Z', 'move_in', ''));
  db.Tenancies.push({ ...db.Tenancies[0], id: 'T3', unit_id: 'U3', opening_reading_id: 'IN' });
  expect(unitState(db, 'U3', '2026-10')).toBe('todo');
  expect(billsToMake(db, '2026-10', () => 'X')).toEqual({ bills: [], lines: [], errors: [] });
  db.Readings.push(reading('R', 'U3', 1020, '2026-10-31T09:00:00Z', 'regular', '2026-10'));
  expect(generate(db, '2026-10')[0]).toMatchObject({ tenancy_id: 'T3', units: 8 });
});

test('a meter swap left half done, or recorded twice, counts the old meter once', () => {
  const db = building();
  db.Readings.push(reading('OLD', 'U1', 1100, '2026-10-28T01:00:00Z', 'meter_final', ''), reading('R', 'U1', 1150, '2026-10-28T05:00:00Z', 'regular', '2026-10'));
  expect(generate(db, '2026-10')[0].units).toBe(150);
  db.Bills = [];
  db.Readings.push(reading('OLD2', 'U1', 1100, '2026-10-28T02:00:00Z', 'meter_final', ''), reading('NEW', 'U1', 0, '2026-10-28T03:00:00Z', 'meter_start', ''));
  db.Readings.find((r) => r.id === 'R')!.value = 50;
  expect(generate(db, '2026-10')[0].units).toBe(150);
});

test('a skip from before a tenant moved in does not apply to them', () => {
  const db = building();
  skip(db, 1, '2026-10', 'ignored');
  db.Tenancies[0].status = 'Ended';
  expect(unitState(db, 'U1', '2026-10')).toBe('ignored');
  db.Tenancies.push({ ...db.Tenancies[0], id: 'T9', status: 'Active' });
  expect(unitState(db, 'U1', '2026-10')).toBe('todo');
});

test('a bill marked as not sent still counts as owed once a later bill builds on it', () => {
  const db = building();
  read(db, 1, '2026-10', 1100);
  const [oct] = generate(db, '2026-10');
  expect(unsent(db, { ...oct, status: 'Sent' }).status).toBe('Draft');
  sendAll(db);
  read(db, 1, '2026-11', 1200);
  generate(db, '2026-11');
  expect(unsent(db, bill(db, 'T1', '2026-10')).status).toBe('Finalised');
  expect(unsent(building(), { ...oct, kind: 'Final' }).status).toBe('Finalised');
});

test('a bill that never went out can be dropped with its lines', () => {
  let db = building();
  skip(db, 1, '2026-10', 'ignored');
  read(db, 1, '2026-11', 1200);
  generate(db, '2026-11');
  db = dropBill(db, db.Bills[0]).reduce(applyWrite, db);
  expect([db.Bills.length, db.BillLines.length]).toEqual([0, 0]);
  expect(generate(db, '2026-11')[0].extras_total).toBe(8000);
});

test('a number from a replaced meter counts from the new meter, even when the photo came first', () => {
  const db = building();
  const shotAt = '2026-10-29T10:00:00Z';
  expect(readingSlot(db, 'U1', '2026-10', shotAt, 'now')).toMatchObject({ takenAt: shotAt, last: { value: 1000 } });
  db.Readings.push(
    reading('OLD', 'U1', 1050, '2026-10-29T10:01:00Z', 'meter_final', ''),
    reading('NEW', 'U1', 5, '2026-10-29T10:02:00Z', 'meter_start', ''),
  );
  const slot = readingSlot(db, 'U1', '2026-10', shotAt, '2026-10-29T10:03:00Z');
  expect(slot).toMatchObject({ takenAt: '2026-10-29T10:03:00Z', last: { value: 5 } });
  db.Readings.push(reading('R', 'U1', 35, slot.takenAt, 'regular', '2026-10'));
  expect(generate(db, '2026-10')[0].units).toBe(80); // 50 on the old meter, 30 on the new one
  // A plain retake keeps its place.
  expect(readingSlot(db, 'U1', '2026-10', 'later', 'now')).toMatchObject({ takenAt: slot.takenAt, last: { value: 5 } });
});
