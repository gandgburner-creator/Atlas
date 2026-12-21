import { db, type DuoCustomSlot, type DuoSession, type DuoSet, type DuoWeight, type ISODate } from './schema';
import {
  DEFAULT_BODYWEIGHT,
  EMPTY_PREFS,
  SEASON_1_START,
  SEED_BODYWEIGHT,
  SEED_DATE,
  sessionKey,
  type DuoPrefs,
  type Profile,
  type SlotDef,
} from '../domain/duo';
import { getProfiles } from './profiles';

// ── Change events (the sync layer listens; nothing else needs to) ─────────

const listeners = new Set<() => void>();
export function onDuoChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function changed(): void {
  listeners.forEach((cb) => cb());
}

/**
 * Data layer for the two-person program. Every read and write goes through
 * this file, so moving to a shared backend means replacing these functions
 * and nothing else. Records already carry deterministic keys for that.
 */

// ── Which profile this device is ──────────────────────────────────────────

const PROFILE_KEY = 'atlas.profile';

export function getStoredProfile(): Profile | null {
  try {
    return localStorage.getItem(PROFILE_KEY) || null;
  } catch {
    return null;
  }
}

const OWNER_KEY = 'atlas.owner';

/**
 * Whose phone this is, fixed the first time a profile is chosen. The phone's
 * own weight log (the one Atlas already has) belongs to the owner; the other
 * person, when logged from this phone, keeps theirs in duoWeights.
 */
export function getOwner(): Profile {
  try {
    const v = localStorage.getItem(OWNER_KEY);
    if (v) return v;
  } catch {
    /* fall through */
  }
  return getStoredProfile() ?? 'ghaith';
}

export function storeProfile(p: Profile): void {
  try {
    if (!localStorage.getItem(OWNER_KEY)) localStorage.setItem(OWNER_KEY, p);
    localStorage.setItem(PROFILE_KEY, p);
  } catch {
    /* private mode: the choice just isn't remembered */
  }
}

// ── Bodyweight ────────────────────────────────────────────────────────────

/**
 * Ghaith's bodyweight is Atlas's existing weight log; Gaby's lives in
 * duoWeights. Seeds are idempotent (fixed keys), so a double effect is safe.
 */
export async function ensureDuoSeed(): Promise<void> {
  if (!getStoredProfile()) return; // nobody chosen yet; seeded right after the gate
  const owner = getOwner();
  // Only the original couple had seed weights; anyone else starts from their own first weigh-in.
  if (owner !== 'ghaith' && owner !== 'gaby') return;
  const other: Profile = owner === 'ghaith' ? 'gaby' : 'ghaith';
  await db.transaction('rw', db.weightLogs, db.duoWeights, async () => {
    if ((await db.weightLogs.count()) === 0) {
      const now = Date.now();
      await db.weightLogs.put({ date: SEED_DATE, kg: SEED_BODYWEIGHT[owner]!, createdAt: now, updatedAt: now });
    }
    const k = `${other}:${SEED_DATE}`;
    if (!(await db.duoWeights.get(k))) {
      await db.duoWeights.put({ key: k, profile: other, date: SEED_DATE, kg: SEED_BODYWEIGHT[other]!, updatedAt: Date.now() });
    }
  });
}

export async function weightSeries(p: Profile): Promise<{ date: ISODate; kg: number }[]> {
  if (p === getOwner()) {
    return (await db.weightLogs.orderBy('date').toArray()).map((w) => ({ date: w.date, kg: w.kg }));
  }
  return (await db.duoWeights.where('profile').equals(p).sortBy('date')).map((w) => ({ date: w.date, kg: w.kg }));
}

/** Latest log on or before `date`; before the first log, the first log. */
export async function bodyweightOn(p: Profile, date: ISODate): Promise<number> {
  const all = await weightSeries(p);
  if (!all.length) {
    const def = (await getProfiles()).find((x) => x.id === p);
    return def?.bodyweight ?? SEED_BODYWEIGHT[p] ?? DEFAULT_BODYWEIGHT;
  }
  let pick = all[0]!;
  for (const w of all) if (w.date <= date) pick = w;
  return pick.kg;
}

export async function logBodyweight(p: Profile, date: ISODate, kg: number): Promise<void> {
  const now = Date.now();
  if (p === getOwner()) {
    const existing = await db.weightLogs.get(date);
    await db.weightLogs.put({ date, kg, createdAt: existing?.createdAt ?? now, updatedAt: now });
  } else {
    await db.duoWeights.put({ key: `${p}:${date}`, profile: p, date, kg, updatedAt: now } as DuoWeight);
  }
  changed();
}

