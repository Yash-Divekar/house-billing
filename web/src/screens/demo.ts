// Demo data for mock mode: 9 Units, 8 tenants and three billed months, so the next Walk is due.
import type { Db, Payment, Reading, Tenancy, Tenant, Unit } from '../../../shared/model';
import { commit, db as live, emptyDb, put, uid } from '../api/store';
import { addMonths } from '../domain/billing';
import { composeBill } from '../domain/compose';
import { dueMonth } from '../domain/walk';

const PEOPLE: [name: string, rent: number, units: number][] = [
  ['Asha Patil', 8000, 120], ['Rohan Shah', 7500, 100], ['Meera Iyer', 9000, 150], ['Imran Khan', 6500, 95],
  ['Sneha Joshi', 8500, 100], ['Vikram Rao', 7000, 110], ['Priya Nair', 12000, 140], ['Arjun Mehta', 15000, 230],
];
/** What each tenant still owes from the last bill. */
const OWES = [4820, 0, 12150, 0, 9600, 0, 13540, -500];

/** Replaces whatever the demo holds. Never touches a real server: only offered in mock mode. */
export async function seedDemo() {
  localStorage.removeItem('house.mockDb');
  live.value = emptyDb();
  const months = [-3, -2, -1].map((n) => addMonths(dueMonth(new Date()), n));
  const lastDay = (month: string) => {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m, 0, 11).toISOString();
  };
  const units: Unit[] = Array.from({ length: 9 }, (_, i) => ({ id: uid(), name: i < 7 ? `Flat ${i + 1}` : `Shop ${i - 6}`, sort_order: i + 1, notes: '', media_url: '' }));
  const tenants: Tenant[] = PEOPLE.map(([name], i) => ({ id: uid(), name, whatsapp: `9198765432${10 + i}`, documents_folder_id: '', created_at: lastDay(addMonths(months[0], -1)), archived: false }));
  const reading = (i: number, value: number, month: string, kind: Reading['kind']): Reading => ({
    id: uid(), unit_id: units[i].id, value, taken_at: lastDay(month), kind, photo_file_id: '', ai_value: null, edited_by_landlord: false, billing_month: kind === 'regular' ? month : '',
  });
  const opening = units.map((_, i) => reading(i, 3000 + i * 517, addMonths(months[0], -1), 'move_in'));
  const tenancies: Tenancy[] = tenants.map((t, i) => ({
    id: uid(), tenant_id: t.id, unit_id: units[i].id, move_in_date: `202${3 + (i % 3)}-0${(i % 9) + 1}-01`, move_out_date: '',
    rent: PEOPLE[i][1], unit_rate: i === 7 ? 12 : null, security_deposit: 20000,
    opening_balance: 0, first_billing_month: months[0], opening_reading_id: opening[i].id, status: 'Active',
  }));
  const db: Db = { ...emptyDb(), Units: units, Tenants: tenants, Tenancies: tenancies, Readings: opening };

  const value = opening.map((r) => r.value);
  months.forEach((month, n) => {
    units.forEach((_, i) => {
      value[i] += Math.round((PEOPLE[i]?.[2] ?? 10) * [1.12, 0.94, 1][n]);
      const r = reading(i, value[i], month, 'regular');
      db.Readings.push(r);
      if (!tenancies[i]) return;
      const res = composeBill(db, tenancies[i], { id: uid(), month, kind: 'Regular', currReadingId: r.id });
      if (!res.ok) throw new Error(res.error);
      db.Bills.push({ ...res.bill, status: 'Sent', sent_at: lastDay(month) });
      const paid: Payment = {
        id: uid(), tenancy_id: tenancies[i].id, amount: res.bill.total_payable - (n === 2 ? OWES[i] : 0),
        date: `${addMonths(month, 1)}-0${(i % 8) + 2}`, method: i % 3 ? 'UPI' : 'Cash', note: '',
      };
      if (paid.amount > 0) db.Payments.push(paid);
    });
  });
  await commit([
    ...(['Units', 'Tenants', 'Tenancies', 'Readings', 'Bills', 'Payments'] as const).map((t) => put(t, db[t])),
    put('Settings', [{ key: 'landlord_name', value: 'Yash' }, { key: 'upi_id', value: 'yash@upi' }]),
  ]);
}
