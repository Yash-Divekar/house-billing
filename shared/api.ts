// Contract between the web app and the Apps Script backend.
// Every call is a POST with a text/plain JSON body: { action, token?, payload }.
import type { Db, TableName } from './model';

export interface ApiRequests {
  login: { req: { username: string; password: string }; res: { token: string } };
  logout: { req: Record<string, never>; res: { ok: true } };
  /** Whole database. Small enough (9 Units) to load in one go. */
  getAll: { req: Record<string, never>; res: Db };
  /** Insert-or-update rows by key. Idempotent. */
  upsert: { req: { table: TableName; rows: Record<string, unknown>[] }; res: { count: number } };
  remove: { req: { table: TableName; ids: string[] }; res: { count: number } };
  /** Several writes that belong together, checked first and then saved under one lock. Idempotent. */
  commit: { req: { ops: WriteOp[] }; res: { count: number } };
  /** Save a JPEG to Drive under /House/<folder>/, optionally read the meter with AI. */
  uploadPhoto: {
    req: { base64: string; folder: string; fileName: string; readMeter: boolean };
    res: { fileId: string; ai: MeterAiResult | null; aiError: string | null };
  };
  /** Save any file (tenant document) under /House/Tenants/<tenantName>/. */
  uploadDocument: {
    req: { base64: string; mimeType: string; fileName: string; tenantName: string };
    res: { fileId: string; folderId: string };
  };
  /** Get a stored image back as base64 (for photos no longer cached on the phone). */
  getPhoto: { req: { fileId: string }; res: { base64: string; mimeType: string } };
  changePassword: { req: { oldPassword: string; newPassword: string }; res: { ok: true } };
}

export type WriteOp =
  | { kind: 'upsert'; table: TableName; rows: Record<string, unknown>[] }
  | { kind: 'remove'; table: TableName; ids: string[] };

export interface MeterAiResult {
  value: number;
  /** 0..1, as reported by the model. */
  confidence: number;
}

export type Action = keyof ApiRequests;

export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: string; code?: 'AUTH' | 'BAD_REQUEST' | 'SERVER' };
