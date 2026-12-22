// Meter readings being captured but not confirmed yet. Kept on the phone, so closing the app mid-Walk loses nothing.
import { signal } from '@preact/signals';
import { del, get, set } from 'idb-keyval';
import type { Id, Month } from '../../../shared/model';
import { setting } from '../domain/compose';
import { base64Of } from '../ui/photo';
import { readingFolder } from './actions';
import { call } from './client';
import { db } from './store';

export interface Shot {
  readingId: Id;
  /** Null when the number is typed without a photo. */
  photo: string | null;
  takenAt: string;
  /** Drive file id once uploaded. */
  fileId: string;
  aiValue: number | null;
  value: number | null;
  /** `reading` = the AI is working, `read` = it answered, `typed` = the Landlord types the number. */
  status: 'reading' | 'read' | 'typed';
  /** Why the AI has no answer. */
  note: string;
}

export const shots = signal<Record<string, Shot>>({});

export const walkKey = (month: Month, unitId: Id) => `${month}:${unitId}`;
export const aiOn = () => setting(db.value, 'ai_reading') !== 'off';

function save(key: string, shot: Shot | undefined) {
  const next = { ...shots.value };
  if (shot) next[key] = shot;
  else delete next[key];
  shots.value = next;
  void set('shots', next);
}

export function patchShot(key: string, patch: Partial<Shot>) {
  const shot = shots.value[key];
  if (shot) save(key, { ...shot, ...patch });
}

export const dropShot = (key: string) => save(key, undefined);

export function typeReading(key: string, readingId: Id, value: number | null) {
  save(key, { readingId, photo: null, takenAt: new Date().toISOString(), fileId: '', aiValue: null, value, status: 'typed', note: '' });
}

export function takeShot(key: string, readingId: Id, photo: string) {
  save(key, { readingId, photo, takenAt: new Date().toISOString(), fileId: '', aiValue: null, value: null, status: aiOn() ? 'reading' : 'typed', note: '' });
  if (aiOn()) void readShot(key);
}

async function readShot(key: string) {
  const { photo, readingId, takenAt } = shots.value[key];
  /** The same photo is still open: not retaken, confirmed or skipped meanwhile. */
  const current = () => (shots.value[key]?.photo === photo ? shots.value[key] : undefined);
  try {
    const res = await call('uploadPhoto', { base64: base64Of(photo!), folder: readingFolder(takenAt), fileName: `${readingId}.jpg`, readMeter: true });
    const shot = current();
    if (!shot) return;
    // Keep a number the Landlord typed while waiting.
    const typed = shot.status === 'typed';
    save(key, {
      ...shot,
      fileId: res.fileId,
      aiValue: res.ai?.value ?? null,
      value: typed ? shot.value : (res.ai?.value ?? null),
      status: typed || !res.ai ? 'typed' : 'read',
      note: res.ai ? '' : (res.aiError ?? 'Couldn’t read this one'),
    });
  } catch (e) {
    const shot = current();
    // Without a file id the photo is queued when the reading is confirmed.
    if (shot) save(key, { ...shot, status: 'typed', note: e instanceof Error ? e.message : 'Upload failed' });
  }
}

export async function loadShots() {
  const saved = Object.entries((await get<Record<string, Shot>>('shots')) ?? {});
  // Only the Walk continues where it stopped; move-in and move-out start over.
  shots.value = Object.fromEntries(saved.filter(([key]) => /^\d{4}-\d{2}:/.test(key)));
  for (const [key, shot] of Object.entries(shots.value)) if (shot.status === 'reading') void readShot(key);
}

export async function clearShots() {
  shots.value = {};
  await del('shots');
}
