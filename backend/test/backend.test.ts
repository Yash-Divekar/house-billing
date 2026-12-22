import { beforeEach, describe, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { buildGeminiRequest, parseGeminiResponse, readMeter } from '../src/gemini';
import { safeName, stripDataUrl } from '../src/drive';
import { handle } from '../src/main';
import { hashPassword, safeEqual } from '../src/auth';
import { TABLES, columns } from '../../shared/schema';

// --- Minimal stubs of the Apps Script globals used by auth + routing -------------------
let store: Map<string, string>;
let cache: Map<string, string>;

function installStubs() {
  store = new Map();
  cache = new Map();
  const g = globalThis as any;
  g.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k: string) => store.get(k) ?? null,
      setProperty: (k: string, v: string) => store.set(k, v),
      deleteProperty: (k: string) => store.delete(k),
      getProperties: () => Object.fromEntries(store),
    }),
  };
  g.CacheService = {
    getScriptCache: () => ({
      get: (k: string) => cache.get(k) ?? null,
      put: (k: string, v: string) => cache.set(k, v),
      remove: (k: string) => cache.delete(k),
    }),
  };
  g.Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (_alg: string, text: string) =>
      Array.from(createHash('sha256').update(text, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
    getUuid: () => randomUUID(),
  };
}

const call = (action: string, payload: object = {}, token?: string) =>
  handle(JSON.stringify({ action, payload, token })) as any;

