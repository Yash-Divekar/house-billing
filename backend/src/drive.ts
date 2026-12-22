// Photos and documents in Google Drive, all kept under the "House" root folder.
import type { ApiRequests } from '../../shared/api';
import { ApiError, requireProp } from './errors';
import { readMeter } from './gemini';

type Folder = GoogleAppsScript.Drive.Folder;
const MAX_BYTES = 10 * 1024 * 1024;

export function safeName(name: string): string {
  const cleaned = String(name)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, 100);
  if (!cleaned || cleaned === '.' || cleaned === '..') throw new ApiError('BAD_REQUEST', `Invalid name "${name}"`);
  return cleaned;
}

/** Strip an optional `data:...;base64,` prefix. */
export function stripDataUrl(base64: string): string {
  return String(base64).replace(/^data:[^;]*;base64,/, '');
}

function rootFolder(): Folder {
  return DriveApp.getFolderById(requireProp('DRIVE_ROOT_FOLDER_ID'));
}

/** Get or create a nested folder like "Readings/2026-11" under the root. */
export function folderAt(path: string): Folder {
  let folder = rootFolder();
  for (const part of String(path).split('/').filter(Boolean)) {
    const name = safeName(part);
    const it = folder.getFoldersByName(name);
    folder = it.hasNext() ? it.next() : folder.createFolder(name);
  }
  return folder;
}

function decode(base64: string): number[] {
  const bytes = Utilities.base64Decode(stripDataUrl(base64));
  if (bytes.length === 0) throw new ApiError('BAD_REQUEST', 'Empty file');
  if (bytes.length > MAX_BYTES) throw new ApiError('BAD_REQUEST', 'File is larger than 10 MB');
  return bytes;
}

/** Save a file, replacing (trashing) any older file with the same name, so retries don't duplicate. */
function saveFile(folder: Folder, bytes: number[], mimeType: string, fileName: string) {
  const name = safeName(fileName);
  const existing = folder.getFilesByName(name);
  while (existing.hasNext()) existing.next().setTrashed(true);
  return folder.createFile(Utilities.newBlob(bytes, mimeType, name));
}

export function uploadPhoto(req: ApiRequests['uploadPhoto']['req']): ApiRequests['uploadPhoto']['res'] {
  const bytes = decode(req.base64);
  const file = saveFile(folderAt(req.folder), bytes, 'image/jpeg', req.fileName);
  let ai = null;
  let aiError = null;
  if (req.readMeter) {
    try {
      ai = readMeter(Utilities.base64Encode(bytes));
    } catch (e) {
      aiError = e instanceof Error ? e.message : String(e);
    }
  }
  return { fileId: file.getId(), ai, aiError };
}

export function uploadDocument(req: ApiRequests['uploadDocument']['req']): ApiRequests['uploadDocument']['res'] {
  const folder = folderAt(`Tenants/${safeName(req.tenantName)}`);
  const file = saveFile(folder, decode(req.base64), req.mimeType || 'application/octet-stream', req.fileName);
  return { fileId: file.getId(), folderId: folder.getId() };
}

function isInsideRoot(file: GoogleAppsScript.Drive.File): boolean {
  const rootId = requireProp('DRIVE_ROOT_FOLDER_ID');
  let frontier: Folder[] = [];
  const parents = file.getParents();
  while (parents.hasNext()) frontier.push(parents.next());
  for (let depth = 0; depth < 10 && frontier.length; depth++) {
    const next: Folder[] = [];
    for (const f of frontier) {
      if (f.getId() === rootId) return true;
      const up = f.getParents();
      while (up.hasNext()) next.push(up.next());
    }
    frontier = next;
  }
  return false;
}

export function getPhoto(fileId: string): ApiRequests['getPhoto']['res'] {
  let file: GoogleAppsScript.Drive.File;
  try {
    file = DriveApp.getFileById(String(fileId));
  } catch {
    throw new ApiError('BAD_REQUEST', 'File not found');
  }
  if (!isInsideRoot(file)) throw new ApiError('BAD_REQUEST', 'File not found');
  const blob = file.getBlob();
  return { base64: Utilities.base64Encode(blob.getBytes()), mimeType: blob.getContentType() || 'image/jpeg' };
}
