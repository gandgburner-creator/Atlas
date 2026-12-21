import { db } from './schema';
import { PROFILE_NAME, PROFILES, type Profile } from '../domain/duo';
import type { Answers } from '../domain/packages';
import { LEGACY_COUPLE_VERSIONS, newId, type Program, type ProgramVersion, versionAt, withVersion } from '../domain/program';

/**
 * The people who train on this phone (and, once linked, in the household),
 * and each one's program. Profiles and programs travel between linked phones
 * so the in-session switch and the leaderboard see everyone.
 */

export interface ProfileDef {
  id: Profile;
  name: string;
  /** Index into PROFILE_COLORS. */
  color: number;
  /** Starting bodyweight, until the first weigh-in. */
  bodyweight?: number;
  answers?: Answers;
  updatedAt: number;
}

/** From the sketchbook palette: the accent, the green, fountain-pen blue, then pencil. */
export const PROFILE_COLORS = ['var(--accent-base)', 'var(--success)', 'var(--pen)', 'var(--ink-muted)'];
export const colorOf = (p: ProfileDef | undefined) => PROFILE_COLORS[(p?.color ?? 0) % PROFILE_COLORS.length]!;

const KEY = 'profiles';
const listeners = new Set<() => void>();
export function onProfilesChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const changed = () => listeners.forEach((cb) => cb());

export async function getProfiles(): Promise<ProfileDef[]> {
  return ((await db.config.get(KEY))?.value as ProfileDef[] | undefined) ?? [];
}

async function save(list: ProfileDef[]): Promise<void> {
  await db.config.put({ key: KEY, value: list });
}

/**
 * Phones that were already in use (a profile chosen, or couple sessions
 * logged) get Ghaith and Gaby as profiles, exactly as before. A new phone
 * starts with nobody and meets the welcome flow.
 */
export async function ensureProfiles(storedProfile: string | null): Promise<ProfileDef[]> {
  return db.transaction('rw', db.config, db.duoSessions, async () => {
    const cur = await getProfiles();
    if (cur.length) return cur;
    const legacy = storedProfile === 'ghaith' || storedProfile === 'gaby' || (await db.duoSessions.count()) > 0;
    if (!legacy) return cur;
    const seeded = PROFILES.map((id, i) => ({ id, name: PROFILE_NAME[id]!, color: i, updatedAt: 1 }));
    await save(seeded);
    return seeded;
  });
}

export async function addProfile(name: string, extra: Partial<ProfileDef> = {}): Promise<ProfileDef> {
  const p = await db.transaction('rw', db.config, async () => {
    const cur = await getProfiles();
    const used = new Set(cur.map((x) => x.color));
    const color = [0, 1, 2, 3].find((c) => !used.has(c)) ?? cur.length % PROFILE_COLORS.length;
    const def: ProfileDef = { id: newId('p'), name: name.trim(), color, ...extra, updatedAt: Date.now() };
    await save([...cur, def]);
    return def;
  });
  changed();
  return p;
}

export async function updateProfile(id: Profile, patch: Partial<Omit<ProfileDef, 'id'>>): Promise<void> {
  await db.transaction('rw', db.config, async () => {
    const cur = await getProfiles();
    await save(cur.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)));
  });
  changed();
}

/** Another phone's list: union by id, the newer copy of each person wins. Fires no change event. */
export async function applyRemoteProfiles(remote: ProfileDef[]): Promise<boolean> {
  return db.transaction('rw', db.config, async () => {
    const cur = await getProfiles();
    const map = new Map(cur.map((p) => [p.id, p]));
    let diff = false;
    for (const r of remote) {
      const l = map.get(r.id);
      if (!l || r.updatedAt > l.updatedAt) {
        map.set(r.id, r);
        diff = true;
      }
    }
    if (diff) await save([...map.values()]);
    return diff;
  });
}

// ── Programs ──────────────────────────────────────────────────────────────

const progKey = (p: Profile) => `program:${p}`;

export async function getProgramVersions(p: Profile): Promise<ProgramVersion[]> {
  const stored = (await db.config.get(progKey(p)))?.value as ProgramVersion[] | undefined;
  if (stored?.length) return stored;
  // Ghaith and Gaby were on the couple program before programs were editable.
  return PROFILES.includes(p) ? LEGACY_COUPLE_VERSIONS : [];
}

export async function getProgram(p: Profile, weekStart: string): Promise<Program | undefined> {
  return versionAt(await getProgramVersions(p), weekStart);
}

/** Use `program` from the week of `from` on. Earlier weeks keep what they had. */
export async function setProgram(p: Profile, program: Program, from: string): Promise<void> {
  await db.transaction('rw', db.config, async () => {
    const cur = await getProgramVersions(p);
    await db.config.put({ key: progKey(p), value: withVersion(cur, { ...program, updatedAt: Date.now() }, from) });
  });
  changed();
}

const stampOf = (vs: ProgramVersion[]) => Math.max(0, ...vs.map((v) => v.program.updatedAt));

/** Another phone's program history for a person, if it was edited more recently. */
export async function applyRemoteProgram(p: Profile, remote: ProgramVersion[]): Promise<boolean> {
  return db.transaction('rw', db.config, async () => {
    const cur = (await db.config.get(progKey(p)))?.value as ProgramVersion[] | undefined;
    if (cur && stampOf(cur) >= stampOf(remote)) return false;
    await db.config.put({ key: progKey(p), value: remote });
    return true;
  });
}

/** Every stored program history, for the sync layer to send. */
export async function storedPrograms(): Promise<{ profile: Profile; versions: ProgramVersion[] }[]> {
  const rows = await db.config.where('key').startsWith('program:').toArray();
  return rows.map((r) => ({ profile: r.key.slice('program:'.length), versions: r.value as ProgramVersion[] }));
}
