import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyState, Store, StoreConflictError, type State } from './store.js';
const db = vi.hoisted(() => ({ document: undefined as { _id: string; state: State; revision?: number } | undefined }));
vi.mock('mongodb', () => ({ MongoClient: class {
  async connect() {} async close() {}
  db() { return { collection: () => ({
    findOne: async () => structuredClone(db.document ?? null),
    updateOne: async (filter: { revision?: number | { $exists: boolean } }, update: { $set?: { state: State }; $inc?: { revision: number }; $setOnInsert?: { state: State; revision: number } }) => {
      if (!db.document && update.$setOnInsert) { db.document = { _id: 'global_state', ...structuredClone(update.$setOnInsert) }; return { matchedCount: 1 }; }
      if (!db.document) return { matchedCount: 0 };
      if (filter.revision !== undefined && (typeof filter.revision === 'object' ? db.document.revision !== undefined : filter.revision !== db.document.revision)) return { matchedCount: 0 };
      if (update.$set) db.document.state = structuredClone(update.$set.state);
      if (update.$inc) db.document.revision = (db.document.revision ?? 0) + update.$inc.revision;
      return { matchedCount: 1 };
    },
  }) }; }
} }));

beforeEach(() => { db.document = { _id: 'global_state', state: emptyState() }; });
describe('shared web/mobile Mongo state', () => {
  it('reads the latest state across independent warm instances', async () => {
    const web = await Store.openMongo('mock', async () => emptyState());
    const mobile = await Store.openMongo('mock', async () => emptyState());
    await web.transaction(s => { s.companies.push({ id: 'c', name: 'Updated on web', timezone: 'Asia/Kolkata', currency: 'INR', active: true }); });
    expect(await mobile.read(s => s.companies[0].name)).toBe('Updated on web');
    await mobile.transaction(s => { s.companies[0].name = 'Updated on mobile'; });
    expect(await web.read(s => s.companies[0].name)).toBe('Updated on mobile');
    await Promise.all([web.close(), mobile.close()]);
  });
  it('rejects an overlapping stale write instead of losing the successful mutation', async () => {
    const a = await Store.openMongo('mock', async () => emptyState());
    const b = await Store.openMongo('mock', async () => emptyState());
    let release!: () => void; let entered!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const started = new Promise<void>(r => { entered = r; });
    const slow = a.transaction(async s => { entered(); await gate; s.companies.push({ id: 'slow', name: 'Slow', timezone: 'UTC', currency: 'INR', active: true }); });
    const rejected = expect(slow).rejects.toBeInstanceOf(StoreConflictError);
    await started;
    await b.transaction(s => { s.companies.push({ id: 'fast', name: 'Fast', timezone: 'UTC', currency: 'INR', active: true }); });
    release(); await rejected;
    expect(await a.read(s => s.companies.map(c => c.id))).toEqual(['fast']);
    expect(db.document?.revision).toBe(1);
    await Promise.all([a.close(), b.close()]);
  });
});
