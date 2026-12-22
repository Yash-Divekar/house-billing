// Bill Template rendering, formatting and WhatsApp / UPI links (rule 12).
import type { Month } from '../../../shared/model';

/** Replace `{variable}`; unknown variables stay visible so typos are noticed. */
export function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? vars[key] : match));
}

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export function formatInr(n: number): string {
  return inr.format(n);
}

export function formatMonth(month: Month): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
}

export function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "5 Dec", with the year only when it isn't this one. */
export function formatDay(iso: string): string {
  const text = formatDate(iso);
  return text.endsWith(` ${new Date().getFullYear()}`) ? text.slice(0, -5) : text;
}

/** Digits with country code. Bare 10-digit (or 0-prefixed) numbers are treated as Indian. */
export function normalisePhone(input: string): string {
  let d = input.replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d;
}

/** "919876543210" → "+91 98765 43210" (other countries: just "+digits"). */
export function formatPhone(digits: string): string {
  const d = normalisePhone(digits);
  return d.length === 12 && d.startsWith('91') ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : `+${d}`;
}

export function whatsappLink(phone: string, text: string): string {
  return `https://wa.me/${normalisePhone(phone)}?text=${encodeURIComponent(text)}`;
}

/**
 * https link to the static /pay/ page, which opens the UPI app (WhatsApp won't make upi:// tappable).
 * The UPI ID is built into that page, never taken from the link: anyone can edit a link.
 */
export function payLink(p: { base: string; amount: number; note: string }): string {
  const q = [
    ['am', String(Math.max(0, Math.round(p.amount)))],
    ['tn', p.note],
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `${p.base}?${q}`;
}

export function upiUri(p: { pa: string; pn: string; am: string; tn: string }): string {
  const am = Number(p.am);
  const parts = [
    `pa=${encodeURIComponent(p.pa)}`,
    `pn=${encodeURIComponent(p.pn)}`,
    ...(am > 0 ? [`am=${am.toFixed(2)}`] : []),
    'cu=INR',
    `tn=${encodeURIComponent(p.tn)}`,
  ];
  return `upi://pay?${parts.join('&')}`;
}