// ── Sessions ──────────────────────────────────────────────────────────────

/**
 * Open the week's session for a program day, or return the one that exists.
 * `plan` is the day as it applies this week; it is stored with the session so
 * a later edit to the program never changes what this session was.
 */
export async function startDuoSession(
  profile: Profile,
  weekStart: ISODate,
  day: string,
  date: ISODate,
  deload: boolean,
  plan?: { title: string; slots: SlotDef[] },
): Promise<DuoSession> {
  const key = sessionKey(profile, weekStart, day);
  const bodyweight = await bodyweightOn(profile, date);
  return db.transaction('rw', db.duoSessions, async () => {
    const existing = await db.duoSessions.get(key);
    if (existing) return existing;
    const s: DuoSession = {
      key, profile, weekStart, day, date, bodyweight, ...(plan ? { plan } : {}),
      exercises: [], deload, status: 'in_progress', startedAt: Date.now(), updatedAt: Date.now(),
    };
    await db.duoSessions.put(s);
    return s;
  });
}

/** Atomic read-modify-write, so rapid taps can't overwrite each other. */
async function mutate(key: string, fn: (s: DuoSession) => void): Promise<void> {
  await db.transaction('rw', db.duoSessions, async () => {
    const s = await db.duoSessions.get(key);
    if (!s) return;
    fn(s);
    s.updatedAt = Date.now();
    await db.duoSessions.put(s);
  });
  changed();
}

/** Saved the instant it's confirmed. Re-confirming an edited set overwrites it. */
export function confirmDuoSet(
  key: string,
  slotId: string,
  name: string,
  index: number,
  set: Omit<DuoSet, 'confirmedAt'>,
): Promise<void> {
  return mutate(key, (s) => {
    let ex = s.exercises.find((e) => e.slotId === slotId);
    if (!ex) {
      ex = { slotId, name, sets: [] };
      s.exercises.push(ex);
    }
    while (ex.sets.length <= index) ex.sets.push(null);
    ex.sets[index] = { ...set, confirmedAt: Date.now() };
    if (s.status === 'complete') s.status = 'in_progress';
  });
}

const hasSets = (s: DuoSession, slotId: string) =>
  (s.exercises.find((e) => e.slotId === slotId)?.sets ?? []).some(Boolean);

/** Drop a program exercise from this session. Refused once it has logged sets: those are real. */
export function removeSlot(key: string, slotId: string): Promise<void> {
  return mutate(key, (s) => {
    if (hasSets(s, slotId) || (s.removedSlots ?? []).includes(slotId)) return;
    s.removedSlots = [...(s.removedSlots ?? []), slotId];
  });
}

export function restoreSlot(key: string, slotId: string): Promise<void> {
  return mutate(key, (s) => {
    s.removedSlots = (s.removedSlots ?? []).filter((x) => x !== slotId);
  });
}

/** Add an exercise to this session (it gets the next free x-id). */
export function addExtra(key: string, slot: Omit<DuoCustomSlot, 'id'>): Promise<void> {
  return mutate(key, (s) => {
    const n = (s.extras ?? []).reduce((m, x) => Math.max(m, Number(x.id.slice(1)) || 0), 0) + 1;
    s.extras = [...(s.extras ?? []), { ...slot, id: `x${n}` }];
  });
}

export function removeExtra(key: string, id: string): Promise<void> {
  return mutate(key, (s) => {
    if (hasSets(s, id)) return;
    s.extras = (s.extras ?? []).filter((x) => x.id !== id);
    s.exercises = s.exercises.filter((e) => e.slotId !== id);
  });
}

export function setExtraSets(key: string, id: string, sets: number): Promise<void> {
  return mutate(key, (s) => {
    s.extras = (s.extras ?? []).map((x) => (x.id === id ? { ...x, sets: Math.max(1, Math.min(8, sets)) } : x));
  });
}

export function setDuoNote(key: string, note: string): Promise<void> {
  return mutate(key, (s) => {
    s.note = note || undefined;
  });
}

/** Undo an accidental Finish: back to in-progress with every logged set intact. */
export function reopenDuoSession(key: string): Promise<void> {
  return mutate(key, (s) => {
    s.status = 'in_progress';
    s.endedAt = undefined;
  });
}

