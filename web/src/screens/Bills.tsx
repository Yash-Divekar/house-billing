// A month's Bills in one table, checked and changed in place, then sent one by one.
import { useState } from 'preact/hooks';
import type { Bill, Db, Month, Tenancy } from '../../../shared/model';
import { editBill, markSent, markUnsent, newLine, openWhatsApp, skipUnit, undoSkip } from '../api/actions';
import { db } from '../api/store';
import { billFor, billLines, billMessage, isRentOnly, sortedUnits, tenantOf, unitOf, withCurrentDues } from '../domain/compose';
import { formatDay, formatInr, formatMonth } from '../domain/messages';
import { isGenerated, runMonth, skipFor, tenanciesIn } from '../domain/walk';
import { Button, Code, Done, Line, Page, Row, inr, plural, toast, unitCode } from '../ui/components';
import { go } from '../ui/router';
import { JobCard } from './Home';

const EXTRA = 'Extra charge';
const tenancyOf = (d: Db, b: Bill) => d.Tenancies.find((t) => t.id === b.tenancy_id)!;

/** A month's Bills in Unit order. */
function monthBills(d: Db, month: Month): Bill[] {
  const order = new Map(sortedUnits(d).map((u, i) => [u.id, i]));
  const at = (b: Bill) => order.get(tenancyOf(d, b).unit_id) ?? 0;
  return d.Bills.filter((b) => b.billing_month === month).sort((a, b) => at(a) - at(b));
}
/** Dues as they were when the message went out, else as of now. */
const current = (d: Db, b: Bill) => (b.status === 'Sent' ? b : withCurrentDues(d, b));

export function Bills({ month: picked }: { month?: Month }) {
  const d = db.value;
  const running = runMonth(d, new Date());
  const month = picked ?? running;
  const generated = isGenerated(d, month);
  const months = [...new Set(d.Bills.map((b) => b.billing_month))].filter((m) => !generated || m !== month).sort().reverse();
  const history = !picked && months.length > 0 && (
    <>
      <h2 class="head">Other months</h2>
      <div>{months.map((m) => {
        const bills = monthBills(d, m);
        return <Row title={formatMonth(m)} sub={plural(bills.length, 'bill')} right={<span class="amt">{inr(bills.reduce((s, b) => s + b.charges_total, 0))}</span>} onClick={() => go(`/bills/${m}`)} />;
      })}</div>
    </>
  );
  if (!generated && !picked) {
    return (
      <Page title="Bills" nav="/bills">
        <JobCard month={month} early />
        {history || <p class="empty">Bills appear here after your first walk.</p>}
      </Page>
    );
  }
  return <MonthTable key={month} month={month} live={month === running} back={picked ? '/bills' : undefined}>{history}</MonthTable>;
}

function MonthTable({ month, live, back, children }: { month: Month; live: boolean; back?: string; children: preact.ComponentChildren }) {
  const d = db.value;
  const [open, setOpen] = useState<string | null>(null);
  const bills = monthBills(d, month);
  const left = bills.filter((b) => b.status !== 'Sent').length;
  const waiting = live ? tenanciesIn(d, month).filter((t) => !billFor(d, t.id, month)) : [];
  const order = sortedUnits(d).map((u) => u.id);
  const rows = [...bills.map((bill) => ({ id: bill.id, t: tenancyOf(d, bill), bill })), ...waiting.map((t) => ({ id: t.id, t, bill: undefined }))]
    .sort((a, b) => order.indexOf(a.t.unit_id) - order.indexOf(b.t.unit_id));
  const sum = (f: (b: Bill) => number) => bills.reduce((s, b) => s + f(b), 0);
  const extras = sum((b) => b.extras_total);

  return (
    <Page title={`${formatMonth(month).split(' ')[0]} bills`} sub={left ? `${left} of ${bills.length} to send` : waiting.length ? `${plural(waiting.length, 'flat')} without a bill` : 'All sent'} back={back} nav="/bills"
      foot={left > 0 && <Button onClick={() => go(`/bills/${month}/send`)}>Send {plural(left, 'bill')}</Button>}>
      {live && !left && <JobCard month={month} early />}
      <div class="split end">
        <div><p class="soft">Billed</p><p class="big">{inr(sum((b) => b.charges_total))}</p></div>
        <p class="right soft">Rent {inr(sum((b) => b.rent))}<br />Electricity {inr(sum((b) => b.electricity))}{extras !== 0 && <><br />Extra {inr(extras)}</>}</p>
      </div>
      <div class="cols label"><span /><span>Tenant</span><span>Electricity</span><span>Rent</span><span>Total</span></div>
      {rows.map(({ id, t, bill }) => {
        const name = tenantOf(d, t)?.name.split(' ')[0];
        const code = <Code>{unitCode(unitOf(d, t)?.name ?? '')}</Code>;
        const partial = t.move_in_date.slice(0, 7) === month && !t.move_in_date.endsWith('-01');
        const status = !bill ? '' : bill.status === 'Sent' ? 'Sent' : bill.revision ? 'Corrected' : bill.kind === 'Final' ? 'Final bill' : partial ? 'Part month' : isRentOnly(bill) ? 'Rent only' : `${bill.units} units`;
        return (
          <>
            <button class="cols" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
              {code}
              <span><b>{name}</b><small class={status === 'Sent' ? 'paid' : status === 'Part month' || status === 'Corrected' ? 'owe' : ''}>{bill ? status : unitOf(d, t)?.name}</small></span>
              {bill ? (
                <><span>{isRentOnly(bill) ? '–' : formatInr(bill.electricity)}</span><span>{formatInr(bill.rent)}</span><strong>{formatInr(bill.charges_total)}</strong></>
              ) : (
                <span class="wide">{skipFor(d, t.unit_id, month)?.kind === 'ignored' ? 'Ignored this month' : 'Waiting for reading'}</span>
              )}
            </button>
            {open === id && <div class="open">{bill ? <BillDetail key={bill.id} bill={bill} live={live} partial={partial} /> : <NoBill tenancy={t} month={month} />}</div>}
          </>
        );
      })}
      {children}
    </Page>
  );
}

