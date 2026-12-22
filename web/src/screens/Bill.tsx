// One Bill in full: meter photos, every amount, corrections and the message.
import { useState } from 'preact/hooks';
import type { WriteOp } from '../../../shared/api';
import type { Bill, BillLine, Reading } from '../../../shared/model';
import { markSent, newLine, openWhatsApp, revisionOps } from '../api/actions';
import { changeLog, commit, db, drop, put } from '../api/store';
import { billLines, billMessage, billsAfterReading, composeBill, isRentOnly, tenantOf, unitOf, withCurrentDues } from '../domain/compose';
import { formatDay, formatMonth } from '../domain/messages';
import { usePhoto } from '../ui/Capture';
import { Button, Field, Line, NumField, Page, Sheet, inr, toast } from '../ui/components';
import { ReadingSheet } from './Flats';

export function BillPage({ id }: { id: string }) {
  const bill = db.value.Bills.find((b) => b.id === id);
  if (!bill) return <Page title="Bill" back="/bills"><p class="empty">This bill no longer exists.</p></Page>;
  // Start the form again when the saved bill changes.
  return <Editor key={`${bill.revision} ${bill.charges_total} ${bill.curr_reading_id}`} bill={bill} />;
}

function Editor({ bill }: { bill: Bill }) {
  const d = db.value;
  const tenancy = d.Tenancies.find((t) => t.id === bill.tenancy_id)!;
  const tenant = tenantOf(d, tenancy)!;
  const savedLines = billLines(d, bill.id);
  const [rent, setRent] = useState<number | null>(bill.rent);
  const [rate, setRate] = useState<number | null>(bill.unit_rate);
  const [lines, setLines] = useState<BillLine[]>(savedLines);
  const [adding, setAdding] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [open, setOpen] = useState<Reading | null>(null);

  const rentOnly = isRentOnly(bill);
  const prev = d.Readings.find((r) => r.id === bill.prev_reading_id);
  const reading = d.Readings.find((r) => r.id === bill.curr_reading_id);
  const [value, setValue] = useState<number | null>(reading?.value ?? null);
  const fixed: Reading | null = reading && value !== null && value !== reading.value
    ? { ...reading, value, edited_by_landlord: reading.ai_value !== null && reading.ai_value !== value } : null;
  // A later bill that already went out from this reading would no longer match it.
  const nextSent = d.Bills.find((b) => b.id !== bill.id && b.prev_reading_id === bill.curr_reading_id && (b.status === 'Sent' || b.revision > 0));

  const dirty = rent !== bill.rent || rate !== bill.unit_rate || (!!reading && value !== reading.value) || JSON.stringify(lines) !== JSON.stringify(savedLines);
  const data = fixed ? { ...d, Readings: d.Readings.map((r) => (r.id === fixed.id ? fixed : r)) } : d;
  const preview = composeBill(data, tenancy, {
    id: bill.id, month: bill.billing_month, kind: bill.kind, currReadingId: bill.curr_reading_id, existing: bill,
    rent: rent ?? 0, unitRate: rate ?? 0, extras: lines.map((l) => l.amount),
  });
  const shown = dirty && preview.ok ? preview.bill : bill.status === 'Sent' ? bill : withCurrentDues(d, bill);
  const wentOut = bill.status === 'Sent' || bill.revision > 0;
  const problem = !dirty ? '' : rent === null ? 'Enter the rent' : !rate ? 'Enter the rate' : value === null ? 'Enter the meter reading' : preview.ok ? '' : preview.error;

  /** Everything the edit touches, saved together: lines, the reading, this Bill and later unsent Bills using the reading. */
  async function persist(billOps: WriteOp[]) {
    // A Final Bill corrected after move-out changes what is refunded from the deposit.
    const settlement = preview.ok && d.Settlements.find((s) => s.final_bill_id === bill.id);
    const diff = preview.ok ? preview.bill.charges_total - bill.charges_total : 0;
    await commit([
      put('Settlements', settlement && diff ? [{ ...settlement, balance_at_exit: settlement.balance_at_exit + diff, refund: settlement.refund - diff, sent_at: '' }] : []),
      drop('BillLines', savedLines.filter((l) => !lines.some((x) => x.id === l.id)).map((l) => l.id)),
      put('BillLines', lines),
      put('Readings', fixed ? [fixed] : []),
      put('Bills', fixed ? billsAfterReading(d, fixed).filter((b) => b.id !== bill.id) : []),
      ...billOps,
    ]);
  }
  async function save() {
    if (!preview.ok) throw new Error(preview.error);
    if (wentOut) return setReason('');
    await persist([put('Bills', [preview.bill])]);
    toast('Saved');
  }
  async function saveCorrection() {
    if (!preview.ok) throw new Error(preview.error);
    const why = reason?.trim() || 'Correction';
    await persist([
      ...(fixed ? [changeLog([{ entity: 'Readings', entity_id: fixed.id, field: 'value', old: String(reading!.value), new: String(fixed.value), reason: why }])] : []),
      ...revisionOps(bill, preview.bill, why),
    ]);
    setReason(null);
    toast('Corrected. Now send it again');
  }

  return (
    <Page title={bill.kind === 'Final' ? 'Final bill' : `${formatMonth(bill.billing_month)}`} back="/bills"
      sub={`${tenant.name}, ${unitOf(d, tenancy)?.name}. ${bill.status === 'Sent' ? `Sent ${formatDay(bill.sent_at)}` : bill.revision ? 'Corrected, not sent' : 'Not sent'}`}
      foot={dirty ? <Button disabled={!!problem} onClick={save}>{problem || (wentOut ? 'Save correction' : 'Save')}</Button> : (
        <Button onClick={() => { openWhatsApp(tenant.whatsapp, billMessage(d, bill)); return markSent(bill); }}>{bill.status === 'Sent' ? 'Send again' : bill.revision ? 'Send corrected bill' : 'Send on WhatsApp'}</Button>
      )}>
      <div class="shots">
        <Shot label="Before" reading={prev} onOpen={setOpen} />
        {!rentOnly && <Shot label="Now" reading={reading} onOpen={setOpen} />}
      </div>
      {rentOnly ? <p class="soft">Rent only. The next reading will cover this month’s electricity.</p> : nextSent ? <p class="soft">The {formatMonth(nextSent.billing_month).split(' ')[0]} bill already went out from this reading, so a mistake here evens out there.</p> : null}
      {!rentOnly && !nextSent && <NumField label="Meter reading" whole value={value} onInput={setValue} />}
      {!rentOnly && <NumField label="Rate ₹ a unit" value={rate} onInput={setRate} />}
      <NumField label="Rent ₹" whole value={rent} onInput={setRent} />
      {lines.map((l) => <div class="field"><span>{l.label}</span><span class="amt" style="margin-left:auto">{inr(l.amount)}</span><button class="chip" aria-label={`Remove ${l.label}`} onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>Remove</button></div>)}
      <div style="padding-top:10px"><Button kind="text" onClick={() => setAdding(true)}>Add a charge or discount</Button></div>

      <div class="open" style="border-radius:14px;margin-top:8px">
        {!rentOnly && <Line label={`Electricity, ${shown.units} × ₹${shown.unit_rate}`}>{inr(shown.electricity)}</Line>}
        <Line label="Rent">{inr(shown.rent)}</Line>
        {shown.extras_total !== 0 && <Line label="Extra">{inr(shown.extras_total)}</Line>}
        {shown.previous_dues !== 0 && <Line label={shown.previous_dues > 0 ? 'Previous dues' : 'Paid in advance'}>{inr(shown.previous_dues)}</Line>}
        <Line label="To pay" total>{inr(Math.max(shown.total_payable, 0))}</Line>
      </div>
      {!dirty && <><h2 class="head">Message</h2><div class="msg">{billMessage(d, bill)}</div></>}

      {adding && <AddLine title="Add a charge" labelHint="Plumber" negative onClose={() => setAdding(false)} onAdd={(label, amount) => setLines([...lines, newLine(bill.id, label, amount)])} />}
      {reason !== null && (
        <Sheet title="Correct this bill" onClose={() => setReason(null)}>
          <p class="soft">The tenant already has the old one. The new message says it was corrected.</p>
          <Field label="Reason" value={reason} onInput={setReason} placeholder="Wrong reading" />
          <div class="pair" style="margin-top:14px"><Button kind="quiet" onClick={() => setReason(null)}>Cancel</Button><Button onClick={saveCorrection}>Save</Button></div>
        </Sheet>
      )}
      {open && <ReadingSheet reading={open} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function Shot({ label, reading, onOpen }: { label: string; reading: Reading | undefined; onOpen: (r: Reading) => void }) {
  const photo = usePhoto(reading);
  if (!reading) return null;
  return (
    <figure>
      <button aria-label={`Reading ${reading.value}`} onClick={() => onOpen(reading)}>{photo ? <img src={photo} alt="Meter" /> : 'No photo'}</button>
      <figcaption>{label} {reading.value}</figcaption>
    </figure>
  );
}

/** Name and amount of an Extra Charge or a Deduction. */
export function AddLine(p: { title: string; labelHint: string; negative?: boolean; onAdd: (label: string, amount: number) => void; onClose: () => void }) {
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  return (
    <Sheet title={p.title} onClose={p.onClose}>
      <Field label="For" value={label} onInput={setLabel} placeholder={p.labelHint} />
      <NumField label="Amount ₹" whole negative={p.negative} value={amount} onInput={setAmount} />
      {p.negative && <p class="soft" style="padding-top:10px">Use a minus for a discount.</p>}
      <div class="pair" style="margin-top:14px">
        <Button kind="quiet" onClick={p.onClose}>Cancel</Button>
        <Button disabled={!label.trim() || !amount} onClick={() => { p.onAdd(label.trim(), amount!); p.onClose(); }}>Add</Button>
      </div>
    </Sheet>
  );
}
