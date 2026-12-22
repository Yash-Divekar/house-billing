// Every Unit at a glance, one Unit's page, and past tenants.
import { useState } from 'preact/hooks';
import type { Payment, Reading, Tenancy, Unit } from '../../../shared/model';
import { openWhatsApp } from '../api/actions';
import { call } from '../api/client';
import { changeLog, commit, db, drop, put, removeRows, write } from '../api/store';
import { addMonths, balanceStatus, landlordOwnUse, latestReading, resolveUnitRate } from '../domain/billing';
import { activeTenancy, balance, defaultRate, owedNow, reminderMessage, settlementMessage, sortedUnits, tenantOf, unitOf, unitReadings, usageHistory } from '../domain/compose';
import { formatDate, formatDay, formatInr, formatMonth, formatPhone, normalisePhone } from '../domain/messages';
import { usePhoto } from '../ui/Capture';
import { Button, Code, DeleteButton, Field, Line, NumField, Page, Row, Sheet, inr, plural, toast, unitCode } from '../ui/components';
import { Icon } from '../ui/icons';
import { fileToBase64 } from '../ui/photo';
import { go } from '../ui/router';
import { PaymentSheet } from './Payment';

// ---------- All flats ----------

export function Flats() {
  const d = db.value;
  const units = sortedUnits(d);
  const active = d.Tenancies.filter((t) => t.status === 'Active');
  const owing = active.filter((t) => balance(d, t) > 0).length;
  const past = d.Tenancies.some((t) => t.status === 'Ended');
  const usage = units.flatMap((u) => usageHistory(d, u.id));
  const lastMonth = usage.map((x) => x.reading.billing_month).sort().pop();
  const count = [owing && `${owing} owing`, active.length - owing && `${active.length - owing} paid`, units.length - active.length && `${units.length - active.length} vacant`].filter(Boolean).join(', ');

  return (
    <Page title="Flats" sub={count} nav="/flats">
      {!units.length && <><p class="empty">Add each flat or shop that has its own meter.</p><Button onClick={() => go('/settings/flats')}>Add flats</Button></>}
      <div class="grid">
        {units.map((u) => {
          const t = activeTenancy(d, u.id);
          const bal = t ? balance(d, t) : 0;
          return (
            <button class={`flat ${!t ? 'vacant' : bal > 0 ? 'owes' : ''}`} onClick={() => go(`/flat/${u.id}`)}>
              <span>{u.name}<i aria-hidden="true" /></span>
              <small>{t ? tenantOf(d, t)?.name : 'Vacant'}</small>
              <strong class={t && bal <= 0 ? 'paid' : ''}>{!t ? 'Add' : bal > 0 ? inr(bal) : bal < 0 ? `+${inr(-bal)}` : 'Paid'}</strong>
            </button>
          );
        })}
      </div>
      {active.length > 0 && (
        <>
          <h2 class="head">Building</h2>
          <div class="info">
            <Line label="Rent each month">{inr(active.reduce((s, t) => s + t.rent, 0))}</Line>
            {lastMonth && <Line label={`Units in ${formatMonth(lastMonth).split(' ')[0]}`}>{formatInr(usage.filter((x) => x.reading.billing_month === lastMonth).reduce((s, x) => s + (x.units ?? 0), 0))}</Line>}
            <Line label="Deposits held">{inr(active.reduce((s, t) => s + t.security_deposit, 0))}</Line>
          </div>
        </>
      )}
      {past && <div class="stack"><Button kind="text" onClick={() => go('/past')}>Past tenants</Button></div>}
    </Page>
  );
}

// ---------- One flat ----------