describe('routing + auth', () => {
  beforeEach(() => {
    installStubs();
    store.set('APP_USERNAME', 'yash');
    store.set('APP_PASSWORD', 'secret123');
  });

  test('bad JSON and unknown action are BAD_REQUEST', () => {
    expect(handle('not json')).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(call('dropTables')).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(call('toString')).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
  });

  test('actions other than login need a token', () => {
    expect(call('getAll')).toMatchObject({ ok: false, code: 'AUTH' });
    expect(call('getAll', {}, 'f'.repeat(64))).toMatchObject({ ok: false, code: 'AUTH' });
  });

  test('first login hashes the plain password and issues a session', () => {
    const res = call('login', { username: 'yash', password: 'secret123' });
    expect(res.ok).toBe(true);
    expect(res.data.token).toMatch(/^[0-9a-f]{64}$/);
    expect(store.has('APP_PASSWORD')).toBe(false);
    expect(store.get('PASSWORD_HASH')).toBe(hashPassword('secret123', store.get('PASSWORD_SALT')!));
    expect(store.has(`session_${res.data.token}`)).toBe(true);

    // Second login works against the stored hash.
    expect(call('login', { username: 'yash', password: 'secret123' }).ok).toBe(true);
    expect(call('login', { username: 'yash', password: 'nope' })).toMatchObject({ ok: false, code: 'AUTH' });
  });

  test('logout ends the session', () => {
    const { token } = call('login', { username: 'yash', password: 'secret123' }).data;
    expect(call('logout', {}, token).ok).toBe(true);
    expect(call('logout', {}, token)).toMatchObject({ ok: false, code: 'AUTH' });
  });

  test('expired sessions are rejected', () => {
    const token = 'a'.repeat(64);
    store.set(`session_${token}`, String(Date.now() - 1));
    expect(call('logout', {}, token)).toMatchObject({ ok: false, code: 'AUTH' });
  });

  test('locks out after 5 failed logins', () => {
    for (let i = 0; i < 5; i++) call('login', { username: 'yash', password: 'wrong' });
    const res = call('login', { username: 'yash', password: 'secret123' });
    expect(res).toMatchObject({ ok: false, code: 'AUTH' });
    expect(res.error).toContain('Too many');
  });

  test('changePassword needs the current password and min length', () => {
    const { token } = call('login', { username: 'yash', password: 'secret123' }).data;
    expect(call('changePassword', { oldPassword: 'x', newPassword: 'newpass1' }, token).code).toBe('AUTH');
    expect(call('changePassword', { oldPassword: 'secret123', newPassword: '123' }, token).code).toBe('BAD_REQUEST');
    expect(call('changePassword', { oldPassword: 'secret123', newPassword: 'newpass1' }, token).ok).toBe(true);
    expect(call('login', { username: 'yash', password: 'newpass1' }).ok).toBe(true);
  });

  test('changing the password logs out other devices but not this one', () => {
    const lost = call('login', { username: 'yash', password: 'secret123' }).data.token;
    const mine = call('login', { username: 'yash', password: 'secret123' }).data.token;
    expect(call('changePassword', { oldPassword: 'secret123', newPassword: 'newpass1' }, mine).ok).toBe(true);
    expect(call('logout', {}, lost)).toMatchObject({ ok: false, code: 'AUTH' });
    expect(call('logout', {}, mine).ok).toBe(true);
  });

  test('upsert rejects unknown tables before touching the Sheet', () => {
    const { token } = call('login', { username: 'yash', password: 'secret123' }).data;
    expect(call('upsert', { table: 'Nope', rows: [] }, token)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
  });
});

describe('Sheet', () => {
  let tabs: Record<string, string[][]>;
  let locks: number;
  let token: string;

  /** Just enough of a spreadsheet: each tab is a grid of text. */
  const tab = (grid: string[][]) => ({
    getDataRange: () => ({ getValues: () => grid.map((r) => [...r]) }),
    getLastColumn: () => grid[0].length,
    getLastRow: () => grid.length,
    deleteRow: (n: number) => grid.splice(n - 1, 1),
    getRange: (row: number, col: number, rows: number, cols: number) => {
      const range = {
        getValues: () => grid.slice(row - 1, row - 1 + rows).map((r) => r.slice(col - 1, col - 1 + cols)),
        setNumberFormat: () => range,
        setValues: (v: string[][]) => {
          v.forEach((line, i) => {
            grid[row - 1 + i] ??= [];
            grid[row - 1 + i].splice(col - 1, line.length, ...line);
          });
          return range;
        },
      };
      return range;
    },
  });

  beforeEach(() => {
    installStubs();
    store.set('APP_USERNAME', 'yash');
    store.set('APP_PASSWORD', 'secret123');
    store.set('SHEET_ID', 'S');
    token = call('login', { username: 'yash', password: 'secret123' }).data.token;
    tabs = Object.fromEntries(TABLES.map((t) => [t, [columns(t)]]));
    locks = 0;
    const g = globalThis as any;
    g.SpreadsheetApp = { openById: () => ({ getSheetByName: (n: string) => tabs[n] && tab(tabs[n]) }) };
    g.LockService = { getScriptLock: () => ({ tryLock: () => ++locks > 0, releaseLock: () => {} }) };
  });

  const unit = (id: string) => ({ id, name: `Flat ${id}`, sort_order: 1, notes: '', media_url: '' });

  test('commit saves several tables under one lock', () => {
    tabs.BillLines.push(['L1', 'B1', 'Plumber', '350']);
    const ops = [
      { kind: 'upsert', table: 'Units', rows: [unit('1'), unit('2')] },
      { kind: 'remove', table: 'BillLines', ids: ['L1'] },
    ];
    expect(call('commit', { ops }, token)).toEqual({ ok: true, data: { count: 3 } });
    expect(call('commit', { ops }, token).ok).toBe(true); // a retry adds nothing
    expect(tabs.Units).toHaveLength(3);
    expect(tabs.BillLines).toHaveLength(1);
    expect(locks).toBe(2);
  });

  test('commit saves nothing if any row is bad', () => {
    const ops = [
      { kind: 'upsert', table: 'Units', rows: [unit('1')] },
      { kind: 'upsert', table: 'Payments', rows: [{ id: 'P1' }] },
    ];
    expect(call('commit', { ops }, token)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(call('commit', { ops: [ops[0], { kind: 'wipe', table: 'Units' }] }, token)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(tabs.Units).toHaveLength(1);
  });

  test('hand-typed amounts: "₹8,000" is read, anything unclear is reported by cell', () => {
    tabs.Payments.push(['P1', 'T1', '₹8,000', '2026-12-01', 'Cash', '']);
    expect(call('getAll', {}, token).data.Payments[0].amount).toBe(8000);
    tabs.Payments.push(['P2', 'T1', '8 thousand', '2026-12-01', 'Cash', '']);
    expect(call('getAll', {}, token).error).toContain('tab "Payments", row 3, column "amount" has "8 thousand"');
    tabs.Payments[2][2] = '';
    expect(call('getAll', {}, token).error).toContain('is empty');
  });
});

describe('gemini parsing', () => {
  const ok = (text: string) => JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] });

  test('reads value and confidence', () => {
    expect(parseGeminiResponse(200, ok('{"value": 4210, "confidence": 0.93}'))).toEqual({ value: 4210, confidence: 0.93 });
  });
  test('floors decimals, clamps confidence, tolerates code fences', () => {
    expect(parseGeminiResponse(200, ok('```json\n{"value": 4210.6, "confidence": 3}\n```'))).toEqual({
      value: 4210,
      confidence: 1,
    });
  });
  test('-1 / missing / garbage means unreadable', () => {
    expect(() => parseGeminiResponse(200, ok('{"value": -1, "confidence": 0}'))).toThrow('could not read');
    expect(() => parseGeminiResponse(200, JSON.stringify({ candidates: [] }))).toThrow('could not read');
    expect(() => parseGeminiResponse(200, ok('four thousand'))).toThrow('could not read');
  });
  test('HTTP errors surface the API message', () => {
    expect(() => parseGeminiResponse(429, JSON.stringify({ error: { message: 'Quota exceeded' } }))).toThrow(
      'Gemini error (HTTP 429): Quota exceeded',
    );
    expect(() => parseGeminiResponse(500, '<html>')).toThrow('unreadable');
  });
  test('request carries the image and a JSON schema', () => {
    const req: any = buildGeminiRequest('AAAA');
    expect(req.contents[0].parts[1].inline_data).toEqual({ mime_type: 'image/jpeg', data: 'AAAA' });
    expect(req.generationConfig.responseMimeType).toBe('application/json');
  });
});

