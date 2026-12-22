import { useRef, useState } from 'preact/hooks';
import { DEFAULT_TEMPLATES } from '../../../shared/defaults';
import type { TemplateType, Unit } from '../../../shared/model';
import { apiUrl, call } from '../api/client';
import { aiOn, clearShots } from '../api/shots';
import { db, discardFailedChange, logout, refresh, removeRows, sync, uid, write } from '../api/store';
import { SAMPLE_VARS, activeTenancy, setting, sortedUnits, template, tenantOf } from '../domain/compose';
import { formatDay, renderTemplate } from '../domain/messages';
import { Button, DeleteButton, Field, Page, Row, Sheet, plural, toast } from '../ui/components';
import { Icon } from '../ui/icons';
import { go } from '../ui/router';
import { seedDemo } from './demo';

const FIELDS = {
  default_unit_rate: { title: 'Electricity rate', label: '₹ a unit', hint: '11', help: 'Used for everyone without their own rate. New bills only.' },
  landlord_name: { title: 'Your name', label: 'Name', hint: 'Your name', help: 'Signs every message.' },
  upi_id: { title: 'UPI ID', label: 'UPI ID', hint: 'you@okicici', help: 'Written in every bill, so tenants can pay by hand too.' },
};
type FieldKey = keyof typeof FIELDS;

export function Settings() {
  const d = db.value;
  const s = sync.value;
  const [editing, setEditing] = useState<{ key: FieldKey; value: string } | null>(null);
  const [password, setPassword] = useState<{ old: string; next: string } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const stuck = blocked && s.pending > 0;
  const demo = apiUrl.get() === 'mock';
  const field = (key: FieldKey, shown: string) => <Row title={FIELDS[key].title} sub={shown} onClick={() => setEditing({ key, value: setting(d, key) })} />;
  const saved = s.lastSync && `Saved ${formatDay(s.lastSync)}, ${new Date(s.lastSync).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
  const badRate = editing?.key === 'default_unit_rate' && !(Number(editing.value) > 0);

  return (
    <Page title="Settings" back="/" settings={false}>
      <button class="row" role="switch" aria-checked={aiOn()} onClick={() => write('Settings', [{ key: 'ai_reading', value: aiOn() ? 'off' : 'on' }])}>
        <span class="who"><b>Read meters with AI</b><small>When off, you type each number</small></span><span class="toggle" />
      </button>
      {field('default_unit_rate', `₹${setting(d, 'default_unit_rate')} a unit`)}
      {field('landlord_name', setting(d, 'landlord_name') || 'Not set')}
      {field('upi_id', setting(d, 'upi_id') || 'Not set')}
      {!demo && setting(d, 'upi_id') !== (import.meta.env.VITE_UPI_ID ?? '') && (
        <p class="note" style="margin-top:12px">The pay link sends money to {import.meta.env.VITE_UPI_ID || 'nobody yet'}, not to this UPI ID. To change it, set VITE_UPI_ID in Cloudflare and deploy again.</p>
      )}
      <Row title="Flats and meter order" sub={plural(d.Units.length, 'flat')} onClick={() => go('/settings/flats')} />
      <Row title="WhatsApp messages" sub="Change the wording" onClick={() => go('/settings/messages')} />
      <Row title="Password" sub="Change it" onClick={() => setPassword({ old: '', next: '' })} />
      <Row title={s.error ? 'Not saved to the Sheet' : s.pending ? 'Saving to the Sheet' : 'Google Sheet'} sub={s.pending ? `${plural(s.pending, 'change')} waiting` : saved || 'Not saved yet'}
        right={<button class="chip" onClick={() => refresh()}>{s.busy ? 'Syncing' : 'Sync now'}</button>} />
      {s.error && s.pending > 0 && <DeleteButton label="Delete the change that keeps failing" onClick={discardFailedChange} />}
      <div class="stack">
        {demo && <Button kind="quiet" onClick={async () => { await seedDemo(); toast('Demo data loaded'); }}>Load demo data</Button>}
        <Button kind={stuck ? 'danger' : 'text'} onClick={async () => {
          if (await logout(stuck)) return clearShots();
          setBlocked(true);
          toast('Some changes haven’t reached the Sheet yet');
        }}>{stuck ? `Log out and lose ${plural(s.pending, 'change')}` : 'Log out'}</Button>
      </div>

      {editing && (
        <Sheet title={FIELDS[editing.key].title} onClose={() => setEditing(null)}>
          <Field label={FIELDS[editing.key].label} value={editing.value} placeholder={FIELDS[editing.key].hint} autoCapitalize={editing.key === 'upi_id' ? 'none' : 'words'} onInput={(value) => setEditing({ ...editing, value })} />
          <p class="soft" style="padding-top:10px">{FIELDS[editing.key].help}</p>
          <div class="pair" style="margin-top:14px">
            <Button kind="quiet" onClick={() => setEditing(null)}>Cancel</Button>
            <Button disabled={badRate} onClick={async () => { await write('Settings', [{ key: editing.key, value: editing.value.trim() }]); setEditing(null); toast('Saved'); }}>Save</Button>
          </div>
        </Sheet>
      )}
      {password && (
        <Sheet title="Change password" onClose={() => setPassword(null)}>
          <Field label="Current" type="password" autoComplete="current-password" value={password.old} onInput={(old) => setPassword({ ...password, old })} />
          <Field label="New" type="password" autoComplete="new-password" value={password.next} placeholder="At least 8 characters" onInput={(next) => setPassword({ ...password, next })} />
          <div class="pair" style="margin-top:14px">
            <Button kind="quiet" onClick={() => setPassword(null)}>Cancel</Button>
            <Button disabled={!password.old || password.next.length < 8} onClick={async () => { await call('changePassword', { oldPassword: password.old, newPassword: password.next }); setPassword(null); toast('Password changed'); }}>Save</Button>
          </div>
        </Sheet>
      )}
    </Page>
  );
}

/** Units in Walk order: add, rename, move and delete. */
export function EditFlats() {
  const d = db.value;
  const units = sortedUnits(d);
  const [editing, setEditing] = useState<Unit | null>(null);
  const used = editing && (d.Readings.some((r) => r.unit_id === editing.id) || d.Tenancies.some((t) => t.unit_id === editing.id));
  const isNew = editing && !d.Units.some((u) => u.id === editing.id);

  /** Rewrites the order as 1, 2, 3… so equal numbers can't get stuck. */
  async function move(i: number, by: -1 | 1) {
    const next = [...units];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    await write('Units', next.map((u, n) => ({ ...u, sort_order: n + 1 })).filter((u) => d.Units.find((x) => x.id === u.id)!.sort_order !== u.sort_order));
  }
  return (
    <Page title="Flats and meter order" sub="The walk follows this order" back="/settings" settings={false}
      foot={<Button onClick={() => setEditing({ id: uid(), name: '', sort_order: Math.max(0, ...units.map((u) => u.sort_order)) + 1, notes: '', media_url: '' })}>Add a flat</Button>}>
      {!units.length && <p class="empty">Add each flat or shop that has its own meter.</p>}
      {units.map((u, i) => {
        const t = activeTenancy(d, u.id);
        return (
          <div class="row">
            <button class="who" onClick={() => setEditing(u)}><b>{u.name}</b><small>{(t && tenantOf(d, t)?.name) ?? 'Vacant'}{u.notes ? `, ${u.notes}` : ''}</small></button>
            <button class="icon" aria-label={`Move ${u.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" /></button>
            <button class="icon" aria-label={`Move ${u.name} down`} disabled={i === units.length - 1} onClick={() => move(i, 1)}><Icon name="down" /></button>
          </div>
        );
      })}
      {editing && (
        <Sheet title={isNew ? 'Add a flat' : editing.name || 'Flat'} onClose={() => setEditing(null)}>
          <Field label="Name" value={editing.name} onInput={(name) => setEditing({ ...editing, name })} placeholder="Flat 2" autoCapitalize="words" />
          <Field label="Note" value={editing.notes} onInput={(notes) => setEditing({ ...editing, notes })} placeholder="Meter number, floor" />
          <div class="pair" style="margin-top:14px">
            <Button kind="quiet" onClick={() => setEditing(null)}>Cancel</Button>
            <Button disabled={!editing.name.trim()} onClick={async () => { await write('Units', [{ ...editing, name: editing.name.trim(), notes: editing.notes.trim() }]); setEditing(null); }}>Save</Button>
          </div>
          {!isNew && !used && <DeleteButton label="Delete this flat" onClick={async () => { await removeRows('Units', [editing.id]); setEditing(null); }} />}
        </Sheet>
      )}
    </Page>
  );
}

