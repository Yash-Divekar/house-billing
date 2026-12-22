// Tiny hash router: #/path/param
import { signal } from '@preact/signals';

const read = () => location.hash.replace(/^#/, '') || '/';
export const route = signal(read());
window.addEventListener('hashchange', () => {
  route.value = read();
});

/** `replace` leaves no history entry, so Back doesn't return to a finished step. */
export function go(path: string, replace = false) {
  if (replace) location.replace(`#${path}`);
  else location.hash = path;
}

export function back(fallback = '/') {
  if (history.length > 1) history.back();
  else go(fallback);
}

/** Match "/tenant/:id" against the current route. */
export function match(pattern: string, path = route.value): Record<string, string> | null {
  const p = pattern.split('/');
  const a = path.split('?')[0].split('/');
  if (p.length !== a.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(a[i]);
    else if (p[i] !== a[i]) return null;
  }
  return params;
}
