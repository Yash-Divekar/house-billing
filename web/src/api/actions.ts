// Use-case level writes shared by several screens.
import type { WriteOp } from '../../../shared/api';
import type { Bill, BillLine, Id, Month, Reading, ReadingKind, Skip, SkipKind } from '../../../shared/model';
import { applyWrite } from '../../../shared/schema';
import { monthOf } from '../domain/billing';
import { activeTenancy, billFor, billLines, billsAfterReading, composeBill, isRentOnly, withCurrentDues } from '../domain/compose';
import { whatsappLink } from '../domain/messages';
import { billsToMake, dropBill, isGenerated, leftovers, skipFor, skipId, unsent } from '../domain/walk';
import { base64Of } from '../ui/photo';
import { changeLog, commit, db, drop, put, queuePhoto, savePhotoLocal, uid, write } from './store';

export interface CapturedReading {
  value: number;
  photo: string | null;
  fileId: string;
  aiValue: number | null;
}

export async function saveReading(p: {
  id: Id;
  unitId: Id;
  kind: ReadingKind;
  captured: CapturedReading;
  billingMonth?: Month;
  takenAt?: string;
  /** Other rows to save together with the Reading. */
  also?: WriteOp[];
}): Promise<Reading> {
  const takenAt = p.takenAt ?? new Date().toISOString();
  // Fixing only the number keeps the photo already on file.
  const kept = p.captured.photo ? undefined : db.value.Readings.find((r) => r.id === p.id);
  const aiValue = p.captured.aiValue ?? kept?.ai_value ?? null;
  const reading: Reading = {
    id: p.id,
    unit_id: p.unitId,
    value: p.captured.value,
    taken_at: takenAt,
    kind: p.kind,
    photo_file_id: p.captured.fileId || (kept?.photo_file_id ?? ''),
    ai_value: aiValue,
    edited_by_landlord: aiValue !== null && aiValue !== p.captured.value,
    billing_month: p.billingMonth ?? '',
  };
  await commit([put('Readings', [reading]), put('Bills', billsAfterReading(db.value, reading)), ...(p.also ?? [])]);
  if (p.captured.photo) {
    await savePhotoLocal(p.id, p.captured.photo);
    if (!p.captured.fileId) await queuePhoto(p.id, base64Of(p.captured.photo), readingFolder(takenAt));
  }
  return reading;
}

export const readingFolder = (iso: string) => `Readings/${monthOf(new Date(iso))}`;

/** Opens WhatsApp with the message typed; the Landlord taps Send there. */
export function openWhatsApp(phone: string, text: string) {
  window.open(whatsappLink(phone, text), '_blank');
}

// ---------- Walk and Bills ----------

const leftoverOps = (month: Month): WriteOp[] => {
  const left = leftovers(db.value, month);
  return [put('Skips', left.ignored), put('Bills', left.unsent)];
};

/** Close earlier months, so nothing is lost when a new one begins. Returns the months that were ignored. */
export async function startMonth(month: Month): Promise<Skip[]> {
  const { ignored } = leftovers(db.value, month);
  await commit(leftoverOps(month));
  return ignored;
}

/** Save a checked reading from the Walk. Once the month's Bills exist, this Unit's Bill follows at once. */
export async function saveWalkReading(p: { month: Month; unitId: Id; id: Id; captured: CapturedReading; takenAt: string }) {
  const d = db.value;
  const tenancy = activeTenancy(d, p.unitId);
  const bill = tenancy && billFor(d, tenancy.id, p.month);
  if (bill && !isRentOnly(bill) && (bill.status === 'Sent' || bill.revision > 0)) throw new Error('This bill was already sent. Open the bill to correct it.');
  const generated = isGenerated(d, p.month);
  const skip = skipFor(d, p.unitId, p.month);
  await saveReading({
    id: p.id, unitId: p.unitId, kind: 'regular', captured: p.captured, billingMonth: p.month, takenAt: p.takenAt,
    also: skip ? [drop('Skips', [skip.id])] : [],
  });
  if (!generated) return;
  const errors = await generateBills(p.month);
  if (errors.length) throw new Error(errors.join('. '));
}

/** Change a Bill that hasn't gone out: its rent and Extra Charges. */
export async function editBill(bill: Bill, rent: number, lines: BillLine[]) {
  const d = db.value;
  const res = composeBill(d, d.Tenancies.find((t) => t.id === bill.tenancy_id)!, {
    id: bill.id, month: bill.billing_month, kind: bill.kind, currReadingId: bill.curr_reading_id, existing: bill, rent, extras: lines.map((l) => l.amount),
  });
  if (!res.ok) throw new Error(res.error);
  const gone = billLines(d, bill.id).filter((l) => !lines.some((x) => x.id === l.id));
  await commit([drop('BillLines', gone.map((l) => l.id)), put('BillLines', lines), put('Bills', [res.bill])]);
}

/** Make every Bill that is ready. Returns what couldn't be billed and why. */
export async function generateBills(month: Month): Promise<string[]> {
  const before = leftoverOps(month);
  const made = billsToMake(before.reduce(applyWrite, db.value), month, uid);
  await commit([...before, put('BillLines', made.lines), put('Bills', made.bills)]);
  return made.errors;
}

export async function skipUnit(month: Month, unitId: Id, kind: SkipKind) {
  const d = db.value;
  const tenancy = activeTenancy(d, unitId);
  const bill = tenancy && billFor(d, tenancy.id, month);
  if (bill && (bill.status === 'Sent' || bill.revision > 0)) throw new Error('This bill was already sent');
  const generated = isGenerated(d, month);
  const skip = { id: skipId(unitId, month), unit_id: unitId, tenancy_id: tenancy?.id ?? '', billing_month: month, kind, rent: tenancy?.rent ?? 0 };
  await commit([put('Skips', [skip]), ...(bill ? dropBill(d, bill) : [])]);
  if (generated && kind === 'rent') await generateBills(month);
}

export async function undoSkip(month: Month, unitId: Id) {
  const generated = isGenerated(db.value, month);
  await commit([drop('Skips', [skipId(unitId, month)])]);
  if (generated) await generateBills(month);
}

/** Records the dues and total the message was sent with. */
export async function markSent(bill: Bill) {
  await write('Bills', [{ ...withCurrentDues(db.value, bill), status: 'Sent', sent_at: new Date().toISOString() }]);
}

/** WhatsApp was opened but the message wasn't sent after all. */
export const markUnsent = (bill: Bill) => write('Bills', [unsent(db.value, bill)]);

/** Edits to a Sent Bill: log every changed field and bump the revision (Revised Bill). */
export function revisionOps(before: Bill, after: Bill, reason: string): WriteOp[] {
  const fields = ['rent', 'unit_rate', 'units', 'electricity', 'extras_total', 'charges_total', 'curr_reading_id'] as const;
  const changes = fields
    .filter((f) => String(before[f]) !== String(after[f]))
    .map((f) => ({ entity: 'Bills', entity_id: before.id, field: f, old: String(before[f]), new: String(after[f]), reason }));
  if (!changes.length) return [];
  return [changeLog(changes), put('Bills', [{ ...after, revision: before.revision + 1, status: 'Finalised', sent_at: before.sent_at }])];
}

export const newLine = (billId: Id, label: string, amount: number): BillLine => ({ id: uid(), bill_id: billId, label, amount });
