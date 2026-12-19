import type { IDBPDatabase } from 'idb';
import type { SyncOp, SyncOpEntity } from '../shared/types';
import { getOps, putOp, deleteOps } from './db';

/** Build a new queued op with a unique client_uuid (idempotency key) and device timestamp. */
export function createOp(entity: SyncOpEntity, op: SyncOp['op'], payload: Record<string, unknown>, client_ts?: number): SyncOp {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return { client_uuid: rnd, entity, op, payload, client_ts: client_ts ?? Date.now(), tries: 0 };
}

/** Queue an op locally (idempotent overwrite on client_uuid). Works fully offline. */
export async function enqueueOp(db: IDBPDatabase, op: SyncOp): Promise<number> {
  await putOp(op, db);
  return db.count('ops');
}

/**
 * Drain the queue FIFO through `sender`.
 * On failure nothing is deleted (retry later); on success all sent op ids are removed.
 * Returns the number of ops delivered.
 */
export async function drainOps(db: IDBPDatabase, sender: (ops: SyncOp[]) => Promise<void>): Promise<number> {
  const ops = await getOps(db);
  if (ops.length === 0) return 0;
  await sender(ops);
  await deleteOps(ops.map((o) => o.client_uuid), db);
  return ops.length;
}

/** Number of ops waiting in the local queue. */
export async function pendingCount(db: IDBPDatabase): Promise<number> {
  return db.count('ops');
}
