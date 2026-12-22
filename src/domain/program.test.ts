import { describe, expect, it } from 'vitest';
import { DUO_PROGRAM, legacyDays, planOf, sessionStats, weekScore, winnerOf, buildSeason, type WeekScore } from './duo';
import type { DuoSession } from '../db/schema';
import { PACKAGES, PACKAGE_BY_ID, programFromPackage, recommend } from './packages';
import {
  dayOn,
  LEGACY_COUPLE_VERSIONS,
  libByName,
  planForDay,
  programWeek,
  versionAt,
  withVersion,
  type Program,
} from './program';

describe('packages', () => {
  it('names every exercise exactly as the library does (so charts and swaps work)', () => {
    const missing: string[] = [];
    for (const p of PACKAGES) {
      if (p.id === 'couple-5') continue; // built from the couple program's own slots
      for (const d of p.days) for (const it of d.items) if (!libByName(it.name)) missing.push(`${p.id}: ${it.name}`);
    }
    expect(missing).toEqual([]);
  });

  it('gives every package a unique id, at least two days, and valid weekdays', () => {
    expect(new Set(PACKAGES.map((p) => p.id)).size).toBe(PACKAGES.length);
    for (const p of PACKAGES) {
      expect(p.days.length).toBeGreaterThanOrEqual(2);
      for (const d of p.days) {
        expect(d.weekday).toBeGreaterThanOrEqual(0);
        expect(d.weekday).toBeLessThanOrEqual(6);
        expect(d.items.length).toBeGreaterThan(0);
      }
      expect(new Set(p.days.map((d) => d.weekday)).size).toBe(p.days.length);
    }
  });

  it('copies a package into a program with unique day and slot ids', () => {
    const prog = programFromPackage(PACKAGE_BY_ID.get('legs-4')!, '2026-12-21');
    const slotIds = prog.days.flatMap((d) => d.slots.map((s) => s.id));
    expect(new Set(slotIds).size).toBe(slotIds.length);
    expect(new Set(prog.days.map((d) => d.id)).size).toBe(prog.days.length);
    // A second copy never collides with the first.
    const again = programFromPackage(PACKAGE_BY_ID.get('legs-4')!, '2026-12-21');
    expect(again.days[0]!.id).not.toBe(prog.days[0]!.id);
    // Library data rides along: units, swaps, the muscle chart id.
    const squat = prog.days[0]!.slots[0]!;
    expect(squat.libId).toBeTruthy();
    expect(squat.alts.length).toBeGreaterThan(0);
    expect(squat.note).toMatch(/90/);
  });

  it('marks supersets: the first of a pair has no rest', () => {
    const prog = programFromPackage(PACKAGE_BY_ID.get('chest-4')!, '2026-12-21');
    const paired = prog.days.flatMap((d) => d.slots).filter((s) => s.group);
    expect(paired.length).toBeGreaterThan(0);
    const day = prog.days.find((d) => d.slots.some((s) => s.group))!;
    const i = day.slots.findIndex((s) => s.group);
    expect(day.slots[i]!.rest).toBe(0);
    expect(day.slots[i + 1]!.group).toBe(day.slots[i]!.group);
    expect(day.slots[i + 1]!.rest).toBeGreaterThan(0);
  });

  it('keeps timed and distance work in their own units', () => {
    const prog = programFromPackage(PACKAGE_BY_ID.get('athletic-4')!, '2026-12-21');
    const units = new Set(prog.days.flatMap((d) => d.slots.map((s) => s.unit ?? 'reps')));
    expect(units.size).toBeGreaterThan(1);
  });

  it('recommends by goal, days and equipment', () => {
    expect(recommend({ goal: 'fat-loss', days: 3, level: 'intermediate', setting: 'gym' })[0]!.id).toBe('cut-3');
    expect(recommend({ goal: 'general', days: 3, level: 'beginner', setting: 'dumbbells' })[0]!.setting).toBe('dumbbells');
    expect(recommend({ goal: 'general', days: 3, level: 'intermediate', setting: 'park' })[0]!.id).toBe('park-3');
    expect(recommend({ goal: 'athletic', days: 4, level: 'intermediate', setting: 'gym' })[0]!.id).toBe('athletic-4');
  });
});

