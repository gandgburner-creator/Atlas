import type { ISODate } from '../db/schema';
import { DAY_KEYS, programFor, type AltDef, type DayKey, type SlotDef } from './duo';
import { LIB_BY_ID, LIBRARY, type LibExercise, type RepUnit } from './exerciseLibrary';
import { addDays, daysBetween, fromISODate, weekStartOf } from './time';

/**
 * A person's training program: the days of their week and what each one
 * holds. Pure data, no storage.
 *
 * Programs are kept as VERSIONS, each starting on a Monday. Editing a
 * program writes a new version from this week on, and every session snapshots
 * the plan it was started with, so neither an edit nor a switch to another
 * package can ever rewrite a finished week or its score.
 */

export interface ProgramDay {
  id: string;
  title: string;
  /** 0 = Monday … 6 = Sunday; null = any day ("next up"). */
  weekday: number | null;
  slots: SlotDef[];
}

/** Something that changes in certain weeks of a package (a lighter week, a deload). */
export interface WeekRule {
  weeks: number[];
  note: string;
  /** Cap on sets per exercise that week. */
  setCap?: number;
  /** Lower the first exercise's rep range by this much that week (heavier work). */
  firstRepShift?: number;
}

export interface Program {
  id: string;
  name: string;
  packageId?: string;
  /** Monday the program (as a whole) was started: week 1. */
  startWeek: ISODate;
  /** Length of a cycle in weeks, if the package has one. */
  weeks?: number;
  rules?: WeekRule[];
  notes?: string[];
  days: ProgramDay[];
  updatedAt: number;
}

export interface ProgramVersion {
  /** Monday this version applies from. */
  from: ISODate;
  program: Program;
}

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** 0 = Monday … 6 = Sunday, from a local date. */
export function weekdayOf(date: ISODate): number {
  return (fromISODate(date).getDay() + 6) % 7;
}

/** The version in force for a week, or undefined before the first one. */
export function versionAt(versions: ProgramVersion[], weekStart: ISODate): Program | undefined {
  let pick: ProgramVersion | undefined;
  for (const v of [...versions].sort((a, b) => a.from.localeCompare(b.from))) if (v.from <= weekStart) pick = v;
  return pick?.program;
}

/** Replace everything from `from` onwards with `program`; earlier weeks keep theirs. */
export function withVersion(versions: ProgramVersion[], program: Program, from: ISODate): ProgramVersion[] {
  return [...versions.filter((v) => v.from < from), { from, program }].sort((a, b) => a.from.localeCompare(b.from));
}

/** 1-based week of the program; repeats when the package has a fixed length. */
export function programWeek(p: Program, weekStart: ISODate): { week: number; cycle: number } {
  const n = Math.floor(daysBetween(p.startWeek, weekStart) / 7) + 1;
  if (!p.weeks || n < 1) return { week: Math.max(1, n), cycle: 1 };
  return { week: ((n - 1) % p.weeks) + 1, cycle: Math.floor((n - 1) / p.weeks) + 1 };
}

export function ruleFor(p: Program, weekStart: ISODate): WeekRule | undefined {
  const { week } = programWeek(p, weekStart);
  return p.rules?.find((r) => r.weeks.includes(week));
}

/** The day's plan as it applies in a given week, ready to snapshot into a session. */
export function planForDay(p: Program, dayId: string, weekStart: ISODate): { title: string; slots: SlotDef[] } | undefined {
  const day = p.days.find((d) => d.id === dayId);
  if (!day) return undefined;
  const rule = ruleFor(p, weekStart);
  const slots = day.slots.map((s, i) => {
    let next = s;
    if (rule?.setCap && s.sets > rule.setCap) next = { ...next, sets: rule.setCap };
    if (rule?.firstRepShift && i === 0 && (s.unit ?? 'reps') === 'reps') {
      next = {
        ...next,
        repLow: Math.max(1, s.repLow - rule.firstRepShift),
        repHigh: Math.max(2, s.repHigh - rule.firstRepShift),
      };
    }
    return next;
  });
  return { title: day.title, slots };
}