describe('readMeter fallback', () => {
  const gemini = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });
  const quota = { status: 429, body: { error: { message: 'Quota exceeded' } } };
  let calls: { url: string; opts: any }[];

  /** Each fetch takes the next reply; an Error is thrown, as UrlFetchApp does when a host is unreachable. */
  function replies(...queue: (Error | { status: number; body: object })[]) {
    calls = [];
    (globalThis as any).UrlFetchApp = {
      fetch: (url: string, opts: any) => {
        calls.push({ url, opts });
        const r = queue.shift()!;
        if (r instanceof Error) throw r;
        return { getResponseCode: () => r.status, getContentText: () => JSON.stringify(r.body) };
      },
    };
  }

  beforeEach(() => {
    installStubs();
    store.set('GEMINI_API_KEY', 'g-key');
    store.set('GROQ_API_KEY', 'q-key');
  });

  test('stops at the first model that answers', () => {
    replies({ status: 200, body: gemini('{"value": 10, "confidence": 1}') });
    expect(readMeter('AAAA').value).toBe(10);
    expect(calls).toHaveLength(1);
  });
  test('falls through quota and network errors to Groq', () => {
    replies(quota, new Error('Address unavailable'), {
      status: 200,
      body: { choices: [{ message: { content: '{"value": 4210, "confidence": 0.9}' } }] },
    });
    expect(readMeter('AAAA')).toEqual({ value: 4210, confidence: 0.9 });
    expect(calls[0]!.url).toContain('gemini-flash-latest');
    expect(calls[1]!.url).toContain('gemini-3.5-flash-lite');
    expect(calls[2]!.url).toContain('api.groq.com');
    expect(calls[2]!.opts.headers).toEqual({ Authorization: 'Bearer q-key' });
    expect(calls[2]!.opts.payload).toContain('data:image/jpeg;base64,AAAA');
  });
  test('an unreadable photo is not passed to another model', () => {
    replies({ status: 200, body: gemini('{"value": -1, "confidence": 0}') });
    expect(() => readMeter('AAAA')).toThrow('could not read');
    expect(calls).toHaveLength(1);
  });
  test('without a Groq key only Gemini is tried, and the last error surfaces', () => {
    store.delete('GROQ_API_KEY');
    replies(quota, quota);
    expect(() => readMeter('AAAA')).toThrow('Quota exceeded');
    expect(calls).toHaveLength(2);
  });
  test('no keys at all', () => {
    store.clear();
    expect(() => readMeter('AAAA')).toThrow('No AI key set');
  });
});

describe('helpers', () => {
  test('safeName strips path characters and rejects dot names', () => {
    expect(safeName('Flat 2/../x:y')).toBe('Flat 2_.._x_y');
    expect(() => safeName('..')).toThrow();
    expect(() => safeName('   ')).toThrow();
  });
  test('stripDataUrl', () => {
    expect(stripDataUrl('data:image/jpeg;base64,QUJD')).toBe('QUJD');
    expect(stripDataUrl('QUJD')).toBe('QUJD');
  });
  test('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
