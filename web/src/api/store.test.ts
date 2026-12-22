import { beforeEach, expect, mock, test } from 'bun:test';
import type { Payment } from '../../../shared/model';

// Browser pieces the store needs, kept in memory.
const saved = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
  get: async (k: string) => saved.get(k),
  set: async (k: string, v: unknown) => void saved.set(k, v),
  setMany: async (entries: [string, unknown][]) => entries.forEach(([k, v]) => saved.set(k, v)),
  delMany: async (keys: string[]) => keys.forEach((k) => saved.delete(k)),
}));
const local = new Map([['house.apiUrl', 'https://server.test/exec'], ['house.token', 't']]);
(globalThis as any).localStorage = {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => local.set(k, v),
  removeItem: (k: string) => local.delete(k),
};

const store = await import('./store');

let offline = false;
let calls: { action: string; payload: any }[] = [];
/** Runs while the server is preparing its getAll reply. */
let whileLoading: () => Promise<void> = async () => {};
(globalThis as any).fetch = async (_url: string, init: { body: string }) => {
  if (offline) throw new TypeError('offline');
  const { action, payload } = JSON.parse(init.body);
  calls.push({ action, payload });
  let data: unknown = { ok: true };
  if (action === 'uploadPhoto') data = { fileId: 'F1', ai: null, aiError: null };
  if (action === 'getAll') {
    data = store.emptyDb();
    await whileLoading();
  }
  return { ok: true, status: 200, json: async () => ({ ok: true, data }) };
};

const payment = (id: string): Payment => ({ id, tenancy_id: 'T1', amount: 500, date: '2026-12-01', method: 'UPI', note: '' });

beforeEach(async () => {
  offline = false;
  whileLoading = async () => {};
  local.set('house.token', 't');
  store.loggedIn.value = true;
  await store.refresh();
  calls = [];
});

test('a change made while reloading is not overwritten by the older copy', async () => {
  whileLoading = async () => {
    await store.write('Payments', [payment('P1')]);
    await store.flush(); // already uploaded, so no longer in the queue when the reply lands
  };
  await store.refresh();
  expect(store.db.value.Payments.map((p) => p.id)).toEqual(['P1']);
});

test('grouped changes go to the server as one request', async () => {
  await store.commit([store.put('Payments', [payment('P2')]), store.put('Bills', []), store.drop('BillLines', ['L1'])]);
  await store.flush();
  expect(calls.map((c) => c.action)).toEqual(['commit']);
  expect(calls[0].payload.ops.map((o: any) => `${o.kind} ${o.table}`)).toEqual(['upsert Payments', 'remove BillLines']);
});

test('a number corrected offline does not wipe the link to its photo', async () => {
  const reading = { id: 'R1', unit_id: 'U1', value: 10, taken_at: '2026-12-01T00:00:00Z', kind: 'regular' as const, photo_file_id: '', ai_value: null, edited_by_landlord: false, billing_month: '2026-11' };
  offline = true;
  await store.write('Readings', [reading]);
  await store.queuePhoto('R1', 'abc', 'Readings/2026-12');
  await store.write('Readings', [{ ...reading, value: 12 }]);
  await store.flush();
  offline = false;
  await store.flush();
  const last = calls.filter((c) => c.action === 'commit').at(-1)!.payload.ops[0].rows[0];
  expect([last.value, last.photo_file_id]).toEqual([12, 'F1']);
});

test('logout keeps unsent changes unless told to drop them', async () => {
  offline = true;
  await store.write('Payments', [payment('P3')]);
  expect(await store.logout()).toBe(false);
  expect(store.loggedIn.value).toBe(true);
  expect(store.db.value.Payments).toHaveLength(1);

  offline = false;
  expect(await store.logout()).toBe(true);
  expect(calls.map((c) => c.action)).toEqual(['commit', 'logout']);
  expect(store.db.value.Payments).toHaveLength(0);

  store.loggedIn.value = true;
  offline = true;
  await store.write('Payments', [payment('P4')]);
  expect(await store.logout(true)).toBe(true);
  expect(saved.has('outbox')).toBe(false);
});
