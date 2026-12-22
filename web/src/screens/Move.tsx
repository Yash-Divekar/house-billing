// Moving in (details → opening reading → welcome) and moving out (final reading → Final Bill and Settlement → messages).
import { useMemo, useState } from 'preact/hooks';
import type { Bill, BillLine, Deduction, Reading, Settlement, Tenancy, Tenant } from '../../../shared/model';
import { type CapturedReading, markSent, newLine, openWhatsApp, saveReading } from '../api/actions';
import { db, put, savePhotoLocal, uid, write } from '../api/store';
import { addMonths, expectedMonthForDate, latestReading, localDate, nextBillingMonth, settlementRefund, usualUnits } from '../domain/billing';
import { balance, billLines, billMessage, composeBill, defaultRate, settlementMessage, tenantOf, unitOf, welcomeMessage } from '../domain/compose';
import { formatMonth, normalisePhone } from '../domain/messages';
import { dropBill, ignoredRent } from '../domain/walk';
import { Capture } from '../ui/Capture';
import { Button, Done, Field, Line, NumField, Page, inr } from '../ui/components';
import { back, go } from '../ui/router';
import { AddLine } from './Bill';
import { Documents } from './Flats';

export function MoveIn({ unitId }: { unitId: string }) {
  const d = db.value;
  const unit = d.Units.find((u) => u.id === unitId);
  const ids = useMemo(() => ({ tenant: uid(), tenancy: uid(), reading: uid() }), []);
  const [step, setStep] = useState<'details' | 'meter' | 'done'>('details');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [moveIn, setMoveIn] = useState(localDate());
  const [rent, setRent] = useState<number | null>(null);
  const [deposit, setDeposit] = useState<number | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const [picked, setPicked] = useState('');
  // Someone who moved in long ago starts from the month being billed now, not from their move-in month.
  const expected = expectedMonthForDate(new Date());
  const first = picked || (moveIn.slice(0, 7) < expected ? expected : moveIn.slice(0, 7));
  const tenancy = d.Tenancies.find((t) => t.id === ids.tenancy);
  if (!unit) return <Page title="Add tenant" back="/flats"><p class="empty">This flat no longer exists.</p></Page>;

  if (step === 'meter') {
    return (
      <Capture unit={unit} shotKey={`in:${ids.reading}`} readingId={ids.reading} title={unit.name} sub={`${name.trim()}’s first reading`}
        last={latestReading(d.Readings, unitId)?.value ?? null} onClose={() => setStep('details')} done={() => setStep('done')}
        save={(captured) => {
          const tenant: Tenant = { id: ids.tenant, name: name.trim(), whatsapp: normalisePhone(phone), documents_folder_id: '', created_at: new Date().toISOString(), archived: false };
          const row: Tenancy = {
            id: ids.tenancy, tenant_id: ids.tenant, unit_id: unitId, move_in_date: moveIn, move_out_date: '', rent: rent!, unit_rate: rate,
            security_deposit: deposit!, opening_balance: opening ?? 0, first_billing_month: first, opening_reading_id: ids.reading, status: 'Active',
          };
          return saveReading({ id: ids.reading, unitId, kind: 'move_in', captured, also: [put('Tenants', [tenant]), put('Tenancies', [row])] });
        }} />
    );
  }
  if (step === 'done' && tenancy) {
    return (
      <Page title={unit.name} foot={<Button onClick={() => go(`/flat/${unitId}`, true)}>Done</Button>}>
        <Done title={`${name.trim()} added`}>First bill: {formatMonth(tenancy.first_billing_month)}</Done>
        <Documents tenantId={ids.tenant} />
        <div class="stack"><Button kind="quiet" onClick={() => openWhatsApp(normalisePhone(phone), welcomeMessage(d, tenancy))}>Send welcome message</Button></div>
      </Page>
    );
  }
  const problem = !name.trim() ? 'Enter a name' : normalisePhone(phone).length < 11 ? 'Enter a WhatsApp number' : rent === null ? 'Enter the rent' : deposit === null ? 'Enter the deposit' : !moveIn ? 'Pick the move-in date' : rate === 0 ? 'The rate can’t be 0' : '';
  return (
    <Page title="Add tenant" sub={unit.name} back={`/flat/${unitId}`} foot={<Button disabled={!!problem} onClick={() => setStep('meter')}>{problem || 'Next: read the meter'}</Button>}>
      <Field label="Name" value={name} onInput={setName} placeholder="Full name" autoCapitalize="words" />
      <Field label="WhatsApp" type="tel" value={phone} onInput={setPhone} placeholder="98765 43210" />
      <NumField label="Rent ₹" whole value={rent} onInput={setRent} />
      <NumField label="Deposit ₹" whole value={deposit} onInput={setDeposit} />
      <NumField label="Rate ₹ a unit" value={rate} onInput={setRate} placeholder={`${defaultRate(d)}, as usual`} />
      <Field label="Moved in" type="date" value={moveIn} onInput={setMoveIn} />
      <h2 class="head">Already living here?</h2>
      <Field label="First month to bill" type="month" value={first} onInput={setPicked} />
      <NumField label="Owes today ₹" whole negative value={opening} onInput={setOpening} />
      <p class="soft" style="padding-top:10px">Use a minus if they paid in advance.</p>
    </Page>
  );
}