/** The program day scheduled on a date, if any. */
export function dayOn(p: Program, date: ISODate): ProgramDay | undefined {
  const wd = weekdayOf(date);
  return p.days.find((d) => d.weekday === wd);
}

export function dateOfProgramDay(weekStart: ISODate, day: ProgramDay): ISODate | null {
  return day.weekday === null ? null : addDays(weekStart, day.weekday);
}

export function daySets(day: { slots: SlotDef[] }): number {
  return day.slots.reduce((n, s) => n + s.sets, 0);
}

// ── The two-person program, as a program ──────────────────────────────────

const LEGACY_WEEKDAY: Record<DayKey, number> = { mon: 0, tue: 1, wed: 2, thu: 3, sat: 5 };

function legacyProgram(weekStart: ISODate, from: ISODate): Program {
  const prog = programFor(weekStart);
  return {
    id: 'couple',
    name: 'Atlas couple program',
    packageId: 'couple-5',
    startWeek: from,
    days: DAY_KEYS.map((d) => ({ id: d, title: prog[d].title, weekday: LEGACY_WEEKDAY[d], slots: prog[d].slots })),
    updatedAt: 0,
  };
}

/**
 * The program Ghaith and Gaby were already on, in its two versions. Its day
 * ids are the old ones (mon, tue…) so every session already logged stays
 * attached to the same day.
 */
export const LEGACY_COUPLE_VERSIONS: ProgramVersion[] = [
  { from: '2000-01-03', program: legacyProgram('2026-10-19', '2026-10-19') },
  { from: '2026-11-16', program: legacyProgram('2026-11-16', '2026-10-19') },
];

// ── Building a program from library exercises ─────────────────────────────

const byName = new Map(LIBRARY.map((e) => [e.name.toLowerCase(), e]));

export function libByName(name: string): LibExercise | undefined {
  return byName.get(name.toLowerCase());
}

/**
 * Sensible swaps for an exercise: same body part and the same main movement,
 * a different exercise, preferring other equipment so a busy machine always
 * has a way round it.
 */
export function altsFor(e: LibExercise, max = 4): AltDef[] {
  const main = e.angles[0];
  return LIBRARY.filter((x) => x.id !== e.id && x.group === e.group && x.angles.includes(main ?? ''))
    .sort((a, b) => Number(a.equip === e.equip) - Number(b.equip === e.equip))
    .slice(0, max)
    .map((x) => ({ name: x.name, mult: x.mult, bodyweight: x.bodyweight }));
}

let seq = 0;
export function newId(prefix = ''): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 5)}${seq.toString(36)}`;
}

export function slotFromLib(
  e: LibExercise,
  id: string,
  o: { sets?: number; repLow?: number; repHigh?: number; rest?: number; group?: string; note?: string } = {},
): SlotDef {
  return {
    id,
    name: e.name,
    sets: o.sets ?? 3,
    repLow: o.repLow ?? e.repLow,
    repHigh: o.repHigh ?? e.repHigh,
    rest: o.rest ?? e.rest,
    mult: e.mult,
    bodyweight: e.bodyweight || undefined,
    perLeg: e.mult === 4 || undefined,
    unit: e.unit === 'reps' ? undefined : e.unit,
    libId: e.id,
    group: o.group,
    note: o.note,
    alts: altsFor(e),
  };
}

export function unitLabel(u: RepUnit | undefined, n?: number): string {
  if (u === 'sec') return 's';
  if (u === 'm') return 'm';
  if (u === 'min') return 'min';
  return n === 1 ? 'rep' : 'reps';
}

/** Library ids of a day's exercises, for the muscle/angle chart. */
export function picksOf(slots: SlotDef[]): { libId: string; sets: number }[] {
  return slots
    .map((s) => ({ libId: s.libId ?? libByName(s.name)?.id ?? '', sets: s.sets }))
    .filter((p) => p.libId && LIB_BY_ID.has(p.libId));
}

export const thisMonday = (today: ISODate) => weekStartOf(today);
