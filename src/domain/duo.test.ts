import { describe, expect, it } from 'vitest';
import type { DuoSession, DuoSet } from '../db/schema';
import {
  buildHistory, buildSeason, canonicalName, dayKeyFor, dayPlannedSets, DAY_KEYS, DUO_PROGRAM, programFor,
  epley, isPr, lastTime, nextSeasonStart, plannedSets, resolveSlot, sessionKey, sessionStats,
  canon, lastForSlot, mergeSession, targetFor, weekPlannedSets, weekScore, weekStartFor, weekWinner, EMPTY_PREFS, type DayKey, type Profile,
} from './duo';
import { toISODate } from './time';

// Weeks run Mon-Sun in device-local time. Pin the zone the app is used in.
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'Asia/Taipei';

const set = (weight: number, reps: number): DuoSet => ({ weight, reps, confirmedAt: 1 });

/** A session with the first `n` planned sets of every exercise confirmed. */
function sess(p: Profile, week: string, day: DayKey, fill: number | 'all', bw = 100, deload = false): DuoSession {
  const exercises = programFor(week)[day].slots.map((sl) => {
    const planned = plannedSets(sl.sets, deload);
    const n = fill === 'all' ? planned : Math.min(planned, fill);
    return { slotId: sl.id, name: sl.name, sets: Array.from({ length: n }, () => set(50, 8)) };
  });
  return {
    key: sessionKey(p, week, day), profile: p, weekStart: week, day, date: week,
    bodyweight: bw, exercises, deload, status: 'complete', startedAt: 1,
  };
}

const W1 = '2026-10-19'; // season 1, week 1 (Monday)
const W2 = '2026-10-26';

describe('program', () => {
  it('weeks before the leg-day change keep the old 67-set plan', () => {
    expect(weekPlannedSets(false, W1)).toBe(67);
    expect(DAY_KEYS.map((d) => dayPlannedSets(d, false, W1))).toEqual([15, 13, 13, 13, 13]);
  });
  it('from the week of 16 Nov leg day is squat, Romanian, hip thrust; Saturday is a machine finisher', () => {
    const W3 = '2026-11-16';
    expect(DAY_KEYS.map((d) => dayPlannedSets(d, false, W3))).toEqual([15, 13, 10, 13, 15]);
    expect(programFor(W3).wed.slots.map((x) => x.name)).toEqual(['Squat', 'Romanian Deadlift', 'Hip Thrust']);
    expect(programFor(W3).sat.slots.map((x) => x.name)).toEqual([
      'Seated Leg Curl', 'Leg Extension', 'Hip Abduction Machine', 'Hip Adduction Machine', 'Standing Calf Raise',
    ]);
  });
  it('deload halves sets, rounded up', () => {
    expect(plannedSets(3, true)).toBe(2);
    expect(plannedSets(2, true)).toBe(1);
    expect(plannedSets(4, true)).toBe(2);
    expect(weekPlannedSets(true, W1)).toBe(41);
  });
});

describe('local-time weeks (Asia/Taipei)', () => {
  it('Sunday belongs to the week that started the Monday before', () => {
    expect(weekStartFor('2026-10-18')).toBe('2026-10-12');
    expect(weekStartFor('2026-10-19')).toBe('2026-10-19');
    expect(dayKeyFor('2026-10-18')).toBeNull(); // Sunday
    expect(dayKeyFor('2026-10-19')).toBe('mon');
    expect(dayKeyFor('2026-10-16')).toBeNull(); // Friday
    expect(dayKeyFor('2026-10-17')).toBe('sat');
  });
  it('a Taipei morning that is still the previous day in UTC lands on the right day', () => {
    // 00:30 Monday 19 Oct in Taipei is 16:30 Sunday 18 Oct UTC.
    const d = new Date('2026-10-18T16:30:00Z');
    expect(toISODate(d)).toBe('2026-10-19');
    expect(d.toISOString().slice(0, 10)).toBe('2026-10-18'); // the trap
    expect(weekStartFor(toISODate(d))).toBe('2026-10-19');
    // 23:30 Sunday Taipei is still the old week.
    expect(weekStartFor(toISODate(new Date('2026-10-18T15:30:00Z')))).toBe('2026-10-12');
  });
  it('next season starts today if Monday, else next Monday', () => {
    expect(nextSeasonStart('2026-10-19')).toBe('2026-10-19');
    expect(nextSeasonStart('2026-10-22')).toBe('2026-10-26');
    expect(nextSeasonStart('2026-10-25')).toBe('2026-10-26');
  });
});

