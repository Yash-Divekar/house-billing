// In-browser fake backend for trying the app without Google (server URL = "mock").
// Data lives in localStorage. Login: any username, password "demo".
import type { Action, ApiResponse, WriteOp } from '../../../shared/api';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATES } from '../../../shared/defaults';
import type { Db } from '../../../shared/model';
import { TABLES, applyWrite, validateRow } from '../../../shared/schema';

const KEY = 'house.mockDb';

function load(): Db {
  const raw = localStorage.getItem(KEY);
  const db = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Db;
  if (raw) return { ...db, ...JSON.parse(raw) };
  db.Settings = Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value }));
  db.Templates = Object.entries(DEFAULT_TEMPLATES).map(([id, body]) => ({ id, body })) as Db['Templates'];
  return db;
}

function save(db: Db) {
  localStorage.setItem(KEY, JSON.stringify(db));
}

export async function mockCall(action: Action, payload: any, token: string): Promise<ApiResponse<unknown>> {
  await new Promise((r) => setTimeout(r, 150));
  if (action === 'login') {
    return payload.password === 'demo'
      ? { ok: true, data: { token: 'mock-token' } }
      : { ok: false, error: 'Wrong username or password (mock password is "demo")', code: 'AUTH' };
  }
  if (token !== 'mock-token') return { ok: false, error: 'Please log in', code: 'AUTH' };
  const db = load();
  switch (action) {
    case 'logout':
    case 'changePassword':
      return { ok: true, data: { ok: true } };
    case 'getAll':
      return { ok: true, data: db };
    case 'upsert':
    case 'remove':
    case 'commit': {
      const ops: WriteOp[] = action === 'commit' ? payload.ops : [{ kind: action, ...payload }];
      for (const op of ops) {
        if (op.kind !== 'upsert') continue;
        for (const row of op.rows) {
          const err = validateRow(op.table, row);
          if (err) return { ok: false, error: err, code: 'BAD_REQUEST' };
        }
      }
      save(ops.reduce(applyWrite, db));
      return { ok: true, data: { count: ops.length } };
    }
    case 'uploadPhoto': {
      // The browser check sets house.mockAi to the number the "AI" should read, after house.mockAiMs.
      const value = Number(localStorage.getItem('house.mockAi'));
      await new Promise((r) => setTimeout(r, Number(localStorage.getItem('house.mockAiMs'))));
      const ai = value ? { value, confidence: 1 } : null;
      return { ok: true, data: { fileId: `mock-${payload.fileName}`, ai, aiError: ai ? null : 'The demo has no AI. Type the number.' } };
    }
    case 'uploadDocument':
      return { ok: true, data: { fileId: `mock-${payload.fileName}`, folderId: 'mock-folder' } };
    case 'getPhoto':
      return { ok: false, error: 'No photos in demo mode', code: 'BAD_REQUEST' };
  }
}
