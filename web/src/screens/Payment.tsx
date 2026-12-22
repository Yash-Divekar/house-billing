import { useState } from 'preact/hooks';
import type { Payment, PaymentMethod, Tenancy } from '../../../shared/model';
import { openWhatsApp } from '../api/actions';
import { db, uid, write } from '../api/store';
import { localDate } from '../domain/billing';
import { owedNow, paymentReceivedMessage, tenantOf } from '../domain/compose';
import { formatInr } from '../domain/messages';
import { Button, Done, Field, Sheet, inr } from '../ui/components';

/** Record a Payment, then offer to say thanks. */
export function PaymentSheet({ tenancy, onClose }: { tenancy: Tenancy; onClose: () => void }) {
  const d = db.value;
  const tenant = tenantOf(d, tenancy)!;
  const owes = owedNow(d, tenancy);
  const first = tenant.name.split(' ')[0];
  const [amount, setAmount] = useState(Math.max(owes, 0));
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [date, setDate] = useState(localDate());
  const [saved, setSaved] = useState<Payment | null>(null);

  if (saved) {
    return (
      <Sheet title={`${tenant.name} paid`} onClose={onClose}>
        <div style="height:14px" />
        <Done title={`${inr(saved.amount)} received`}>{owes > 0 ? `${first} still owes ${inr(owes)}` : `${first} is all paid up`}</Done>
        <div class="pair">
          <Button kind="quiet" onClick={() => { openWhatsApp(tenant.whatsapp, paymentReceivedMessage(d, tenancy, saved.amount, saved.date)); onClose(); }}>Say thanks</Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title={`${tenant.name} paid`} onClose={onClose}>
      <div class="stack">
        <label class="money">₹<input aria-label="Amount in rupees" inputMode="numeric" value={amount ? formatInr(amount) : ''}
          onInput={(e) => {
            const n = Number(e.currentTarget.value.replace(/\D/g, '').slice(0, 9));
            setAmount(n);
            e.currentTarget.value = n ? formatInr(n) : '';
          }} /></label>
        <div class="pair">
          {(['UPI', 'Cash'] as const).map((m) => <button class={`choice ${m === method ? 'on' : ''}`} aria-pressed={m === method} onClick={() => setMethod(m)}><b>{m}</b></button>)}
        </div>
        <Field label="Date" type="date" value={date} onInput={setDate} />
        <div class="pair" style="margin-top:6px">
          <Button kind="quiet" onClick={onClose}>Cancel</Button>
          <Button disabled={!amount || !date} onClick={async () => {
            const payment: Payment = { id: uid(), tenancy_id: tenancy.id, amount, date, method, note: '' };
            await write('Payments', [payment]);
            setSaved(payment);
          }}>Save</Button>
        </div>
      </div>
    </Sheet>
  );
}
