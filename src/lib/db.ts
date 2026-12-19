import { openDB, type IDBPDatabase } from 'idb';
import type { SyncOp } from '../shared/types';

export interface PendingPhotoRecord {
  client_uuid: string;
  job_id: string;
  shift_id?: string;
  kind: 'before' | 'after' | 'scratch' | 'issue' | 'key';
  taken_at: number;
  blob: Blob;
  uploaded?: boolean;
  server_id?: string;
}

let dbPromise: Promise<IDBPDatabase> | null = null;

export function openNightDB(name = 'nightops-db'): Promise<IDBPDatabase> {
  return openDB(name, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('ops')) db.createObjectStore('ops', { keyPath: 'client_uuid' });
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'client_uuid' });
    },
  });
}

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) dbPromise = openNightDB();
  return dbPromise;
}

export async function kvGet<T = unknown>(key: string, dbName?: string): Promise<T | undefined> {
  const db = dbName ? await openNightDB(dbName) : await getDB();
  return (await db.get('kv', key)) as T | undefined;
}

export async function kvSet(key: string, value: unknown, dbName?: string): Promise<void> {
  const db = dbName ? await openNightDB(dbName) : await getDB();
  await db.put('kv', value, key);
}

export async function kvDel(key: string, dbName?: string): Promise<void> {
  const db = dbName ? await openNightDB(dbName) : await getDB();
  await db.delete('kv', key);
}

export async function opsCount(db?: IDBPDatabase): Promise<number> {
  const d = db ?? (await getDB());
  return d.count('ops');
}

export async function getOps(db?: IDBPDatabase): Promise<SyncOp[]> {
  const d = db ?? (await getDB());
  const all = (await d.getAll('ops')) as SyncOp[];
  return all.sort((a, b) => (a.client_ts ?? 0) - (b.client_ts ?? 0));
}

export async function putOp(op: SyncOp, db?: IDBPDatabase): Promise<void> {
  const d = db ?? (await getDB());
  await d.put('ops', op);
}

export async function deleteOps(ids: string[], db?: IDBPDatabase): Promise<void> {
  const d = db ?? (await getDB());
  const tx = d.transaction('ops', 'readwrite');
  for (const id of ids) tx.store.delete(id);
  await tx.done;
}

export async function getPendingPhotos(db?: IDBPDatabase): Promise<PendingPhotoRecord[]> {
  const d = db ?? (await getDB());
  return (await d.getAll('photos')) as PendingPhotoRecord[];
}

export async function putPendingPhoto(p: PendingPhotoRecord, db?: IDBPDatabase): Promise<void> {
  const d = db ?? (await getDB());
  await d.put('photos', p);
}

export async function deletePendingPhoto(uuid: string, db?: IDBPDatabase): Promise<void> {
  const d = db ?? (await getDB());
  await d.delete('photos', uuid);
}