describe('scoring', () => {
  it('1 per set, +10 per complete session, +20 for a perfect week', () => {
    const all = DAY_KEYS.map((d) => sess('ghaith', W1, d, 'all'));
    const w = weekScore(all, false);
    expect(w.sets).toBe(67);
    expect(w.sessionsComplete).toBe(5);
    expect(w.perfect).toBe(true);
    expect(w.points).toBe(67 + 50 + 20);
  });
  it('partial sessions only score their sets', () => {
    const w = weekScore([sess('gaby', W1, 'mon', 1), sess('gaby', W1, 'tue', 'all')], false);
    expect(w.sets).toBe(5 + 13);
    expect(w.sessionsComplete).toBe(1);
    expect(w.points).toBe(18 + 10);
    expect(w.perfect).toBe(false);
  });
  it('a session logged on another day still counts for its own week and slot', () => {
    const makeup = { ...sess('ghaith', W1, 'mon', 'all'), date: '2026-10-23' }; // Monday's session done on Friday
    expect(weekScore([makeup], false).sessionsComplete).toBe(1);
  });
  it('deload scores against the reduced plan', () => {
    const all = DAY_KEYS.map((d) => sess('ghaith', W1, d, 'all', 100, true));
    const w = weekScore(all, true);
    expect(w.sets).toBe(41);
    expect(w.perfect).toBe(true);
    expect(w.completionPct).toBe(100);
    // The same sets against the full plan are incomplete.
    expect(weekScore(all, false).sessionsComplete).toBe(0);
  });
  it('volume uses multipliers: x1, x2 per hand, x4 split squat, x0 leg raise', () => {
    const s = sess('ghaith', W1, 'mon', 'all');
    // 50kg x 8 reps per set: press 3 sets x2, lateral 4 x2, pec deck 3 x1, crunch 3 x1, leg raise 2 x0
    expect(sessionStats(s, false).volume).toBe(50 * 8 * (3 * 2 + 4 * 2 + 3 + 3 + 0));
    const sat = sess('ghaith', W1, 'sat', 'all');
    const split = 50 * 8 * 2 * 4; // 2 sets x4
    const rest = 50 * 8 * (3 + 3 + 3 + 2);
    expect(sessionStats(sat, false).volume).toBe(split + rest);
  });
  it('bodyweight swaps load bodyweight plus added weight', () => {
    const s = sess('gaby', W1, 'tue', 'all', 49);
    s.exercises[0] = { slotId: 'tue-1', name: 'Assisted Pull-up', sets: [set(-20, 8), set(-20, 8), set(-20, 8)] };
    const stat = sessionStats(s, false);
    const others = sessionStats({ ...s, exercises: s.exercises.slice(1) }, false).volume;
    expect(stat.volume - others).toBe((49 - 20) * 8 * 3);
  });
  it('relative volume divides by the bodyweight stored on each session', () => {
    const a = sess('ghaith', W1, 'mon', 'all', 100);
    expect(sessionStats(a, false).relVolume).toBeCloseTo(sessionStats(a, false).volume / 100);
    // A later bodyweight change must not touch a past session.
    expect(sessionStats({ ...a }, false).relVolume).toBeCloseTo(sessionStats(a, false).volume / 100);
  });
});

