// What's next, who still owes, and what happened lately.
import { useState } from 'preact/hooks';
import type { Db, Month, Tenancy } from '../../../shared/model';
import { db } from '../api/store';
import { addMonths, monthOf } from '../domain/billing';
import { activeTenancy, balance, sortedUnits, tenantOf, unitOf } from '../domain/compose';
import { formatDay, formatMonth } from '../domain/messages';
import { leftovers, progress, runMonth, tenanciesIn } from '../domain/walk';
import { Button, Code, Page, Row, inr, plural, unitCode } from '../ui/components';
import { Icon } from '../ui/icons';
import { go } from '../ui/router';
import { PaymentSheet } from './Payment';

interface Job { title: string; text: string; button: string; to: string }

/** The one thing to do next for a month's Bills. */
function nextJob(d: Db, month: Month): Job | null {
  const { phase, read, units, toSend, waiting } = progress(d, month);
  const name = formatMonth(month).split(' ')[0];
  const walk = `/walk/${month}`;
  const { ignored } = leftovers(d, month);
  const late = [...new Set(ignored.map((s) => d.Units.find((u) => u.id === s.unit_id)?.name))].join(', ');
  if (phase === 'start') return { title: `Time for ${name} bills`, text: late ? `${plural(units, 'meter')}. ${late}: earlier unread months go on this bill` : `${plural(units, 'meter')} to read`, button: 'Start', to: walk };
  if (phase === 'continue') return { title: `${name} meters`, text: `${read} of ${units} done`, button: 'Continue', to: walk };
  if (phase === 'send') return { title: `${plural(toSend.length, 'bill')} ready to send`, text: formatMonth(month), button: 'Send', to: `/bills/${month}/send` };
  if (phase === 'later') {
    return { title: `${waiting.map((t) => unitOf(d, t)?.name).join(', ')} still to read`, text: `${waiting.length > 1 ? 'Their' : 'Its'} ${name} bill is waiting`, button: 'Read', to: `${walk}/${waiting[0].unit_id}` };
  }
  return null;
}

export function JobCard({ month, early }: { month: Month; early?: boolean }) {
  const d = db.value;
  let job = nextJob(d, month);
  const next = addMonths(month, 1);
  // Outside the last 3 days, Bills still offers this month's Walk.
  if (!job && early && next <= monthOf(new Date()) && tenanciesIn(d, next).length) {
    job = { title: `${formatMonth(next).split(' ')[0]} isn’t billed yet`, text: 'You can start early if you like', button: 'Start', to: `/walk/${next}` };
  }
  return job && (
    <section class="next"><div><h2>{job.title}</h2><p>{job.text}</p></div><Button onClick={() => go(job.to)}>{job.button}</Button></section>
  );
}

function recent(d: Db): { at: string; title: string; sub: string; amount?: number }[] {
  const nameOf = (id: string) => {
    const t = d.Tenancies.find((x) => x.id === id);
    return (t && tenantOf(d, t)?.name) ?? '';
  };
  const months = new Map<Month, string[]>();
  for (const b of d.Bills) if (b.sent_at && b.kind === 'Regular') months.set(b.billing_month, [...(months.get(b.billing_month) ?? []), b.sent_at]);
  return [
    ...d.Payments.map((p) => ({ at: p.date, title: `${nameOf(p.tenancy_id)} paid`, sub: `${formatDay(p.date)}, ${p.method}`, amount: p.amount })),
    ...[...months].map(([m, sent]) => {
      const at = sent.sort()[sent.length - 1];
      return { at, title: `${formatMonth(m).split(' ')[0]} bills sent`, sub: `${formatDay(at)}, ${plural(sent.length, 'tenant')}` };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);
}

export function Home() {
  const d = db.value;
  const [paying, setPaying] = useState<Tenancy | null>(null);
  const tenancies = sortedUnits(d).flatMap((u) => activeTenancy(d, u.id) ?? []);
  const owing = tenancies.map((t) => ({ t, owes: balance(d, t) })).filter((x) => x.owes > 0);
  const clear = tenancies.length - owing.length;
  const activity = recent(d);
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <Page title="Home" sub={today} nav="/">
      {!d.Units.length ? (
        <section class="next"><div><h2>Add your flats</h2><p>Each flat or shop with its own meter</p></div><Button onClick={() => go('/settings/flats')}>Add</Button></section>
      ) : !tenancies.length ? (
        <section class="next"><div><h2>Add your tenants</h2><p>Pick the flat they live in</p></div><Button onClick={() => go('/flats')}>Flats</Button></section>
      ) : (
        <>
          <JobCard month={runMonth(d, new Date())} />
          <section>
            <div class="split end">
              <div><p class="soft">To collect</p><p class="big">{inr(owing.reduce((s, x) => s + x.owes, 0))}</p></div>
              <p class="soft">{clear} of {tenancies.length} paid up</p>
            </div>
            <div class="steps" aria-hidden="true">{tenancies.map((_, i) => <i class={i < clear ? 'full' : ''} />)}</div>
          </section>
          <div style="margin-top:10px">
            {owing.map(({ t, owes }) => {
              const name = tenantOf(d, t)?.name ?? '';
              const last = d.Payments.filter((p) => p.tenancy_id === t.id).map((p) => p.date).sort().pop();
              return (
                <div class="row">
                  <Code>{unitCode(unitOf(d, t)?.name ?? '')}</Code>
                  <a class="who" href={`#/flat/${t.unit_id}`}><b>{name}</b><small>{last ? `Last paid ${formatDay(last)}` : 'No payment yet'}</small></a>
                  <span class="amt">{inr(owes)}</span>
                  <button class="chip" aria-label={`Got paid by ${name}`} onClick={() => setPaying(t)}>Got paid</button>
                </div>
              );
            })}
            {!owing.length && <p class="empty">Everyone has paid.</p>}
          </div>
        </>
      )}
      {activity.length > 0 && (
        <>
          <h2 class="head">Recent</h2>
          <div>{activity.map((a) => <Row left={<Code in={!!a.amount}><Icon name={a.amount ? 'coin' : 'bills'} /></Code>} title={a.title} sub={a.sub} right={a.amount && <span class="amt paid">+{inr(a.amount)}</span>} />)}</div>
        </>
      )}
      {paying && <PaymentSheet tenancy={paying} onClose={() => setPaying(null)} />}
    </Page>
  );
}