export function MoveOut({ id }: { id: string }) {
  const d = db.value;
  const tenancy = d.Tenancies.find((t) => t.id === id);
  const ids = useMemo(() => ({ reading: uid(), bill: uid(), settlement: uid() }), []);
  // Fixed at the start: once the Final Bill is saved, "next month to bill" moves on.
  const [month] = useState(() => (tenancy ? nextBillingMonth(tenancy, d.Bills, d.Skips) : ''));
  const [step, setStep] = useState<'date' | 'meter' | 'settle' | 'done'>('date');
  const [date, setDate] = useState(localDate());
  const [rent, setRent] = useState<number | null>(null);
  // The Final Bill replaces a monthly Bill that never went out, and takes over the charges added to it.
  const [drafts] = useState(() => d.Bills.filter((b) => b.tenancy_id === id && b.kind === 'Regular' && b.status === 'Draft'));
  const [lines, setLines] = useState<BillLine[]>(() => (!tenancy ? [] : [
    ...ignoredRent(d, tenancy, month, ids.bill),
    ...drafts.flatMap((b) => billLines(d, b.id).filter((l) => !l.id.startsWith(`${b.id}:`)).map((l) => newLine(ids.bill, l.label, l.amount))),
  ]));
  // Saved only at the last step: a mistyped final reading must not stay behind and block the meter.
  const [captured, setCaptured] = useState<(CapturedReading & { takenAt: string }) | null>(null);
  const reading: Reading | undefined = captured && tenancy ? {
    id: ids.reading, unit_id: tenancy.unit_id, value: captured.value, taken_at: captured.takenAt, kind: 'move_out', photo_file_id: captured.fileId,
    ai_value: captured.aiValue, edited_by_landlord: false, billing_month: '',
  } : undefined;
  const [deductions, setDeductions] = useState<Deduction[]>([]);
  const [adding, setAdding] = useState<'charge' | 'deduction' | null>(null);
  if (!tenancy || (tenancy.status === 'Ended' && step !== 'done')) return <Page title="Move out" back="/flats"><p class="empty">This tenant has already moved out.</p></Page>;
  const tenant = tenantOf(d, tenancy)!;
  const unit = unitOf(d, tenancy)!;

  if (step === 'date') {
    return (
      <Page title="Move out" sub={`${tenant.name}, ${unit.name}`} back={`/flat/${unit.id}`} foot={<Button disabled={!date} onClick={() => setStep('meter')}>Next: read the meter</Button>}>
        <Field label="Moving out on" type="date" value={date} onInput={setDate} />
        <p class="soft" style="padding-top:12px">You’ll take the final meter reading, set the last rent and see what to refund. Nothing is final until the last step.</p>
      </Page>
    );
  }
  if (step === 'meter') {
    return (
      <Capture unit={unit} shotKey={`out:${ids.reading}`} readingId={ids.reading} title={unit.name} sub={`${tenant.name}’s final reading`}
        last={latestReading(d.Readings, unit.id)?.value ?? null} usual={usualUnits(d.Readings, unit.id)}
        existing={reading} onClose={() => setStep('date')} done={() => setStep('settle')}
        save={async (c) => {
          // Changing only the number keeps the photo already taken.
          setCaptured({ ...(c.photo || !captured ? c : { ...captured, value: c.value }), takenAt: new Date().toISOString() });
          if (c.photo) await savePhotoLocal(ids.reading, c.photo);
        }} />
    );
  }

  const data = reading && step !== 'done' ? { ...d, Readings: [...d.Readings, reading] } : d;
  const res = composeBill(data, tenancy, { id: ids.bill, month, kind: 'Final', currReadingId: ids.reading, rent: rent ?? 0, extras: lines.map((l) => l.amount) });
  const bill: Bill | null = res.ok ? { ...res.bill, status: 'Finalised' } : null;
  // The Final Bill is left out by id so the figure stays right after it has been saved.
  const owes = balance(d, tenancy, ids.bill) + (bill?.charges_total ?? 0);
  const refund = settlementRefund({ deposit: tenancy.security_deposit, balanceAtExit: owes, deductions: deductions.map((x) => x.amount) });

  if (step === 'done') {
    return (
      <Page title={unit.name} foot={<Button onClick={() => go(`/flat/${unit.id}`, true)}>Done</Button>}>
        <Done title={`${tenant.name} moved out`}>{unit.name} is vacant now</Done>
        <div class="stack">
          <Button kind="quiet" onClick={() => {
            const saved = d.Bills.find((b) => b.id === ids.bill)!;
            openWhatsApp(tenant.whatsapp, billMessage(d, saved));
            return markSent(saved);
          }}>Send final bill</Button>
          <Button kind="quiet" onClick={() => {
            const s = d.Settlements.find((x) => x.id === ids.settlement)!;
            openWhatsApp(tenant.whatsapp, settlementMessage(d, tenancy, { balanceAtExit: s.balance_at_exit, deductions, refund: s.refund }));
            return write('Settlements', [{ ...s, sent_at: new Date().toISOString() }]);
          }}>Send settlement</Button>
        </div>
      </Page>
    );
  }

  async function finish() {
    if (!bill || !captured) return;
    const settlement: Settlement = {
      id: ids.settlement, tenancy_id: id, final_bill_id: bill.id, deposit: tenancy!.security_deposit, balance_at_exit: owes,
      deductions_total: deductions.reduce((s, x) => s + x.amount, 0), refund, sent_at: '',
    };
    setStep('done');
    await saveReading({
      id: ids.reading, unitId: unit.id, kind: 'move_out', captured, takenAt: captured.takenAt,
      also: [
        ...drafts.flatMap((b) => dropBill(d, b)),
        put('BillLines', lines), put('Bills', [bill]), put('Settlements', [settlement]), put('Deductions', deductions),
        put('Tenancies', [{ ...tenancy!, status: 'Ended', move_out_date: date }]), put('Tenants', [{ ...tenant, archived: true }]),
      ],
    });
  }
  const removable = (label: string, amount: number, remove: () => void) => (
    <div class="field"><span>{label}</span><span class="amt" style="margin-left:auto">{inr(amount)}</span><button class="chip" aria-label={`Remove ${label}`} onClick={remove}>Remove</button></div>
  );
  return (
    <Page title="Settle up" sub={`${tenant.name}, ${unit.name}`} back={`/flat/${unit.id}`}
      foot={<div class="pair"><Button kind="quiet" onClick={() => setStep('meter')}>Back</Button><Button disabled={rent === null || !bill} onClick={finish}>{rent === null ? 'Enter the rent' : 'Finish move-out'}</Button></div>}>
      {!res.ok && <p class="note" role="alert">{res.error}</p>}
      <h2 class="head" style="padding-top:4px">Final bill, from {formatMonth(month)}</h2>
      <NumField label="Rent for the days stayed ₹" whole value={rent} onInput={setRent} />
      {lines.map((l) => removable(l.label, l.amount, () => setLines(lines.filter((x) => x.id !== l.id))))}
      {deductions.length > 0 && <h2 class="head">Kept from the deposit</h2>}
      {deductions.map((x) => removable(x.label, x.amount, () => setDeductions(deductions.filter((y) => y.id !== x.id))))}
      <div class="pair" style="padding:10px 0"><Button kind="quiet" onClick={() => setAdding('charge')}>Add a charge</Button><Button kind="quiet" onClick={() => setAdding('deduction')}>Keep from deposit</Button></div>
      <p class="soft">Full month’s rent is {inr(tenancy.rent)}. {date < `${addMonths(month, 1)}-01` ? '' : `The last bill was before ${formatMonth(month)}, so count every month since.`}</p>
      {bill && (
        <div class="open" style="border-radius:14px;margin-top:12px">
          <Line label="Deposit">{inr(tenancy.security_deposit)}</Line>
          <Line label={`Electricity, ${bill.units} × ₹${bill.unit_rate}`}>{inr(-bill.electricity)}</Line>
          <Line label="Rent">{inr(-bill.rent)}</Line>
          {lines.map((l) => <Line label={l.label}>{inr(-l.amount)}</Line>)}
          {owes !== bill.charges_total && <Line label={owes > bill.charges_total ? 'Previous dues' : 'Paid in advance'}>{inr(bill.charges_total - owes)}</Line>}
          {deductions.map((x) => <Line label={x.label}>{inr(-x.amount)}</Line>)}
          <Line label={refund >= 0 ? 'Refund to tenant' : 'Tenant still owes'} total>{inr(Math.abs(refund))}</Line>
        </div>
      )}
      {adding && <AddLine title={adding === 'charge' ? 'Add a charge' : 'Keep from the deposit'} labelHint={adding === 'charge' ? 'Plumber' : 'Paint'} negative={adding === 'charge'} onClose={() => setAdding(null)}
        onAdd={(label, amount) => (adding === 'charge' ? setLines([...lines, newLine(ids.bill, label, amount)]) : setDeductions([...deductions, { id: uid(), settlement_id: ids.settlement, label, amount }]))} />}
    </Page>
  );
}