/** Ends a session early or on time. A session with nothing confirmed is discarded. */
export async function finishDuoSession(key: string): Promise<void> {
  await db.transaction('rw', db.duoSessions, async () => {
    const s = await db.duoSessions.get(key);
    if (!s) return;
    const any = s.exercises.some((e) => e.sets.some(Boolean));
    if (!any) {
      await db.duoSessions.delete(key);
      return;
    }
    s.status = 'complete';
    s.endedAt = Date.now();
    s.updatedAt = Date.now();
    await db.duoSessions.put(s);
  });
  changed();
}

// ── Custom workouts ───────────────────────────────────────────────────────

/**
 * Open a custom workout. The key ends in a shared id, so the same workout
 * opened for the other person (the in-session toggle) is the same id on both
 * sides, and opening it twice returns the same session.
 */
export async function startCustomSession(
  profile: Profile,
  weekStart: ISODate,
  date: ISODate,
  name: string,
  plan: DuoCustomSlot[],
  customId: string = Date.now().toString(36),
): Promise<DuoSession> {
  const key = `${profile}:${weekStart}:custom:${customId}`;
  const bodyweight = await bodyweightOn(profile, date);
  const out = await db.transaction('rw', db.duoSessions, async () => {
    const existing = await db.duoSessions.get(key);
    if (existing) return existing;
    const s: DuoSession = {
      key, profile, weekStart, day: 'custom', date, bodyweight, customName: name, customPlan: plan,
      exercises: [], deload: false, status: 'in_progress', startedAt: Date.now(), updatedAt: Date.now(),
    };
    await db.duoSessions.put(s);
    return s;
  });
  return out;
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  plan: DuoCustomSlot[];
}

const templatesKey = (p: Profile) => `duoTemplates:${p}`;

export async function getTemplates(p: Profile): Promise<WorkoutTemplate[]> {
  return ((await db.config.get(templatesKey(p)))?.value as WorkoutTemplate[] | undefined) ?? [];
}

export function saveTemplate(p: Profile, t: WorkoutTemplate): Promise<void> {
  return db.transaction('rw', db.config, async () => {
    const cur = ((await db.config.get(templatesKey(p)))?.value as WorkoutTemplate[] | undefined) ?? [];
    await db.config.put({ key: templatesKey(p), value: [...cur.filter((x) => x.id !== t.id), t] });
  });
}

export function deleteTemplate(p: Profile, id: string): Promise<void> {
  return db.transaction('rw', db.config, async () => {
    const cur = ((await db.config.get(templatesKey(p)))?.value as WorkoutTemplate[] | undefined) ?? [];
    await db.config.put({ key: templatesKey(p), value: cur.filter((x) => x.id !== id) });
  });
}

// ── Preferences, deload, season ───────────────────────────────────────────

const prefsKey = (p: Profile) => `duoPrefs:${p}`;

export async function getPrefs(p: Profile): Promise<DuoPrefs> {
  const row = await db.config.get(prefsKey(p));
  const v = (row?.value ?? {}) as Partial<DuoPrefs>;
  return { ...EMPTY_PREFS, swaps: v.swaps ?? {}, steps: v.steps ?? {}, rests: v.rests ?? {}, updatedAt: v.updatedAt };
}

/** Another phone's preferences, if newer. Does not fire a change event. */
export async function applyPrefs(p: Profile, remote: DuoPrefs): Promise<void> {
  await db.transaction('rw', db.config, async () => {
    const row = await db.config.get(prefsKey(p));
    const local = (row?.value ?? {}) as Partial<DuoPrefs>;
    if ((remote.updatedAt ?? 0) <= (local.updatedAt ?? 0)) return;
    await db.config.put({ key: prefsKey(p), value: remote });
  });
}

export function updatePrefs(p: Profile, fn: (x: DuoPrefs) => DuoPrefs): Promise<void> {
  return db.transaction('rw', db.config, async () => {
    const row = await db.config.get(prefsKey(p));
    const v = (row?.value ?? {}) as Partial<DuoPrefs>;
    const cur: DuoPrefs = { swaps: v.swaps ?? {}, steps: v.steps ?? {}, rests: v.rests ?? {} };
    await db.config.put({ key: prefsKey(p), value: { ...fn(cur), updatedAt: Date.now() } });
  }).then(changed);
}

export async function getDeloadWeeks(): Promise<string[]> {
  return ((await db.config.get('duoDeloadWeeks'))?.value as string[] | undefined) ?? [];
}