const LABELS: Record<TemplateType, string> = {
  Bill: 'Bill', RentOnlyBill: 'Rent only', RevisedBill: 'Corrected bill', Reminder: 'Reminder', PaymentReceived: 'Thanks', Welcome: 'Welcome', Settlement: 'Settlement',
};

export function Messages() {
  const [type, setType] = useState<TemplateType>('Bill');
  const [body, setBody] = useState(template(db.value, 'Bill'));
  const box = useRef<HTMLTextAreaElement>(null);
  const dirty = body !== template(db.value, type);
  return (
    <Page title="WhatsApp messages" back="/settings" settings={false}
      foot={<Button disabled={!dirty} onClick={async () => { await write('Templates', [{ id: type, body }]); toast('Message saved'); }}>Save</Button>}>
      <div class="chips scroll">
        {(Object.keys(LABELS) as TemplateType[]).map((t) => (
          <button class={`chip ${t === type ? 'on' : ''}`} aria-pressed={t === type} disabled={dirty && t !== type} onClick={() => { setType(t); setBody(template(db.value, t)); }}>{LABELS[t]}</button>
        ))}
      </div>
      <h2 class="head">Preview</h2>
      <div class="msg">{renderTemplate(body, SAMPLE_VARS)}</div>
      <div class="split" style="padding-top:12px"><h2 class="head" style="padding:0">Wording</h2>
        <span class="chips">
          {dirty && <button class="chip" onClick={() => setBody(template(db.value, type))}>Undo</button>}
          {body !== DEFAULT_TEMPLATES[type] && <button class="chip" onClick={() => setBody(DEFAULT_TEMPLATES[type])}>Use original</button>}
        </span>
      </div>
      <textarea ref={box} style="margin-top:10px" aria-label="Message wording" value={body} onInput={(e) => setBody(e.currentTarget.value)} />
      <h2 class="head">Tap to insert</h2>
      <div class="vars">
        {Object.keys(SAMPLE_VARS).map((k) => (
          <button onClick={() => {
            const at = box.current?.selectionStart ?? body.length;
            setBody(`${body.slice(0, at)}{${k}}${body.slice(at)}`);
          }}>{k.replace(/_/g, ' ')}</button>
        ))}
      </div>
    </Page>
  );
}