describe('season and winners', () => {
  const full = (p: Profile, w: string) => DAY_KEYS.map((d) => sess(p, w, d, 'all'));
  it('more points wins the week; tie goes to relative volume', () => {
    const a = weekScore(full('ghaith', W1), false);
    const b = weekScore([sess('gaby', W1, 'mon', 'all', 49)], false);
    expect(weekWinner(a, b)).toBe('ghaith');
    const x = weekScore([sess('ghaith', W1, 'mon', 'all', 100)], false);
    const y = weekScore([sess('gaby', W1, 'mon', 'all', 49)], false);
    expect(x.points).toBe(y.points);
    expect(weekWinner(x, y)).toBe('gaby'); // same work, lighter body = more relative volume
    expect(weekWinner(weekScore([], false), weekScore([], false))).toBeNull();
  });
  it('counts wins only for finished weeks and keeps perfect-week streaks', () => {
    const s = [
      ...full('ghaith', W1), ...full('gaby', W1).slice(0, 2),
      ...full('ghaith', W2), ...full('gaby', W2),
    ];
    const season = buildSeason(s, W1, '2026-10-28', []); // Wed of week 2
    expect(season.weeks.length).toBe(2);
    expect(season.wins).toEqual({ ghaith: 1, gaby: 0 }); // week 2 is live, not banked
    expect(season.streak.ghaith).toEqual({ current: 2, best: 2 });
    expect(season.streak.gaby!.best).toBe(1); // only week 2 is perfect
    expect(season.leader).toBe('ghaith');
    expect(season.cumulative.ghaith).toEqual([137, 274]);
  });
  it('an unfinished current week does not break a streak', () => {
    const s = [...full('ghaith', W1), sess('ghaith', W2, 'mon', 'all')];
    expect(buildSeason(s, W1, '2026-10-28', []).streak.ghaith).toEqual({ current: 1, best: 1 });
  });
  it('earlier logs are practice, and the season is not started before its date', () => {
    const season = buildSeason(full('ghaith', '2026-10-12'), W1, '2026-10-14', []);
    expect(season.started).toBe(false);
    expect(season.points.ghaith).toBe(0);
  });
});

describe('targets and PRs', () => {
  const slotDef = DUO_PROGRAM.tue.slots[0]!; // Lat Pulldown 3 x 6-10
  const r = resolveSlot(slotDef, EMPTY_PREFS, 'ghaith');
  const entry = (sets: [number, number][]) => ({
    date: '2026-10-10', name: 'Lat Pulldown', sets: sets.map(([w, reps]) => ({ weight: w, reps, load: w })),
  });
  it('adds one step only when every set hit the top of the range', () => {
    expect(targetFor(entry([[60, 10], [60, 10], [60, 10]]), r).weight).toBe(62.5);
    expect(targetFor(entry([[60, 10], [60, 9], [60, 8]]), r).weight).toBe(60);
    expect(targetFor(undefined, r).weight).toBeNull();
  });
  it('uses +5 for Squat, RDL, Leg Press and Hip Thrust, and honours an edited step', () => {
    const squat = resolveSlot(DUO_PROGRAM.wed.slots[0]!, EMPTY_PREFS, 'ghaith');
    expect(squat.step).toBe(5);
    expect(resolveSlot(slotDef, { ...EMPTY_PREFS, steps: { 'tue-1': 1 } }, 'ghaith').step).toBe(1);
  });
  it('swaps keep sets/reps and are per profile', () => {
    const swapped = resolveSlot(slotDef, { ...EMPTY_PREFS, swaps: { 'tue-1': 'Assisted Pull-up' } }, 'gaby');
    expect(swapped.name).toBe('Assisted Pull-up');
    expect(swapped.sets).toBe(3);
    expect(swapped.bodyweight).toBe(true);
  });
  it('flags a PR only against existing history, including earlier sets today', () => {
    const hist = [entry([[60, 8]])];
    const sets = [set(60, 8), set(62.5, 8), set(62.5, 8)];
    expect(isPr(hist, 'Lat Pulldown', sets, 0, false, 100)).toBe(false);
    expect(isPr(hist, 'Lat Pulldown', sets, 1, false, 100)).toBe(true);
    expect(isPr(hist, 'Lat Pulldown', sets, 2, false, 100)).toBe(false); // ties the set before it
    expect(isPr([], 'Lat Pulldown', sets, 1, false, 100)).toBe(false); // first time is a baseline
    expect(epley(60, 8)).toBeCloseTo(76);
  });
  it('carries Ghaith\'s old history across renamed lifts, and Gaby gets none', () => {
    expect(canonicalName('Pull Down Machine')).toBe('Lat Pulldown');
    expect(canonicalName('Back squat')).toBe('Squat');
    const legacy = [{
      id: 1, date: '2026-08-01', sessionType: 'back', status: 'complete' as const,
      exercises: [{ name: 'Pull Down', sets: [{ reps: 10, weight: 50 }] }, { name: 'Face pull', sets: [{ reps: 12, weight: 20 }] }],
    }];
    const g = buildHistory('ghaith', [], legacy, undefined, 100);
    expect(lastTime(g, 'Lat Pulldown')?.sets[0]?.weight).toBe(50);
    expect(lastTime(g, 'Face pull')?.sets.length).toBe(1); // unmapped stays under its own name
    expect(buildHistory('gaby', [], legacy, undefined, 49)).toEqual([]);
  });
});

