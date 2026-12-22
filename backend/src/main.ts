// Apps Script web app entry point. One POST endpoint: { action, token, payload } → ApiResponse.
import type { Action, ApiRequests, ApiResponse, WriteOp } from '../../shared/api';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATES } from '../../shared/defaults';
import type { TableName } from '../../shared/model';
import { TABLES } from '../../shared/schema';
import { changePassword, login, logout, requireSession } from './auth';
import { getPhoto, uploadDocument, uploadPhoto } from './drive';
import { ApiError, props } from './errors';
import { DEFAULT_GEMINI_MODEL } from './gemini';
import { commit, ensureTabs, readAll, readTable, remove, spreadsheet, upsert } from './sheet';

type Handlers = { [A in Action]: (payload: ApiRequests[A]['req'], token: string) => ApiRequests[A]['res'] };

function table(name: unknown): TableName {
  if (!TABLES.includes(name as TableName)) throw new ApiError('BAD_REQUEST', `Unknown table "${String(name)}"`);
  return name as TableName;
}

function array<T>(value: unknown, what: string): T[] {
  if (!Array.isArray(value)) throw new ApiError('BAD_REQUEST', `${what} must be a list`);
  return value as T[];
}

function str(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '') throw new ApiError('BAD_REQUEST', `${what} is required`);
  return value;
}

const handlers: Handlers = {
  login: (p) => login(str(p.username, 'username'), str(p.password, 'password')),
  logout: (_p, token) => logout(token),
  getAll: () => readAll(),
  upsert: (p) => upsert(table(p.table), array(p.rows, 'rows')),
  remove: (p) => remove(table(p.table), array<string>(p.ids, 'ids')),
  commit: (p) =>
    commit(
      array<WriteOp>(p.ops, 'ops').map((op) => {
        if (op?.kind === 'upsert') return { kind: op.kind, table: table(op.table), rows: array(op.rows, 'rows') };
        if (op?.kind === 'remove') return { kind: op.kind, table: table(op.table), ids: array(op.ids, 'ids') };
        throw new ApiError('BAD_REQUEST', 'Unknown write');
      }),
    ),
  uploadPhoto: (p) =>
    uploadPhoto({
      base64: str(p.base64, 'base64'),
      folder: str(p.folder, 'folder'),
      fileName: str(p.fileName, 'fileName'),
      readMeter: p.readMeter === true,
    }),
  uploadDocument: (p) =>
    uploadDocument({
      base64: str(p.base64, 'base64'),
      mimeType: typeof p.mimeType === 'string' ? p.mimeType : '',
      fileName: str(p.fileName, 'fileName'),
      tenantName: str(p.tenantName, 'tenantName'),
    }),
  getPhoto: (p) => getPhoto(str(p.fileId, 'fileId')),
  changePassword: (p, token) => changePassword(str(p.oldPassword, 'oldPassword'), str(p.newPassword, 'newPassword'), token),
};

/** Pure request handling (no ContentService), so it can be tested outside Apps Script. */
export function handle(raw: string): ApiResponse<unknown> {
  try {
    let req: { action?: unknown; token?: unknown; payload?: unknown };
    try {
      req = JSON.parse(raw);
    } catch {
      throw new ApiError('BAD_REQUEST', 'Request body must be JSON');
    }
    const action = req?.action as Action;
    if (typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(handlers, action))
      throw new ApiError('BAD_REQUEST', `Unknown action "${String(req?.action)}"`);
    if (action !== 'login') requireSession(req.token);
    const payload = (req.payload && typeof req.payload === 'object' ? req.payload : {}) as never;
    const data = (handlers[action] as (p: never, t: string) => unknown)(payload, String(req.token ?? ''));
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e.message, code: e.code };
    console.error(e);
    return { ok: false, error: e instanceof Error ? e.message : String(e), code: 'SERVER' };
  }
}

function json(body: unknown): GoogleAppsScript.Content.TextOutput {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
}

export function doPost(e: GoogleAppsScript.Events.DoPost): GoogleAppsScript.Content.TextOutput {
  return json(handle(e?.postData?.contents ?? ''));
}

export function doGet(): GoogleAppsScript.Content.TextOutput {
  return json({ ok: true, data: { service: 'house-billing', time: new Date().toISOString() } });
}

/** Run once from the Apps Script editor. Safe to run again. */
export function setup(): void {
  const p = props();
  if (!p.getProperty('SHEET_ID')) p.setProperty('SHEET_ID', SpreadsheetApp.create('House Billing').getId());
  if (!p.getProperty('DRIVE_ROOT_FOLDER_ID')) p.setProperty('DRIVE_ROOT_FOLDER_ID', DriveApp.createFolder('House').getId());
  if (!p.getProperty('GEMINI_MODEL')) p.setProperty('GEMINI_MODEL', DEFAULT_GEMINI_MODEL);

  const ss = spreadsheet();
  ensureTabs(ss);

  const haveSettings = new Set(readTable('Settings').map((s) => s.key));
  const settings = Object.entries(DEFAULT_SETTINGS)
    .filter(([key]) => !haveSettings.has(key))
    .map(([key, value]) => ({ key, value }));
  if (settings.length) upsert('Settings', settings);

  const haveTemplates = new Set(readTable('Templates').map((t) => t.id));
  const templates = Object.entries(DEFAULT_TEMPLATES)
    .filter(([id]) => !haveTemplates.has(id as never))
    .map(([id, body]) => ({ id, body }));
  if (templates.length) upsert('Templates', templates);

  const missing = ['APP_USERNAME', 'GEMINI_API_KEY'].filter((k) => !p.getProperty(k));
  if (!p.getProperty('APP_PASSWORD') && !p.getProperty('PASSWORD_HASH')) missing.push('APP_PASSWORD');
  console.log(`Sheet: ${ss.getUrl()}`);
  console.log(`Drive folder: https://drive.google.com/drive/folders/${p.getProperty('DRIVE_ROOT_FOLDER_ID')}`);
  if (missing.length) console.log(`Still to set in Script Properties: ${missing.join(', ')}`);
}
