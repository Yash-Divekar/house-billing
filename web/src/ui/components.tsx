// Shared pieces: page frame, rows, form fields, sheets, toasts.
import type { ComponentChildren } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { sync } from '../api/store';
import { formatInr } from '../domain/messages';
import { Icon, type IconName } from './icons';
import { back as goBack, go } from './router';

export const inr = (n: number) => `${n < 0 ? '−' : ''}₹${formatInr(Math.abs(n))}`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Flat 2" → "F2", for the small square beside a name. */
export function unitCode(name: string): string {
  const number = name.match(/\d+\w?$/)?.[0];
  return number ? `${name[0]}${number}`.toUpperCase().slice(0, 4) : name.slice(0, 2).toUpperCase();
}

// ---------- Page ----------

const NAV: [path: string, icon: IconName, label: string][] = [['/', 'home', 'Home'], ['/bills', 'bills', 'Bills'], ['/flats', 'flats', 'Flats']];

export function Page(p: {
  title: string;
  sub?: ComponentChildren;
  /** Where Back goes when the page was opened directly; omit on Home, Bills and Flats. */
  back?: string;
  /** Hidden on Settings itself. */
  settings?: boolean;
  nav?: '/' | '/bills' | '/flats';
  foot?: ComponentChildren;
  children: ComponentChildren;
}) {
  const s = sync.value;
  return (
    <>
      <header class={`top ${p.back ? 'back' : ''}`}>
        {p.back && <button class="icon" onClick={() => goBack(p.back)} aria-label="Back"><Icon name="back" /></button>}
        <h1>{p.title}{p.sub && <small>{p.sub}</small>}</h1>
        {p.settings !== false && <button class="icon" onClick={() => go('/settings')} aria-label="Settings"><Icon name="settings" /></button>}
      </header>
      <main class="page">
        {s.error && <p class="note" role="status">{s.error}{s.pending ? `. ${plural(s.pending, 'change')} safe on this phone` : ''}</p>}
        {p.children}
      </main>
      {p.foot && <div class="foot">{p.foot}</div>}
      {p.nav && (
        <nav class="nav">
          {NAV.map(([path, icon, label]) => (
            <a href={`#${path}`} class={path === p.nav ? 'on' : ''} aria-current={path === p.nav ? 'page' : undefined}><span><Icon name={icon} />{label}</span></a>
          ))}
        </nav>
      )}
    </>
  );
}

// ---------- Content ----------

export const Code = (p: { children: ComponentChildren; in?: boolean }) => <span class={`code ${p.in ? 'in' : ''}`} aria-hidden="true">{p.children}</span>;

export function Row(p: { left?: ComponentChildren; title: ComponentChildren; sub?: ComponentChildren; right?: ComponentChildren; onClick?: () => void }) {
  const Tag = p.onClick ? 'button' : 'div';
  return (
    <Tag class="row" onClick={p.onClick}>
      {p.left}
      <span class="who"><b>{p.title}</b>{p.sub && <small>{p.sub}</small>}</span>
      {p.right}
    </Tag>
  );
}

export const Line = (p: { label: ComponentChildren; children: ComponentChildren; total?: boolean }) => (
  <div class={`line ${p.total ? 'total' : ''}`}><span class={p.total ? '' : 'soft'}>{p.label}</span><span>{p.children}</span></div>
);

export const Done = (p: { title: string; children?: ComponentChildren }) => (
  <div class="result"><div class="tick"><Icon name="tick" /></div><div><h2>{p.title}</h2>{p.children && <p class="soft">{p.children}</p>}</div></div>
);

export function Button(p: {
  children: ComponentChildren;
  onClick?: () => unknown;
  kind?: 'quiet' | 'text' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button type={p.type ?? 'button'} class={`btn ${p.kind ?? ''} ${busy ? 'busy' : ''}`} disabled={p.disabled || busy}
      onClick={p.onClick && (async () => {
        setBusy(true);
        try {
          await p.onClick!();
        } catch (e) {
          toast(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      })}>
      {p.children}
    </button>
  );
}

/** Deleting takes a second tap within 3 seconds. */
export function DeleteButton(p: { label: string; onClick: () => unknown }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return <Button kind="danger" onClick={() => (armed ? p.onClick() : setArmed(true))}>{armed ? 'Tap again to delete' : p.label}</Button>;
}

// ---------- Form fields ----------

export function Field(p: {
  label: string;
  value: string;
  onInput: (v: string) => void;
  type?: 'text' | 'tel' | 'date' | 'month' | 'password' | 'url';
  placeholder?: string;
  autoComplete?: string;
  autoCapitalize?: 'none' | 'words';
}) {
  return (
    <label class="field">
      <span>{p.label}</span>
      <input {...({ type: p.type ?? 'text' } as Record<string, unknown>)} value={p.value} placeholder={p.placeholder} autoComplete={p.autoComplete ?? 'off'} autoCapitalize={p.autoCapitalize}
        onInput={(e) => p.onInput(e.currentTarget.value)} />
    </label>
  );
}

/** Number field; empty is null. `whole` keeps to full rupees or meter units. */
export function NumField(p: { label: string; value: number | null; onInput: (v: number | null) => void; placeholder?: string; whole?: boolean; negative?: boolean }) {
  const [text, setText] = useState(p.value === null ? '' : String(p.value));
  return (
    <label class="field">
      <span>{p.label}</span>
      <input inputMode={p.negative ? 'text' : p.whole ? 'numeric' : 'decimal'} value={text} placeholder={p.placeholder ?? '0'}
        onInput={(e) => {
          const raw = e.currentTarget.value.replace(p.whole ? /[^\d-]/g : /[^\d.-]/g, '').replace(p.negative ? /(?!^)-/g : /-/g, '');
          setText(raw);
          e.currentTarget.value = raw;
          p.onInput(/\d/.test(raw) && Number.isFinite(Number(raw)) ? Number(raw) : null);
        }} />
    </label>
  );
}

// ---------- Sheet ----------

export function Sheet(p: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current!.showModal(), []);
  return (
    <dialog ref={ref} aria-label={p.title} onClose={p.onClose} onClick={(e) => e.target === ref.current && p.onClose()}>
      <div><h2>{p.title}</h2>{p.children}</div>
    </dialog>
  );
}

// ---------- Toast ----------

const message = signal<{ text: string } | null>(null);
export const toast = (text: string) => {
  message.value = { text };
};

export function Toast() {
  const ref = useRef<HTMLDivElement>(null);
  const m = message.value;
  useEffect(() => {
    if (!m) return;
    // A popover sits above an open sheet.
    ref.current?.showPopover?.();
    const t = setTimeout(() => (message.value = null), 2200);
    return () => clearTimeout(t);
  }, [m]);
  return m && <div ref={ref} class="toast" role="status" {...{ popover: 'manual' }}>{m.text}</div>;
}