describe('merging two copies of a session (sync)', () => {
  const base = sess('gaby', W1, 'mon', 0);
  const withSets = (updatedAt: number, sets: Record<string, [number, number][]>): DuoSession => ({
    ...base,
    updatedAt,
    exercises: Object.entries(sets).map(([slotId, ss]) => ({
      slotId, name: programFor(W1).mon.slots.find((x) => x.id === slotId)!.name,
      sets: ss.map(([w, t]) => ({ weight: w, reps: 8, confirmedAt: t })),
    })),
  });
  it('keeps sets that only one phone has', () => {
    const a = withSets(10, { 'mon-1': [[20, 1], [20, 2]] });
    const b = withSets(20, { 'mon-2': [[10, 5]] });
    const m = mergeSession(a, b);
    expect(m.exercises.map((e) => e.slotId).sort()).toEqual(['mon-1', 'mon-2']);
    expect(m.exercises.find((e) => e.slotId === 'mon-1')!.sets.length).toBe(2);
  });
  it('per set, the latest confirmation wins', () => {
    const a = withSets(10, { 'mon-1': [[20, 1], [20, 2]] });
    const b = withSets(20, { 'mon-1': [[22.5, 9]] });
    const m = mergeSession(a, b);
    const sets = m.exercises[0]!.sets;
    expect(sets[0]!.weight).toBe(22.5); // edited later on the other phone
    expect(sets[1]!.weight).toBe(20); // only one phone had set 2
  });
  it('is the same whichever order the copies arrive in', () => {
    const a = withSets(10, { 'mon-1': [[20, 1]], 'mon-3': [[5, 3]] });
    const b = withSets(20, { 'mon-1': [[25, 4]], 'mon-2': [[10, 5]] });
    expect(canon(mergeSession(a, b))).toBe(canon(mergeSession(b, a)));
  });
  it('merging a session with itself changes nothing', () => {
    const a = withSets(10, { 'mon-1': [[20, 1], [20, 2]] });
    expect(canon(mergeSession(a, a))).toBe(canon(a));
  });
  it('compares records regardless of key order or undefined fields', () => {
    expect(canon({ a: 1, b: [1, { c: 2, d: undefined }] })).toBe(canon({ b: [1, { c: 2 }], a: 1 }));
  });
});

