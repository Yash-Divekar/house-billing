// Local-first store. The Google Sheet is the master (ADR 0001); this keeps a cached copy on the phone,
// applies writes locally at once, and queues them in an outbox that syncs to the server.
import { signal } from '@preact/signals';
import { delMany, get, set, setMany } from 'idb-keyval';
import type { WriteOp } from '../../../shared/api';
import type { ChangeLogEntry, Db, TableName } from '../../../shared/model';
import { TABLES, applyWrite } from '../../../shared/schema';
import { ApiFailure, call, token } from './client';

type Op =
  | { opId: string; kind: 'commit'; ops: WriteOp[] }
  | { opId: string; kind: 'photo'; readingId: string; base64: string; folder: string; fileName: string };

export function emptyDb(): Db {
  return Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Db;
}

export const uid = () => crypto.randomUUID();

export const db = signal<Db>(emptyDb());
export const loggedIn = signal<boolean>(!!token.get());
export const loaded = signal(false);
export const sync = signal<{ pending: number; busy: boolean; error: string | null; lastSync: string | null }>({
  pending: 0,
  busy: false,
  error: null,
  lastSync: null,
});

let outbox: Op[] = [];
/** Changes made while a reload is on its way; the reloaded copy may not include them yet. */
let duringReload: WriteOp[] | null = null;

async function persist() {
  // One transaction, so the cached data and the queue can never disagree.
  await setMany([['db', db.value], ['outbox', outbox]]);
  sync.value = { ...sync.value, pending: outbox.length };
}

function applyLocal(ops: WriteOp[]) {
  db.value = ops.reduce(applyWrite, db.value);
  duringReload?.push(...ops);
}

async function enqueue(op: Op) {
  if (op.kind === 'commit') applyLocal(op.ops);
  outbox.push(op);
  await persist();
  void flush();
}

export const put = <T extends TableName>(table: T, rows: Db[T][number][]): WriteOp => ({
  kind: 'upsert', table, rows: rows as unknown as Record<string, unknown>[],
});
export const drop = (table: TableName, ids: string[]): WriteOp => ({ kind: 'remove', table, ids });

/** Save changes that belong together: they reach the Sheet in one request, or not at all. */
export function commit(ops: WriteOp[]): Promise<void> {
  const filled = ops.filter((op) => (op.kind === 'upsert' ? op.rows.length : op.ids.length));
  return filled.length ? enqueue({ opId: uid(), kind: 'commit', ops: filled }) : Promise.resolve();
}

export const write = <T extends TableName>(table: T, rows: Db[T][number][]) => commit([put(table, rows)]);
export const removeRows = (table: TableName, ids: string[]) => commit([drop(table, ids)]);

/** Queue a meter photo that couldn't be uploaded during capture. */
export function queuePhoto(readingId: string, base64: string, folder: string) {
  return enqueue({ opId: uid(), kind: 'photo', readingId, base64, folder, fileName: `${readingId}.jpg` });
}

export function changeLog(entries: Omit<ChangeLogEntry, 'id' | 'at'>[]): WriteOp {
  const at = new Date().toISOString();
  return put('ChangeLog', entries.map((e) => ({ ...e, id: uid(), at })));
}

let flushing: Promise<void> | null = null;

export function flush(): Promise<void> {
  if (flushing) return flushing;
  // Clear the guard in .finally (always async) — clearing it inside the async body could run
  // before this assignment when there is nothing to send, leaving the guard stuck forever.
  flushing = (async () => {
    sync.value = { ...sync.value, busy: true };
    try {
      while (outbox.length) {
        const op = outbox[0];
        if (op.kind === 'commit') await call('commit', { ops: op.ops });
        else {
          const res = await call('uploadPhoto', { base64: op.base64, folder: op.folder, fileName: op.fileName, readMeter: false });
          const reading = db.value.Readings.find((r) => r.id === op.readingId);
          if (reading) {
            const ops = [put('Readings', [{ ...reading, photo_file_id: res.fileId }])];
            applyLocal(ops);
            // Last in the queue: a correction already waiting there doesn't know the photo's id yet.
            outbox.push({ opId: uid(), kind: 'commit', ops });
          }
        }
        outbox.shift();
        await persist();
      }
      sync.value = { ...sync.value, error: null, lastSync: new Date().toISOString() };
    } catch (e) {
      handleError(e);
    } finally {
      sync.value = { ...sync.value, busy: false, pending: outbox.length };
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

function handleError(e: unknown) {
  if (e instanceof ApiFailure && e.code === 'AUTH') {
    token.clear();
    loggedIn.value = false;
  }
  const msg = e instanceof Error ? e.message : String(e);
  sync.value = { ...sync.value, error: msg };
}

let reloading: Promise<void> | null = null;

/** Push local changes, then reload everything from the Sheet. */
export function refresh(): Promise<void> {
  reloading ??= reload().finally(() => {
    reloading = null;
  });
  return reloading;
}

async function reload() {
  await flush();
  if (outbox.length || !loggedIn.value) return;
  const missed: WriteOp[] = (duringReload = []);
  try {
    const fresh = await call('getAll', {});
    if (!loggedIn.value) return;
    db.value = missed.reduce(applyWrite, fresh);
    duringReload = null;
    await persist();
    sync.value = { ...sync.value, error: null, lastSync: new Date().toISOString() };
  } catch (e) {
    handleError(e);
  } finally {
    duringReload = null;
  }
}

/** Drop the oldest queued change when it keeps failing (e.g. the Sheet rejected it). */
export async function discardFailedChange() {
  outbox.shift();
  await persist();
  await refresh();
}

export async function init() {
  const [cached, queued] = await Promise.all([get<Db>('db'), get<Op[]>('outbox')]);
  if (cached) db.value = { ...emptyDb(), ...cached };
  outbox = queued ?? [];
  sync.value = { ...sync.value, pending: outbox.length };
  loaded.value = true;
  if (loggedIn.value) void refresh();
  window.addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && loggedIn.value) void refresh();
  });
}

export async function login(username: string, password: string) {
  const res = await call('login', { username, password });
  token.set(res.token);
  loggedIn.value = true;
  await refresh();
}

/** Uploads waiting changes first. Returns false, still logged in, if some are stuck; `force` drops them. */
export async function logout(force = false): Promise<boolean> {
  if (!force) {
    await flush();
    if (outbox.length) return false;
  }
  await call('logout', {}).catch(() => undefined);
  token.clear();
  loggedIn.value = false;
  outbox = [];
  db.value = emptyDb();
  await delMany(['db', 'outbox']);
  return true;
}

// ---------- Photos kept on the phone ----------

export function savePhotoLocal(readingId: string, dataUrl: string) {
  return set(`photo:${readingId}`, dataUrl);
}

export async function loadPhoto(readingId: string, fileId: string): Promise<string | null> {
  const local = await get<string>(`photo:${readingId}`);
  if (local) return local;
  if (!fileId) return null;
  try {
    const res = await call('getPhoto', { fileId });
    const url = `data:${res.mimeType};base64,${res.base64}`;
    await set(`photo:${readingId}`, url);
    return url;
  } catch {
    return null;
  }
}
