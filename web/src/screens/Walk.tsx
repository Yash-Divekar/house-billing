// The Walk: meter to meter, then the list that leads to the Bills.
import { useMemo, useState } from 'preact/hooks';
import type { Month, SkipKind, Unit } from '../../../shared/model';
import { generateBills, saveWalkReading, skipUnit, startMonth } from '../api/actions';
import { dropShot, shots, walkKey } from '../api/shots';
import { db, uid } from '../api/store';
import { resolveUnitRate, usualUnits } from '../domain/billing';
import { activeTenancy, defaultRate, sortedUnits, tenantOf, usageHistory } from '../domain/compose';
import { formatMonth } from '../domain/messages';
import { isGenerated, readingSlot, skipFor, tenanciesIn, unitState } from '../domain/walk';
import { Capture } from '../ui/Capture';
import { Button, Code, Row, plural, toast, unitCode } from '../ui/components';
import { Icon } from '../ui/icons';
import { back, go } from '../ui/router';

const WORD = { todo: 'Not read yet', reading: 'Reading the photo', unchecked: 'Needs checking', failed: 'Needs typing', checked: '', later: 'Come back later', rent: 'Rent only', ignored: 'Ignored this month' };

/** With `unitId` it reads just that meter and goes back. */
export function Walk({ month, unitId }: { month: Month; unitId?: string }) {
  const d = db.value;
  const units = sortedUnits(d);
  const look = (u: Unit): keyof typeof WORD => {
    const shot = shots.value[walkKey(month, u.id)];
    return !shot ? unitState(db.value, u.id, month) : shot.status === 'reading' ? 'reading' : shot.status === 'read' ? 'unchecked' : 'failed';
  };
  const isPending = (u: Unit) => ['reading', 'unchecked', 'failed'].includes(look(u));
  /** The next meter to photograph, then any number still to check; null when only the list is left. */
  const nextAfter = (id: string | null) => {
    const from = units.findIndex((u) => u.id === id) + 1;
    const order = [...units.slice(from), ...units.slice(0, from)];
    return (order.find((u) => look(u) === 'todo') ?? order.find((u) => u.id !== id && ['unchecked', 'failed'].includes(look(u))))?.id ?? null;
  };
  const [at, setAt] = useState<string | null>(() => unitId ?? nextAfter(null));
  const newId = useMemo(uid, [at]);
  const unit = units.find((u) => u.id === at);
  const name = formatMonth(month).split(' ')[0];
  const close = () => (unitId ? back('/bills') : back('/'));

  const progress = (
    <div class="bar" aria-hidden="true">{units.map((u) => <i class={`s-${look(u)} ${u.id === at ? 'on' : ''}`} />)}</div>
  );

  if (!unit) {
    const todo = units.filter((u) => look(u) === 'todo');
    const pending = units.filter(isPending);
    const generated = isGenerated(d, month);
    const ready = tenanciesIn(d, month).filter((t) => ['checked', 'rent'].includes(unitState(d, t.unit_id, month))).length;
    return (
      <div class="walk">
        {progress}
        <div class="walk-top">
          <button class="icon" aria-label="Close and continue later" onClick={close}><Icon name="close" /></button>
          <div><b>{name} meters</b><small>{units.filter((u) => look(u) === 'checked').length} of {units.length} read</small></div>
        </div>
        <div class="page">
          {units.map((u) => {
            const t = activeTenancy(d, u.id);
            const { existing, last } = readingSlot(d, u.id, month, '9999', '9999');
            const read = look(u) === 'checked' && existing;
            // From the previous month's reading, so a replaced meter counts both meters.
            const used = read ? usageHistory(d, u.id).find((x) => x.reading === existing)?.units : null;
            return (
              <Row left={<Code>{unitCode(u.name)}</Code>} title={(t && tenantOf(d, t)?.name) ?? 'Vacant'} sub={read ? `${last ? `${last.value} to ` : ''}${existing.value}` : WORD[look(u)]}
                right={used != null && <span class="amt">{used} units</span>} onClick={() => setAt(u.id)} />
            );
          })}
        </div>
        <div class="foot">
          {todo.length || pending.length ? (
            <Button onClick={() => setAt((todo[0] ?? pending.find((u) => look(u) !== 'reading') ?? pending[0]).id)}>{todo.length ? 'Continue' : `Check ${plural(pending.length, 'reading')}`}</Button>
          ) : generated ? (
            <Button onClick={() => go('/bills', true)}>Go to bills</Button>
          ) : (
            <Button disabled={!ready} onClick={async () => {
              const errors = await generateBills(month);
              if (errors.length) toast(errors.join('. '));
              go('/bills', true);
            }}>{ready ? `Generate ${plural(ready, 'bill')}` : 'No bills to make'}</Button>
          )}
        </div>
      </div>
    );
  }

  const tenancy = activeTenancy(d, unit.id);
  const billed = tenancy && tenancy.first_billing_month <= month;
  const key = walkKey(month, unit.id);
  const shot = shots.value[key];
  const slot = readingSlot(d, unit.id, month, shot?.takenAt ?? new Date().toISOString(), new Date().toISOString());

  const move = () => (unitId ? back('/bills') : setAt(nextAfter(unit.id)));
  /** An opened but unchanged number isn't left behind as "needs typing". */
  const leave = () => {
    if (shot && !shot.photo && (shot.value === null || shot.value === slot.existing?.value)) dropShot(key);
  };
  /** The first reading or skip of a month closes the months before it. */
  async function open() {
    const ignored = await startMonth(month);
    if (ignored.length) toast(`Unread before ${name}: ${plural(ignored.length, 'month')} moved to the next bill`);
  }
  async function skip(kind: SkipKind) {
    await open();
    await skipUnit(month, unit!.id, kind);
    dropShot(key);
    move();
  }

  return (
    <Capture
      unit={unit}
      shotKey={key}
      readingId={slot.existing?.id ?? shot?.readingId ?? newId}
      title={unit.name}
      sub={(tenancy && tenantOf(d, tenancy)?.name) ?? 'Vacant'}
      last={slot.last?.value ?? null}
      usual={usualUnits(d.Readings, unit.id, slot.takenAt)}
      // Just after a meter swap the units here are only the new meter's, so no cost is shown.
      rate={billed && slot.last?.kind !== 'meter_start' ?resolveUnitRate({ billOverride: null, tenancyRate: tenancy.unit_rate, defaultRate: defaultRate(d) }) : undefined}
      existing={skipFor(d, unit.id, month) ? undefined : slot.existing}
      save={async (captured) => {
        await open();
        try {
          await saveWalkReading({ month, unitId: unit.id, id: slot.existing?.id ?? shot?.readingId ?? newId, captured, takenAt: slot.takenAt });
        } catch (e) {
          // The confirmed reading stands; don't leave the refused change behind as "needs checking".
          if (slot.existing) dropShot(key);
          throw e;
        }
      }}
      done={move}
      onLater={unitId ? undefined : move}
      onClose={() => { leave(); close(); }}
      progress={progress}
      corner={!unitId && <button class="chip" aria-label="All meters" onClick={() => { leave(); setAt(null); }}>{units.indexOf(unit) + 1} of {units.length} <Icon name="list" /></button>}
      skips={slot.existing ? undefined : [
        { title: 'I’ll come back', text: billed ? 'Everyone else can still be billed' : 'It stays on your list', onClick: () => skip('later') },
        ...(billed ? [{ title: 'Bill rent only', text: 'Electricity goes on the next bill', onClick: () => skip('rent') }] : []),
        { title: 'Ignore this month', text: billed ? 'Rent goes on the next bill too' : 'The next reading covers it', onClick: () => skip('ignored') },
      ]}
    />
  );
}