describe('last time survives a swap that is not on this phone', () => {
  it('finds the previous session of the same slot under another exercise name', () => {
    const thu = sess('gaby', W1, 'thu', 'all');
    // Logged as the swapped exercise, e.g. on the other phone.
    thu.exercises[1] = { slotId: 'thu-2', name: 'Machine Chest Press', sets: [set(40, 8), set(40, 8), set(40, 8)] };
    const hist = buildHistory('gaby', [thu], [], undefined, 49);
    expect(lastTime(hist, 'Bench Press')).toBeUndefined(); // the exact-name lookup misses it
    expect(lastForSlot(hist, 'thu-2')?.name).toBe('Machine Chest Press');
    expect(lastForSlot(hist, 'thu-2')?.sets[0]?.weight).toBe(40);
  });
  it("never borrows another person's history", () => {
    const g = sess('ghaith', W1, 'thu', 'all');
    expect(lastForSlot(buildHistory('gaby', [g], [], undefined, 49), 'thu-2')).toBeUndefined();
  });
});

import { analyze, ANGLES_BY_GROUP, GROUPS, LIBRARY, LIB_BY_ID, MUSCLES_BY_GROUP } from './exerciseLibrary';

describe('exercise library and coverage chart', () => {
  const known = new Set(GROUPS.flatMap((g) => MUSCLES_BY_GROUP[g]));
  it('is extensive and every entry is well-formed', () => {
    expect(LIBRARY.length).toBeGreaterThan(100);
    expect(new Set(LIBRARY.map((e) => e.id)).size).toBe(LIBRARY.length);
    for (const g of GROUPS) expect(LIBRARY.filter((e) => e.group === g).length).toBeGreaterThanOrEqual(10);
    for (const e of LIBRARY) {
      expect(e.primary.length, e.name).toBeGreaterThan(0);
      expect(e.angles.length, e.name).toBeGreaterThan(0);
      expect(e.repLow, e.name).toBeLessThanOrEqual(e.repHigh);
      // Every muscle named must be one the chart knows, or it would silently vanish.
      for (const m of [...e.primary, ...e.secondary]) expect(known.has(m), `${e.name}: ${m}`).toBe(true);
    }
  });
  it('gives every angle a leg workout should cover at least one exercise', () => {
    const all = new Set(LIBRARY.flatMap((e) => e.angles));
    for (const g of GROUPS) for (const a of ANGLES_BY_GROUP[g]) expect(all.has(a), `${g}: ${a}`).toBe(true);
  });
  it('splits chest by angle: incline hits upper chest, decline hits lower', () => {
    const inc = analyze([{ libId: LIB_BY_ID.get('chest-incline-db-press')!.id, sets: 3 }]);
    expect(inc.muscles.find((m) => m.muscle === 'upper chest')?.primary).toBe(3);
    expect(inc.muscles.find((m) => m.muscle === 'lower chest')).toBeUndefined();
    expect(inc.angles).toEqual([{ angle: 'incline press', sets: 3 }]);
    const dec = analyze([{ libId: 'chest-decline-barbell-press', sets: 4 }]);
    expect(dec.muscles.find((m) => m.muscle === 'lower chest')?.primary).toBe(4);
  });
  it('counts supporting muscles at half credit', () => {
    const c = analyze([{ libId: 'legs-barbell-back-squat', sets: 4 }]);
    const glutes = c.muscles.find((m) => m.muscle === 'glutes')!;
    const adductors = c.muscles.find((m) => m.muscle === 'adductors')!;
    expect(glutes.effective).toBe(4);
    expect(adductors).toMatchObject({ primary: 0, secondary: 4, effective: 2 });
  });
  it('lists what a legs workout is still missing', () => {
    const c = analyze([
      { libId: 'legs-barbell-back-squat', sets: 3 },
      { libId: 'legs-leg-extension', sets: 3 },
    ]);
    const legs = c.gaps.find((g) => g.group === 'legs')!;
    expect(legs.muscles).toEqual(expect.arrayContaining(['hamstrings', 'calves', 'adductors', 'abductors']));
    expect(legs.muscles).not.toContain('quads');
    expect(legs.angles).toEqual(expect.arrayContaining(['hinge', 'knee flexion', 'calf raise']));
    expect(legs.angles).not.toContain('squat pattern');
  });
  it('ignores unknown ids and empty sets', () => {
    expect(analyze([{ libId: 'nope', sets: 3 }, { libId: 'legs-leg-extension', sets: 0 }]).muscles).toEqual([]);
  });
});

