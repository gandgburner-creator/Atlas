import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

/**
 * The upgrade to people, programs and per-person food must not change or
 * lose anything already logged. This loads a phone as it looked before
 * (Ghaith's, with the couple program, the old training log, sleep, food,
 * life and craft rows), runs every startup step of the new version, and
 * checks every original row is still there, byte for byte.
 */

const TABLES = [
  'sleepLogs', 'weightLogs', 'foodLogs', 'workouts', 'focusSessions', 'lifeLogs', 'photos', 'inbody',
  'craftItems', 'letters', 'config', 'foodItems', 'plates', 'duoSessions', 'duoWeights',
] as const;

describe('upgrading a phone that is already in use', () => {
  let db: typeof import('./schema').db;

  beforeEach(async () => {
    const schema = await import('./schema');
    await schema.db.delete();
    await schema.db.open();
    db = schema.db;
  });

  async function snapshot() {
    const out: Record<string, unknown[]> = {};
    for (const t of TABLES) out[t] = await (db[t] as unknown as { toArray: () => Promise<unknown[]> }).toArray();
    return out;
  }

  async function seedLegacy() {
    const foods = await import('./foods');
    await foods.seedFoodDatabase();
    // The user corrected a label: that edit must survive the bigger library.
    const chicken = await db.foodItems.where('name').equals('Chicken breast, raw skinless').first();
    await db.foodItems.update(chicken!.id!, { kcal: 120, protein: 22.5 });
    await db.foodItems.add({ name: 'Mum’s maqluba', unitType: 'unit', kcal: 700, protein: 30, carbs: 80, fat: 25, createdAt: 1, updatedAt: 1 });
    await db.foodLogs.bulkAdd([
      { date: '2026-12-20', foodId: chicken!.id!, quantity: 250, kcal: 300, protein: 56, fat: 7, carbs: 0 },
      { date: '2026-12-20', foodId: null, source: 'quick', quantity: 1, kcal: 450, protein: 20, fat: 15, carbs: 50 },
    ]);
    await db.weightLogs.put({ date: '2026-12-19', kg: 98.4, createdAt: 1, updatedAt: 1 });
    await db.duoWeights.put({ key: 'gaby:2026-12-19', profile: 'gaby', date: '2026-12-19', kg: 49.2, updatedAt: 1 });
    await db.sleepLogs.put({ date: '2026-12-20', wake: '06:30' } as never);
    await db.lifeLogs.put({ date: '2026-12-20', restBlock: true } as never);
    await db.craftItems.add({ title: 'chair', status: 'idea' } as never);
    await db.workouts.add({
      date: '2026-09-01', sessionType: 'legs', status: 'complete',
      exercises: [{ name: 'Squat', sets: [{ reps: 5, weight: 100 }] }],
    } as never);
    await db.config.bulkPut([
      { key: 'ramp', value: { startDate: '2026-09-01', steps: ['07:00', '06:30'] } },
      { key: 'calorieTarget', value: 2400 },
      { key: 'proteinTarget', value: { min: 180, max: 200 } },
      { key: 'moduleFlags', value: { work: true, life: true, craft: true } },
    ]);
    // A couple-program session from before snapshots existed.
    await db.duoSessions.put({
      key: 'ghaith:2026-12-14:mon', profile: 'ghaith', weekStart: '2026-12-14', day: 'mon', date: '2026-12-14',
      bodyweight: 98, deload: false, status: 'complete', startedAt: 1, updatedAt: 1,
      exercises: [{ slotId: 'mon-1', name: 'Hip Thrust', sets: [{ weight: 120, reps: 10, confirmedAt: 1 }] }],
    } as never);
  }

  it('keeps every logged row exactly as it was', async () => {
    await seedLegacy();
    const before = await snapshot();

    const foods = await import('./foods');
    const profiles = await import('./profiles');
    const config = await import('./config');
    const duo = await import('./duo');
    await foods.seedFoodDatabase();
    const added = await foods.seedFoodLibrary();
    await profiles.ensureProfiles('ghaith');
    await duo.ensureDuoSeed();
    await config.getModuleFlags();
    await config.getTargets('ghaith', 'ghaith');

    const after = await snapshot();
    for (const t of TABLES) {
      if (t === 'foodItems' || t === 'config') continue;
      expect(after[t], t).toEqual(before[t]);
    }
    // Foods and settings only ever gain rows: every old one is unchanged.
    for (const t of ['foodItems', 'config'] as const) {
      for (const row of before[t]!) expect(after[t]).toContainEqual(row);
    }
    expect(added).toBeGreaterThan(250);
    const chicken = (await db.foodItems.where('name').equals('Chicken breast, raw skinless').toArray());
    expect(chicken).toHaveLength(1);
    expect(chicken[0]!.kcal).toBe(120);
  });

  it('adds the food library once, and never brings back a deleted food', async () => {
    const foods = await import('./foods');
    await foods.seedFoodDatabase();
    expect(await foods.seedFoodLibrary()).toBeGreaterThan(250);
    const n = await db.foodItems.count();
    const hummus = await db.foodItems.where('name').equals('Hummus').first();
    await db.foodItems.delete(hummus!.id!);
    expect(await foods.seedFoodLibrary()).toBe(0);
    expect(await db.foodItems.count()).toBe(n - 1);
  });

  it("reads old food entries as the owner's, and keeps others' apart", async () => {
    await seedLegacy();
    const foods = await import('./foods');
    await db.foodLogs.add({ date: '2026-12-20', foodId: null, source: 'quick', quantity: 1, kcal: 500, protein: 10, fat: 5, carbs: 90, profile: 'gaby' });
    const mine = await foods.foodLogsFor('2026-12-20', 'ghaith', 'ghaith');
    const hers = await foods.foodLogsFor('2026-12-20', 'gaby', 'ghaith');
    expect(mine.map((r) => r.kcal).sort()).toEqual([300, 450]);
    expect(hers.map((r) => r.kcal)).toEqual([500]);
  });

  it('keeps the existing targets for the owner and gives others their own', async () => {
    await seedLegacy();
    const config = await import('./config');
    const t = await config.getTargets('ghaith', 'ghaith');
    expect(t.kcal).toBe(2400);
    expect(t.protein).toEqual({ min: 180, max: 200 });
    const g = await config.getTargets('gaby', 'ghaith', 50);
    expect(g.set).toBe(false);
    await config.saveTargets('gaby', 'ghaith', { kcal: 1700, protein: { min: 90, max: 110 }, fat: { min: 45, max: 55 } });
    expect((await config.getTargets('gaby', 'ghaith')).kcal).toBe(1700);
    expect((await config.getTargets('ghaith', 'ghaith')).kcal).toBe(2400);
  });

  it('seeds the couple as people, on the couple program, and keeps sleep on', async () => {
    await seedLegacy();
    const profiles = await import('./profiles');
    const config = await import('./config');
    const list = await profiles.ensureProfiles('ghaith');
    expect(list.map((p) => p.name)).toEqual(['Ghaith', 'Gaby']);
    const prog = await profiles.getProgram('gaby', '2026-12-21');
    expect(prog?.days.map((d) => d.id)).toEqual(['mon', 'tue', 'wed', 'thu', 'sat']);
    const flags = await config.getModuleFlags();
    expect(flags.sleep).toBe(true);
    expect(flags.work).toBe(true);
    // Craft and life are switched off, their rows untouched.
    expect(flags.craft).toBe(false);
    expect(flags.life).toBe(false);
    expect(await db.craftItems.count()).toBe(1);
    expect(await db.lifeLogs.count()).toBe(1);
  });

  it('starts a brand-new phone with nobody, sleep off', async () => {
    const profiles = await import('./profiles');
    const config = await import('./config');
    expect(await profiles.ensureProfiles(null)).toEqual([]);
    const flags = await config.getModuleFlags();
    expect(flags.sleep).toBe(false);
    expect(flags.body).toBe(false);
  });

  it('never changes a past week when the program changes', async () => {
    const profiles = await import('./profiles');
    const { programFromPackage, PACKAGE_BY_ID } = await import('../domain/packages');
    await profiles.setProgram('ghaith', programFromPackage(PACKAGE_BY_ID.get('cut-3')!, '2026-12-28'), '2026-12-28');
    expect((await profiles.getProgram('ghaith', '2026-12-21'))?.id).toBe('couple');
    expect((await profiles.getProgram('ghaith', '2026-12-28'))?.packageId).toBe('cut-3');
    expect((await profiles.getProgram('ghaith', '2026-11-09'))?.days[2]?.title).toBe(
      (await import('../domain/duo')).programFor('2026-11-09').wed.title,
    );
  });
});