function NoBill({ tenancy, month }: { tenancy: Tenancy; month: Month }) {
  const ignored = skipFor(db.value, tenancy.unit_id, month)?.kind === 'ignored';
  return ignored ? (
    <>
      <p class="soft">This month’s rent goes on the next bill, and the next reading covers both months.</p>
      <div class="stack"><Button kind="quiet" onClick={() => undoSkip(month, tenancy.unit_id)}>Bill this month after all</Button></div>
    </>
  ) : (
    <>
      <div class="pair">
        <Button onClick={() => go(`/walk/${month}/${tenancy.unit_id}`)}>Read now</Button>
        <Button kind="quiet" onClick={() => skipUnit(month, tenancy.unit_id, 'rent')}>Bill rent only</Button>
      </div>
      <Button kind="text" onClick={() => skipUnit(month, tenancy.unit_id, 'ignored')}>Ignore this month</Button>
    </>
  );
}

function BillDetail({ bill, live, partial }: { bill: Bill; live: boolean; partial: boolean }) {
  const d = db.value;
  const tenancy = tenancyOf(d, bill);
  const lines = billLines(d, bill.id);
  const extra = lines.find((l) => l.label === EXTRA);
  const reading = (id: string) => d.Readings.find((r) => r.id === id)?.value;
  const { previous_dues: dues, total_payable: total } = current(d, bill);
  const editable = bill.status !== 'Sent' && bill.revision === 0;

  async function change(rent: number, amount: number) {
    const others = lines.filter((l) => l !== extra);
    try {
      await editBill(bill, rent, amount ? [...others, extra ? { ...extra, amount } : newLine(bill.id, EXTRA, amount)] : others);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    }
  }
  const input = (label: string, value: number, save: (n: number) => void) => (
    <label class="line"><span class="soft">{label}</span><input inputMode="numeric" value={value || ''} placeholder="0" onChange={(e) => save(Number(e.currentTarget.value.replace(/\D/g, '')))} /></label>
  );

  return (
    <>
      {partial && editable && <p class="soft">Moved in {formatDay(tenancy.move_in_date)}. Set the rent for the days stayed.</p>}
      {isRentOnly(bill) ? <p class="soft">The next reading will cover this month’s electricity.</p> : <Line label={`${reading(bill.prev_reading_id)} to ${reading(bill.curr_reading_id)}`}>{bill.units} × ₹{bill.unit_rate}</Line>}
      {editable ? input('Rent', bill.rent, (n) => change(n, extra?.amount ?? 0)) : <Line label="Rent">{inr(bill.rent)}</Line>}
      {lines.filter((l) => !editable || l !== extra).map((l) => <Line label={l.label}>{inr(l.amount)}</Line>)}
      {editable && input(EXTRA, extra?.amount ?? 0, (n) => change(bill.rent, n))}
      {dues !== 0 && <Line label={dues > 0 ? 'Previous dues' : 'Paid in advance'}>{inr(dues)}</Line>}
      <Line label="To pay" total>{inr(Math.max(total, 0))}</Line>
      <div class="pair">
        <Button kind="quiet" onClick={() => go(`/bill/${bill.id}`)}>Open bill</Button>
        {bill.status === 'Sent' ? <Button kind="quiet" onClick={() => markUnsent(bill)}>Not sent yet</Button>
          : isRentOnly(bill) && live ? <Button kind="quiet" onClick={() => go(`/walk/${bill.billing_month}/${tenancy.unit_id}`)}>Read meter</Button>
            : null}
      </div>
    </>
  );
}

/** One message at a time: WhatsApp opens with it typed, then the next one is ready here. */
export function SendBills({ month }: { month: Month }) {
  const d = db.value;
  const bills = monthBills(d, month);
  const bill = bills.find((b) => b.status !== 'Sent');
  const title = `${formatMonth(month).split(' ')[0]} bills`;
  if (!bill) {
    return (
      <Page title={title} back="/bills" foot={<Button onClick={() => go('/', true)}>Done</Button>}>
        <Done title={`All ${bills.length} bills sent`}>{inr(bills.reduce((s, b) => s + b.charges_total, 0))} billed</Done>
        {bills.map((b) => {
          const name = tenantOf(d, tenancyOf(d, b))?.name ?? '';
          return <Row left={<Code>{unitCode(unitOf(d, tenancyOf(d, b))?.name ?? '')}</Code>} title={name} sub="Sent" right={<><span class="amt">{inr(b.charges_total)}</span><button class="chip" aria-label={`Mark ${name} as not sent`} onClick={() => markUnsent(b)}>Undo</button></>} />;
        })}
      </Page>
    );
  }
  const tenancy = tenancyOf(d, bill);
  const tenant = tenantOf(d, tenancy)!;
  return (
    <Page title={tenant.name} sub={`${unitOf(d, tenancy)?.name}, bill ${bills.filter((b) => b.status === 'Sent').length + 1} of ${bills.length}`} back="/bills"
      foot={<Button onClick={() => { openWhatsApp(tenant.whatsapp, billMessage(d, bill)); return markSent(bill); }}>Send on WhatsApp</Button>}>
      <p class="big" style="margin-bottom:12px">{inr(Math.max(current(d, bill).total_payable, 0))}</p>
      <div class="msg">{billMessage(d, bill)}</div>
    </Page>
  );
}