describe('custom workouts stay out of the weekly score', () => {
  const custom: DuoSession = {
    key: 'ghaith:2026-10-19:custom:abc', profile: 'ghaith', weekStart: W1, day: 'custom', date: W1,
    bodyweight: 100, deload: false, status: 'complete', startedAt: 1,
    customName: 'Legs', customPlan: [{ id: 'c1', name: 'Leg Extension', sets: 3, repLow: 10, repHigh: 15, rest: 75, mult: 1, libId: 'legs-leg-extension' }],
    exercises: [{ slotId: 'c1', name: 'Leg Extension', sets: [set(50, 12), set(50, 12), set(50, 12)] }],
  };
  it('counts its own volume and completion', () => {
    const st = sessionStats(custom, false);
    expect(st).toMatchObject({ planned: 3, done: 3, complete: true });
    expect(st.volume).toBe(50 * 12 * 3);
  });
  it('adds nothing to points, sets or sessions in the week', () => {
    const w = weekScore([custom, sess('ghaith', W1, 'mon', 'all')], false);
    expect(w.sets).toBe(15);
    expect(w.sessionsComplete).toBe(1);
    expect(w.points).toBe(25);
  });
  it('is not halved in a deload week', () => {
    expect(sessionStats(custom, true).planned).toBe(3);
  });
  it('shows up as last time for the same exercise, but never as a "same slot" match', () => {
    const hist = buildHistory('ghaith', [custom], [], undefined, 100);
    expect(lastTime(hist, 'Leg Extension')?.sets[0]?.weight).toBe(50);
    expect(lastForSlot(hist, 'c1')).toBeUndefined();
  });
});

describe('adding and removing exercises in a program session', () => {
  const full = () => sess('ghaith', W1, 'thu', 'all');
  const total = sessionStats(full(), false).planned;

  it('removing an exercise shrinks the plan and finishing the rest still completes it', () => {
    const s = full();
    const gone = s.exercises[0]!.slotId;
    s.removedSlots = [gone];
    s.exercises = s.exercises.filter((e) => e.slotId !== gone);
    const st = sessionStats(s, false);
    expect(st.planned).toBeLessThan(total);
    expect(st.complete).toBe(true);
    expect(weekScore([s], false).planned).toBe(weekScore([full()], false).planned - (total - st.planned));
  });

  it('an added exercise adds volume but no points or planned sets', () => {
    const s = full();
    const before = sessionStats(s, false);
    s.extras = [{ id: 'x1', name: 'Decline Machine Press', sets: 3, repLow: 8, repHigh: 12, rest: 90, mult: 1 }];
    s.exercises = [...s.exercises, { slotId: 'x1', name: 'Decline Machine Press', sets: [set(40, 10)] }];
    const after = sessionStats(s, false);
    expect(after.planned).toBe(before.planned);
    expect(after.volume).toBeGreaterThan(before.volume);
  });

  it('merging unions removals and extras from both phones', () => {
    const a = { ...full(), updatedAt: 1, removedSlots: ['thu-1'] };
    const b = {
      ...full(), updatedAt: 2, removedSlots: ['thu-2'],
      extras: [{ id: 'x1', name: 'Own', sets: 3, repLow: 8, repHigh: 12, rest: 90, mult: 1 }],
    };
    const m = mergeSession(a, b);
    expect([...(m.removedSlots ?? [])].sort()).toEqual(['thu-1', 'thu-2']);
    expect(m.extras?.map((x) => x.id)).toEqual(['x1']);
  });

  it('the library has a decline machine press', () => {
    expect(LIBRARY.some((e) => e.name === 'Decline Machine Press')).toBe(true);
  });
});

describe('reopening a finished session', () => {
  it('a reopened session keeps its sets and counts as in progress', () => {
    const s = sess('ghaith', W1, 'mon', 2);
    const re = { ...s, status: 'in_progress' as const, endedAt: undefined };
    expect(sessionStats(re, false).done).toBe(sessionStats(s, false).done);
  });
});