export function Flat({ id }: { id: string }) {
  const d = db.value;
  const unit = d.Units.find((u) => u.id === id);
  const [tab, setTab] = useState<'Activity' | 'Meter' | 'Details'>('Activity');
  const [sheet, setSheet] = useState<'pay' | 'edit' | null>(null);
  if (!unit) return <Page title="Flat" back="/flats" nav="/flats"><p class="empty">This flat no longer exists.</p></Page>;

  const tenancy = activeTenancy(d, id);
  const past = d.Tenancies.filter((t) => t.unit_id === id && t.status === 'Ended');
  const pastRows = past.length > 0 && <><h2 class="head">Past tenants</h2><PastRows list={past} /></>;

  if (!tenancy) {
    const own = landlordOwnUse(unitReadings(d, id));
    return (
      <Page title={unit.name} sub="Vacant" back="/flats" nav="/flats">
        <Button onClick={() => go(`/movein/${id}`)}>Add tenant</Button>
        <div style="margin-top:8px"><MediaLink unit={unit} /></div>
        <Meter unit={unit} />
        {own > 0 && <div class="info"><Line label="Your own use while vacant">{own} units</Line></div>}
        {pastRows}
      </Page>
    );
  }

  const tenant = tenantOf(d, tenancy)!;
  const bal = balance(d, tenancy);
  const status = balanceStatus(bal);
  return (
    <Page title={unit.name} sub={tenant.name} back="/flats" nav="/flats">
      <div class="split end">
        <div><p class="soft">{{ Unpaid: 'Owes', Credit: 'Paid in advance', Clear: 'Nothing owed' }[status]}</p><p class="big">{inr(Math.abs(bal))}</p></div>
        <div class="chips" style="padding-bottom:4px">
          <a class="chip" href={`tel:+${tenant.whatsapp}`}><Icon name="phone" />Call</a>
          <a class="chip" href={`https://wa.me/${tenant.whatsapp}`} target="_blank" rel="noreferrer"><Icon name="chat" />Chat</a>
        </div>
      </div>
      <div class="pair" style="margin-top:14px">
        <Button onClick={() => setSheet('pay')}>Got paid</Button>
        <Button kind="quiet" disabled={bal <= 0} onClick={() => openWhatsApp(tenant.whatsapp, reminderMessage(d, tenancy))}>Remind</Button>
      </div>
      <div class="tabs" role="tablist">
        {(['Activity', 'Meter', 'Details'] as const).map((t) => <button role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      {tab === 'Activity' && <Activity tenancy={tenancy} />}
      {tab === 'Meter' && <Meter unit={unit} />}
      {tab === 'Details' && (
        <>
          <MediaLink unit={unit} />
          <div class="info">
            <Line label="Tenant">{tenant.name}</Line>
            <Line label="WhatsApp">{formatPhone(tenant.whatsapp)}</Line>
            <Line label="Rent">{inr(tenancy.rent)}</Line>
            <Line label="Electricity rate">₹{resolveUnitRate({ billOverride: null, tenancyRate: tenancy.unit_rate, defaultRate: defaultRate(d) })} a unit</Line>
            <Line label="Deposit held">{inr(tenancy.security_deposit)}</Line>
            <Line label="Moved in">{formatDate(tenancy.move_in_date)}</Line>
            {unit.notes && <Line label="Note">{unit.notes}</Line>}
          </div>
          <Documents tenantId={tenant.id} />
          {pastRows}
          <div class="pair" style="margin-top:16px">
            <Button kind="quiet" onClick={() => setSheet('edit')}>Edit details</Button>
            <Button kind="quiet" onClick={() => go(`/moveout/${tenancy.id}`)}>Move out</Button>
          </div>
        </>
      )}
      {sheet === 'pay' && <PaymentSheet tenancy={tenancy} onClose={() => setSheet(null)} />}
      {sheet === 'edit' && <EditTenancy tenancy={tenancy} onClose={() => setSheet(null)} />}
    </Page>
  );
}

/** Link to the Unit's folder of photos and videos, to send to someone looking for a place. */
function MediaLink({ unit }: { unit: Unit }) {
  const [draft, setDraft] = useState<string | null>(null);
  const url = unit.media_url;
  const value = (draft ?? '').trim();
  const valid = value === '' || (URL.canParse(value) && new URL(value).protocol === 'https:');
  return (
    <>
      <div class="row">
        {url ? <a class="who" href={url} target="_blank" rel="noreferrer"><b>Photos and videos</b><small>Tap to open the folder</small></a>
          : <span class="who"><b>Photos and videos</b><small>Add a Drive link to share with new tenants</small></span>}
        <button class="chip" onClick={() => setDraft(url ?? '')}>{url ? 'Edit' : 'Add link'}</button>
        {url && <button class="chip on" onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast('Couldn’t copy. Press and hold the link instead'))}>Copy link</button>}
      </div>
      {draft !== null && (
        <Sheet title={`${unit.name} photos and videos`} onClose={() => setDraft(null)}>
          <Field label="Link" type="url" value={draft} onInput={setDraft} placeholder="https://drive.google.com/…" autoCapitalize="none" />
          {!valid && <p class="soft" style="padding-top:8px">The link should start with https://</p>}
          <p class="soft" style="padding-top:8px">In Drive, set the folder to “Anyone with the link”, or tenants can’t open it.</p>
          <div class="pair" style="margin-top:14px">
            <Button kind="quiet" onClick={() => setDraft(null)}>Cancel</Button>
            <Button disabled={!valid || value === (url ?? '')} onClick={async () => { await write('Units', [{ ...unit, media_url: value }]); setDraft(null); toast(value ? 'Link saved' : 'Link removed'); }}>Save</Button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Bills and Payments, newest first. */
function Activity({ tenancy }: { tenancy: Tenancy }) {
  const d = db.value;
  const [payment, setPayment] = useState<Payment | null>(null);
  const rows = [
    ...d.Bills.filter((b) => b.tenancy_id === tenancy.id && b.status !== 'Draft').map((b) => ({
      at: b.sent_at || `${addMonths(b.billing_month, 1)}-01`,
      row: <Row left={<Code><Icon name="bills" /></Code>} title={b.kind === 'Final' ? 'Final bill' : `${formatMonth(b.billing_month).split(' ')[0]} bill`}
        sub={b.sent_at ? formatDay(b.sent_at) : 'Not sent'} right={<span class="amt">{inr(b.charges_total)}</span>} onClick={() => go(`/bill/${b.id}`)} />,
    })),
    ...d.Payments.filter((p) => p.tenancy_id === tenancy.id).map((p) => ({
      at: p.date,
      row: <Row left={<Code in><Icon name="coin" /></Code>} title="Paid" sub={`${formatDay(p.date)}, ${p.method}${p.note ? `, ${p.note}` : ''}`}
        right={<span class="amt paid">−{inr(p.amount)}</span>} onClick={() => setPayment(p)} />,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div>
      {rows.map((r) => r.row)}
      {tenancy.opening_balance !== 0 && <Row title={tenancy.opening_balance > 0 ? 'Owed at the start' : 'Paid in advance at the start'} right={<span class="amt">{inr(tenancy.opening_balance)}</span>} />}
      {!rows.length && !tenancy.opening_balance && <p class="empty">Bills and payments will show here.</p>}
      {payment && (
        <Sheet title={`${inr(payment.amount)} paid`} onClose={() => setPayment(null)}>
          <p class="soft">{formatDate(payment.date)}, {payment.method}</p>
          <div class="stack">
            <DeleteButton label="Delete this payment" onClick={async () => {
              await commit([
                changeLog([{ entity: 'Payments', entity_id: payment.id, field: 'deleted', old: `${payment.amount} on ${payment.date}`, new: '', reason: 'Deleted by landlord' }]),
                drop('Payments', [payment.id]),
              ]);
              setPayment(null);
              toast('Payment deleted');
            }} />
            <Button onClick={() => setPayment(null)}>Close</Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

const KIND: Record<Reading['kind'], string> = { regular: '', move_in: 'Moved in', move_out: 'Moved out', meter_final: 'Old meter removed', meter_start: 'New meter' };
const shortMonth = (month: string) => formatMonth(month).slice(0, 3);

function Meter({ unit }: { unit: Unit }) {
  const d = db.value;
  const history = usageHistory(d, unit.id);
  const data = history.filter((x) => x.units !== null).slice(-6);
  const [picked, setPicked] = useState<number | null>(null);
  const [open, setOpen] = useState<Reading | null>(null);
  const on = data[picked ?? data.length - 1];
  const max = Math.max(1, ...data.map((x) => x.units!));
  const tenancy = activeTenancy(d, unit.id);
  const rate = tenancy && resolveUnitRate({ billOverride: null, tenancyRate: tenancy.unit_rate, defaultRate: defaultRate(d) });
  const readings = unitReadings(d, unit.id).reverse();
  if (!readings.length) return <p class="empty">Meter readings will show here.</p>;

  return (
    <>
      {on && (
        <>
          <div class="split end" style="padding-top:14px">
            <div><p class="soft">Units used in {formatMonth(on.reading.billing_month).split(' ')[0]}</p><p class="big" style="font-size:24px">{formatInr(on.units!)}</p></div>
            <p class="right soft">{rate ? `${inr(Math.round(on.units! * rate))} at ₹${rate}` : 'Your own use'}</p>
          </div>
          <div class="chart">
            {data.map((x, i) => (
              <button class={x === on ? 'on' : ''} aria-pressed={x === on} aria-label={`${formatMonth(x.reading.billing_month)}, ${x.units} units`} onClick={() => setPicked(i)}>
                <i style={{ height: `${Math.max(Math.round((x.units! / max) * 96), 2)}px` }} />
              </button>
            ))}
          </div>
          <div class="months" aria-hidden="true">{data.map((x) => <span>{shortMonth(x.reading.billing_month)}</span>)}</div>
        </>
      )}
      <h2 class="head">Readings</h2>
      <div>
        {readings.map((r) => {
          const used = history.find((x) => x.reading === r)?.units;
          return <Row title={String(r.value)} sub={r.kind === 'regular' ? `${formatMonth(r.billing_month).split(' ')[0]}, read ${formatDay(r.taken_at)}` : `${KIND[r.kind]}, ${formatDay(r.taken_at)}`}
            right={used != null && <span class="amt">{used} units</span>} onClick={() => setOpen(r)} />;
        })}
      </div>
      {open && <ReadingSheet reading={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function ReadingSheet({ reading, onClose }: { reading: Reading; onClose: () => void }) {
  const photo = usePhoto(reading);
  // A mistyped meter swap can be taken back while nothing was read after it.
  const swap = reading.kind.startsWith('meter_') && latestReading(db.value.Readings, reading.unit_id)?.id === reading.id;
  return (
    <Sheet title={`Reading ${reading.value}`} onClose={onClose}>
      <p class="soft">{formatDate(reading.taken_at)}{reading.edited_by_landlord ? `. The AI read ${reading.ai_value}, you corrected it` : ''}</p>
      {photo ? <img src={photo} alt="Meter" /> : <p class="empty">{reading.photo_file_id ? 'The photo is in your Drive. It loads when you’re online.' : 'No photo was taken.'}</p>}
      <div class="stack">
        {swap && <DeleteButton label="Delete this reading" onClick={async () => { await removeRows('Readings', [reading.id]); onClose(); }} />}
        <Button kind="quiet" onClick={onClose}>Close</Button>
      </div>
    </Sheet>
  );
}

function EditTenancy({ tenancy, onClose }: { tenancy: Tenancy; onClose: () => void }) {
  const d = db.value;
  const tenant = tenantOf(d, tenancy)!;
  const [name, setName] = useState(tenant.name);
  const [phone, setPhone] = useState(formatPhone(tenant.whatsapp));
  const [rent, setRent] = useState<number | null>(tenancy.rent);
  const [rate, setRate] = useState<number | null>(tenancy.unit_rate);
  const [deposit, setDeposit] = useState<number | null>(tenancy.security_deposit);
  const valid = rent !== null && deposit !== null && rate !== 0 && name.trim() !== '' && normalisePhone(phone).length >= 11;

  async function save() {
    const nextTenant = { ...tenant, name: name.trim(), whatsapp: normalisePhone(phone) };
    const nextTenancy = { ...tenancy, rent: rent!, unit_rate: rate, security_deposit: deposit! };
    const changes = [
      ...(['name', 'whatsapp'] as const).filter((f) => tenant[f] !== nextTenant[f]).map((f) => ({ entity: 'Tenants', entity_id: tenant.id, field: f, old: String(tenant[f]), new: String(nextTenant[f]), reason: 'Edited' })),
      ...(['rent', 'unit_rate', 'security_deposit'] as const).filter((f) => tenancy[f] !== nextTenancy[f]).map((f) => ({ entity: 'Tenancies', entity_id: tenancy.id, field: f, old: String(tenancy[f] ?? ''), new: String(nextTenancy[f] ?? ''), reason: 'Edited' })),
    ];
    if (changes.length) await commit([put('Tenants', [nextTenant]), put('Tenancies', [nextTenancy]), changeLog(changes)]);
    onClose();
    if (changes.length) toast('Saved');
  }
  return (
    <Sheet title="Edit details" onClose={onClose}>
      <Field label="Name" value={name} onInput={setName} autoCapitalize="words" />
      <Field label="WhatsApp" type="tel" value={phone} onInput={setPhone} />
      <NumField label="Rent ₹" whole value={rent} onInput={setRent} />
      <NumField label="Rate ₹ a unit" value={rate} onInput={setRate} placeholder={`${defaultRate(d)}, as usual`} />
      <NumField label="Deposit ₹" whole value={deposit} onInput={setDeposit} />
      <p class="soft" style="padding-top:10px">A new rent starts from the next bill.</p>
      <div class="pair" style="margin-top:14px"><Button kind="quiet" onClick={onClose}>Cancel</Button><Button disabled={!valid} onClick={save}>Save</Button></div>
    </Sheet>
  );
}

/** Optional Tenant Documents, kept in the Landlord's Drive. They never go to the AI. */
export function Documents({ tenantId }: { tenantId: string }) {
  const tenant = db.value.Tenants.find((t) => t.id === tenantId)!;
  const [busy, setBusy] = useState(false);
  async function upload(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    let folderId = tenant.documents_folder_id;
    try {
      for (const file of files) {
        folderId = (await call('uploadDocument', { base64: await fileToBase64(file), mimeType: file.type, fileName: file.name, tenantName: tenant.name })).folderId;
      }
      toast(`${plural(files.length, 'document')} saved`);
    } catch (e) {
      toast(`Upload failed: ${e instanceof Error ? e.message : e}`);
    } finally {
      if (folderId !== tenant.documents_folder_id) await write('Tenants', [{ ...tenant, documents_folder_id: folderId }]);
      setBusy(false);
    }
  }
  return (
    <div class="row">
      {tenant.documents_folder_id ? (
        <a class="who" href={`https://drive.google.com/drive/folders/${tenant.documents_folder_id}`} target="_blank" rel="noreferrer"><b>Documents</b><small>Tap to open the folder</small></a>
      ) : (
        <span class="who"><b>Documents</b><small>ID, agreement. Kept in your Drive</small></span>
      )}
      <label class="chip" style="cursor:pointer">{busy ? 'Saving' : 'Add'}
        <input type="file" multiple hidden disabled={busy} accept="image/*,application/pdf" onChange={(e) => { void upload([...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
      </label>
    </div>
  );
}

// ---------- Past tenants ----------

function PastRows({ list }: { list: Tenancy[] }) {
  const d = db.value;
  return (
    <div>
      {[...list].sort((a, b) => b.move_out_date.localeCompare(a.move_out_date)).map((t) => (
        <Row left={<Code>{unitCode(unitOf(d, t)?.name ?? '')}</Code>} title={tenantOf(d, t)?.name} sub={`${formatDate(t.move_in_date)} to ${formatDate(t.move_out_date)}`} right={owedNow(d, t) > 0 && <span class="amt owe">Owes {inr(owedNow(d, t))}</span>} onClick={() => go(`/past/${t.id}`)} />
      ))}
    </div>
  );
}

export function PastTenants() {
  return <Page title="Past tenants" back="/flats" nav="/flats"><PastRows list={db.value.Tenancies.filter((t) => t.status === 'Ended')} /></Page>;
}

export function PastTenant({ id }: { id: string }) {
  const d = db.value;
  const [paying, setPaying] = useState(false);
  const tenancy = d.Tenancies.find((t) => t.id === id);
  const tenant = tenancy && tenantOf(d, tenancy);
  if (!tenancy || !tenant) return <Page title="Past tenant" back="/past"><p class="empty">Not found.</p></Page>;
  const settlement = d.Settlements.find((s) => s.tenancy_id === id);
  const owes = owedNow(d, tenancy);
  return (
    <Page title={tenant.name} sub={`${unitOf(d, tenancy)?.name}, moved out`} back="/past" nav="/flats">
      <div class="info">
        <Line label="Stayed">{formatDate(tenancy.move_in_date)} to {formatDate(tenancy.move_out_date)}</Line>
        <Line label="WhatsApp">{formatPhone(tenant.whatsapp)}</Line>
        <Line label="Rent">{inr(tenancy.rent)}</Line>
        {settlement && <Line label={settlement.refund >= 0 ? 'Deposit refunded' : 'Owed after the deposit'}>{inr(Math.abs(settlement.refund))}</Line>}
        {settlement && settlement.refund < 0 && <Line label="Still owes">{inr(Math.max(owes, 0))}</Line>}
      </div>
      {owes > 0 && <div class="stack"><Button onClick={() => setPaying(true)}>Got paid</Button></div>}
      {paying && <PaymentSheet tenancy={tenancy} onClose={() => setPaying(false)} />}
      <Documents tenantId={tenant.id} />
      {settlement && (
        <div class="stack"><Button kind="quiet" onClick={() => {
          openWhatsApp(tenant.whatsapp, settlementMessage(d, tenancy, { balanceAtExit: settlement.balance_at_exit, deductions: d.Deductions.filter((x) => x.settlement_id === settlement.id), refund: settlement.refund }));
          return write('Settlements', [{ ...settlement, sent_at: new Date().toISOString() }]);
        }}>{settlement.sent_at ? 'Send settlement again' : 'Send settlement'}</Button></div>
      )}
      <h2 class="head">Activity</h2>
      <Activity tenancy={tenancy} />
    </Page>
  );
}