describe('program weeks and rules', () => {
  const prog = programFromPackage(PACKAGE_BY_ID.get('legs-4')!, '2026-12-21');
  const first = prog.days[0]!;

  it('counts weeks from the start and repeats the block', () => {
    expect(programWeek(prog, '2026-12-21')).toEqual({ week: 1, cycle: 1 });
    expect(programWeek(prog, '2027-02-08')).toEqual({ week: 8, cycle: 1 });
    expect(programWeek(prog, '2027-02-15')).toEqual({ week: 1, cycle: 2 });
  });

  it('applies the lighter week, the heavier first lift and the deload', () => {
    const w1 = planForDay(prog, first.id, '2026-12-21')!;
    const w4 = planForDay(prog, first.id, '2027-01-11')!;
    const w6 = planForDay(prog, first.id, '2027-01-25')!;
    const w8 = planForDay(prog, first.id, '2027-02-08')!;
    expect(w1.slots[0]!.sets).toBe(4);
    expect(w4.slots.every((s) => s.sets <= 3)).toBe(true);
    expect([w6.slots[0]!.repLow, w6.slots[0]!.repHigh]).toEqual([w1.slots[0]!.repLow - 2, w1.slots[0]!.repHigh - 2]);
    expect(w6.slots[1]!.repLow).toBe(w1.slots[1]!.repLow); // only the first exercise
    expect(w8.slots.every((s) => s.sets <= 2)).toBe(true);
    // The program itself is never changed by a rule.
    expect(first.slots[0]!.sets).toBe(4);
  });

  it('finds the day scheduled on a date', () => {
    expect(dayOn(prog, '2026-12-21')?.id).toBe(first.id); // a Monday
    expect(dayOn(prog, '2026-12-23')).toBeUndefined(); // Wednesday: rest
  });
});

describe('program versions', () => {
  const a = { id: 'a', name: 'A', startWeek: '2026-01-05', days: [], updatedAt: 1 } as Program;
  const b = { ...a, id: 'b', name: 'B' };

  it('keeps earlier weeks on the version they had', () => {
    const v = withVersion([{ from: '2026-01-05', program: a }], b, '2026-03-02');
    expect(versionAt(v, '2026-02-23')?.id).toBe('a');
    expect(versionAt(v, '2026-03-02')?.id).toBe('b');
    expect(versionAt(v, '2025-12-29')).toBeUndefined();
  });

  it('replaces anything scheduled after the new start', () => {
    let v = withVersion([{ from: '2026-01-05', program: a }], b, '2026-03-09');
    v = withVersion(v, { ...a, id: 'c' }, '2026-03-02');
    expect(v.map((x) => x.program.id)).toEqual(['a', 'c']);
  });

  it('expresses the couple program exactly as before', () => {
    for (const w of ['2026-10-26', '2026-11-09', '2026-11-16', '2026-12-21']) {
      const days = versionAt(LEGACY_COUPLE_VERSIONS, w)!.days.map((d) => ({ id: d.id, slots: d.slots }));
      expect(days).toEqual(legacyDays(w));
    }
  });
});

const sess = (o: Partial<DuoSession>): DuoSession => ({
  key: 'k',
  profile: 'p',
  weekStart: '2026-12-21',
  day: 'd1',
  date: '2026-12-21',
  bodyweight: 70,
  exercises: [],
  deload: false,
  status: 'complete',
  startedAt: 0,
  updatedAt: 0,
  ...o,
});

