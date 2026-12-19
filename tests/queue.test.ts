import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { openNightDB } from '../src/lib/db';
import { createOp, enqueueOp, drainOps, pendingCount } from '../src/lib/queue';
import type { IDBPDatabase } from 'idb';

let db: IDBPDatabase;
let dbCounter = 0;

beforeEach(async () => {
  db = await openNightDB(`nightops-test-${Date.now()}-${++dbCounter}`);
});

describe('offline op queue (IndexedDB)', () => {
  it('queues worker actions locally and reports pending count', async () => {
    const n1 = await enqueueOp(db, createOp('job_event', 'update', { job_id: 'j1', patch: { status: 'done' } }, 1000));
    const n2 = await enqueueOp(db, createOp('job_event', 'update', { job_id: 'j2', patch: { status: 'done' } }, 2000));
    const n3 = await enqueueOp(db, createOp('vehicle_save', 'insert', { vehicle: { plate_key: '4483' } }, 3000));
    expect(n1).toBe(1);
    expect(n2).toBe(2);
    expect(n3).toBe(3);
    expect(await pendingCount(db)).toBe(3);
  });

  it('drains FIFO and clears the queue only after the sender succeeds', async () => {
    await enqueueOp(db, createOp('job_event', 'update', { job_id: 'j2' }, 2000));
    await enqueueOp(db, createOp('job_event', 'update', { job_id: 'j1' }, 1000));
    let delivered: string[] = [];
    const sent = await drainOps(db, async (ops) => { delivered = ops.map((o) => (o.payload as any).job_id); });
    expect(sent).toBe(2);
    expect(delivered).toEqual(['j1', 'j2']); // client_ts order (FIFO)
    expect(await pendingCount(db)).toBe(0);
  });

  it('keeps ops queued when offline sync fails, then syncs exactly once when back online', async () => {
    await enqueueOp(db, createOp('job_event', 'update', { job_id: 'j1', patch: { status: 'done' } }, 1000));
    await enqueueOp(db, createOp('job_event', 'update', { job_id: 'j2', patch: { status: 'done' } }, 2000));
    await expect(drainOps(db, async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    expect(await pendingCount(db)).toBe(2);
    let calls = 0;
    await drainOps(db, async (ops) => { calls += ops.length; });
    expect(calls).toBe(2);
    expect(await pendingCount(db)).toBe(0);
    // queue is empty → nothing is sent twice
    const again = await drainOps(db, async () => { calls += 100; });
    expect(again).toBe(0);
    expect(calls).toBe(2);
  });

  it('keeps client timestamps as the event time and dedupes by client_uuid', async () => {
    const ts = 1766100000000; // tap time, not sync time
    const op = createOp('job_event', 'update', { job_id: 'j1' }, ts);
    expect(op.client_ts).toBe(ts);
    await enqueueOp(db, op);
    await enqueueOp(db, { ...op, payload: { ...op.payload, retried: true } }); // same client_uuid
    expect(await pendingCount(db)).toBe(1);
    const ops = await drainOps(db, async () => undefined);
    expect(ops).toBe(1);
  });
});