export function toggleDeload(weekStart: ISODate): Promise<void> {
  return db.transaction('rw', db.config, async () => {
    const cur = ((await db.config.get('duoDeloadWeeks'))?.value as string[] | undefined) ?? [];
    const next = cur.includes(weekStart) ? cur.filter((w) => w !== weekStart) : [...cur, weekStart];
    await db.config.put({ key: 'duoDeloadWeeks', value: next });
    await db.config.put({ key: SHARED_STAMP, value: Date.now() });
  }).then(changed);
}

export async function getSeasonStart(): Promise<ISODate> {
  return ((await db.config.get('duoSeasonStart'))?.value as string | undefined) ?? SEASON_1_START;
}

/** Resets the scoreboard only: every session and every log stays. */
export function setSeasonStart(date: ISODate): Promise<void> {
  return db.transaction('rw', db.config, async () => {
    await db.config.put({ key: 'duoSeasonStart', value: date });
    await db.config.put({ key: SHARED_STAMP, value: Date.now() });
  }).then(changed);
}

// ── Shared settings and linking ───────────────────────────────────────────

const SHARED_STAMP = 'duoSharedStamp';

export interface SharedConfig {
  deloadWeeks: string[];
  seasonStart: ISODate;
  updatedAt: number;
}

/** Null until deload or the season has actually been changed on this phone. */
export async function getSharedConfig(): Promise<SharedConfig | null> {
  const stamp = ((await db.config.get(SHARED_STAMP))?.value as number | undefined) ?? 0;
  if (!stamp) return null;
  return { deloadWeeks: await getDeloadWeeks(), seasonStart: await getSeasonStart(), updatedAt: stamp };
}

/** Apply another phone's settings if they are newer. Does not fire a change event. */
export async function applySharedConfig(c: SharedConfig): Promise<void> {
  await db.transaction('rw', db.config, async () => {
    const stamp = ((await db.config.get(SHARED_STAMP))?.value as number | undefined) ?? 0;
    if (c.updatedAt <= stamp) return;
    await db.config.put({ key: 'duoDeloadWeeks', value: c.deloadWeeks });
    await db.config.put({ key: 'duoSeasonStart', value: c.seasonStart });
    await db.config.put({ key: SHARED_STAMP, value: c.updatedAt });
  });
}

const HOUSEHOLD_KEY = 'atlas.household';
export function getHousehold(): string | null {
  try {
    return localStorage.getItem(HOUSEHOLD_KEY);
  } catch {
    return null;
  }
}
export function setHousehold(code: string | null): void {
  try {
    if (code) localStorage.setItem(HOUSEHOLD_KEY, code);
    else localStorage.removeItem(HOUSEHOLD_KEY);
  } catch {
    /* private mode: link just isn't remembered */
  }
}
export const validHousehold = (c: string): boolean => /^[A-Za-z0-9_-]{12,64}$/.test(c);

export type SyncStatus = 'off' | 'connecting' | 'synced' | 'error';
let status: SyncStatus = 'off';
const statusListeners = new Set<() => void>();
let detail = '';
let lastOk = 0;
export const getSyncStatus = (): SyncStatus => status;
/** Why the last attempt failed, and when it last worked: shown on the sync card. */
export const getSyncDetail = (): { detail: string; lastOk: number } => ({ detail, lastOk });
export function setSyncStatus(s: SyncStatus, why?: string): void {
  status = s;
  if (s === 'synced') lastOk = Date.now();
  detail = s === 'error' ? why ?? 'unknown' : '';
  statusListeners.forEach((cb) => cb());
}
export function onSyncStatus(cb: () => void): () => void {
  statusListeners.add(cb);
  return () => statusListeners.delete(cb);
}

let stop: (() => void) | null = null;

/** Start (or restart) syncing for the linked household. The SDK loads only now, so an unlinked phone never pays for it. */
export async function startSyncIfLinked(): Promise<void> {
  const code = getHousehold();
  stop?.();
  stop = null;
  if (!code) {
    setSyncStatus('off');
    return;
  }
  setSyncStatus('connecting');
  try {
    const { startSync } = await import('../sync');
    stop = await startSync(code, setSyncStatus);
  } catch (e) {
    setSyncStatus('error', errWhy(e));
  }
}

export const errWhy = (e: unknown): string => {
  const x = e as { code?: string; message?: string };
  return x?.code ?? x?.message ?? 'unknown';
};