describe('sessions with a plan snapshot', () => {
  const plan = {
    title: 'Day A',
    slots: [
      { id: 's1', name: 'Barbell Back Squat', sets: 2, repLow: 6, repHigh: 8, rest: 120, mult: 1, alts: [] },
      { id: 's2', name: 'Plank', sets: 1, repLow: 30, repHigh: 45, rest: 60, mult: 1, alts: [], unit: 'sec' as const },
    ],
  };

  it('uses its own snapshot, whatever the program says now', () => {
    expect(planOf(sess({ plan })).title).toBe('Day A');
    // Legacy sessions (no snapshot) still read the couple program of their week.
    expect(planOf(sess({ day: 'mon', weekStart: '2026-10-26' })).title).toBe(DUO_PROGRAM.mon.title);
  });

  it('counts timed sets as done but adds no kg × reps volume', () => {
    const s = sess({
      plan,
      exercises: [
        { slotId: 's1', name: 'Barbell Back Squat', sets: [{ weight: 100, reps: 8, confirmedAt: 1 }, { weight: 100, reps: 8, confirmedAt: 2 }] },
        { slotId: 's2', name: 'Plank', sets: [{ weight: 0, reps: 40, confirmedAt: 3 }] },
      ],
    } as Partial<DuoSession>);
    const st = sessionStats(s, false);
    expect(st.done).toBe(3);
    expect(st.complete).toBe(true);
    expect(st.volume).toBe(1600);
  });

  it('scores a week against the program days given', () => {
    const days = [{ id: 'd1', slots: plan.slots }, { id: 'd2', slots: plan.slots }];
    const full = sess({
      plan,
      exercises: [
        { slotId: 's1', name: 'Barbell Back Squat', sets: [{ weight: 100, reps: 8, confirmedAt: 1 }, { weight: 100, reps: 8, confirmedAt: 2 }] },
        { slotId: 's2', name: 'Plank', sets: [{ weight: 0, reps: 40, confirmedAt: 3 }] },
      ],
    } as Partial<DuoSession>);
    const one = weekScore([full], false, days);
    expect(one.planned).toBe(6);
    expect(one.perfect).toBe(false);
    const both = weekScore([full, { ...full, key: 'k2', day: 'd2' }], false, days);
    expect(both.perfect).toBe(true);
    expect(both.points).toBe(6 + 20 + 20);
  });
});

describe('the board with more than two people', () => {
  const ws = (points: number, relVolume = 0): WeekScore => ({
    sets: 0, planned: 0, sessionsComplete: 0, perfect: false, points, volume: 0, relVolume, completionPct: 0,
  });

  it('picks the most points, then relative volume; a full tie has no winner', () => {
    expect(winnerOf({ a: ws(10), b: ws(30), c: ws(20) })).toBe('b');
    expect(winnerOf({ a: ws(30, 2), b: ws(30, 3), c: ws(5) })).toBe('b');
    expect(winnerOf({ a: ws(30, 2), b: ws(30, 2) })).toBeNull();
    expect(winnerOf({ a: ws(0), b: ws(0), c: ws(0) })).toBeNull();
  });

  it('runs a season for three people on their own programs', () => {
    const slot = { id: 'x', name: 'Barbell Back Squat', sets: 1, repLow: 5, repHigh: 5, rest: 60, mult: 1, alts: [] };
    const done = (profile: string, weekStart: string, day: string) =>
      sess({
        key: `${profile}:${weekStart}:${day}`,
        profile,
        weekStart,
        day,
        date: weekStart,
        plan: { title: day, slots: [slot] },
        exercises: [{ slotId: 'x', name: 'Barbell Back Squat', sets: [{ weight: 50, reps: 5, confirmedAt: 1 }] }],
      } as Partial<DuoSession>);
    const sessions = [done('a', '2026-12-07', 'a1'), done('b', '2026-12-07', 'b1'), done('b', '2026-12-07', 'b2'), done('c', '2026-12-14', 'c1')];
    const daysFor = (p: string) => (p === 'b' ? [{ id: 'b1', slots: [slot] }, { id: 'b2', slots: [slot] }] : [{ id: `${p}1`, slots: [slot] }]);
    const season = buildSeason(sessions, '2026-12-07', '2026-12-21', [], ['a', 'b', 'c'], daysFor);
    expect(season.weeks.map((w) => w.winner)).toEqual(['b', 'c', null]);
    expect(season.wins).toEqual({ a: 0, b: 1, c: 1 });
    expect(season.leader).toBe('b'); // equal wins, more points
    expect(season.streak.a!.best).toBe(1);
  });
});
