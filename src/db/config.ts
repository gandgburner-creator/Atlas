import { db, type Workout, type WorkoutExercise } from './schema';
import { DEFAULT_TONE, type ToneId } from '../alarm';
import { DEFAULT_RAMP, type RampConfig } from '../domain/ramp';
import {
  DEFAULT_MODULE_FLAGS,
  type CommitmentOverrides,
  type ModuleFlags,
} from '../domain/commitments';
import { isBonus } from '../domain/bonus';
import {
  advanceAfterSession,
  hasLoggedSets,
  overrideToSession,
  passRestDays,
  pointerFromHistory,
} from '../domain/training';

/**
 * Typed doors onto the config KV table. Everything the user can change
 * without editing code lives here — that is the point of the app.
 */

async function get<T>(key: string): Promise<T | undefined> {
  const row = await db.config.get(key);
  return row?.value as T | undefined;
}

async function set<T>(key: string, value: T): Promise<void> {
  await db.config.put({ key, value });
}

// ── Sleep ramp (slice 1 — untouched) ──────────────────────────────────────

export async function getRamp(): Promise<RampConfig | undefined> {
  const stored = await get<Partial<RampConfig>>('ramp');
  if (!stored?.startDate) return undefined;
  // Merge over defaults so a ramp written by an older build still loads.
  return {
    startDate: stored.startDate,
    baselineWake: stored.baselineWake ?? DEFAULT_RAMP.baselineWake,
    steps: stored.steps ?? DEFAULT_RAMP.steps,
    repeats: stored.repeats ?? [],
  };
}

export async function saveRamp(ramp: RampConfig): Promise<void> {
  await set('ramp', ramp);
}

/** First run: record the start date and seed the default six-week ramp. */
export async function initRamp(startDate: string): Promise<RampConfig> {
  const ramp: RampConfig = { ...DEFAULT_RAMP, startDate };
  await saveRamp(ramp);
  return ramp;
}

// ── First run ─────────────────────────────────────────────────────────────

/**
 * Whether the intro has been shown. Anyone who already has a ramp is treated
 * as having seen it — an existing user must never be handed a tutorial for an
 * app they've been using for weeks.
 */
export async function getTutorialSeen(): Promise<boolean> {
  if (await get<boolean>('tutorialSeen')) return true;
  return Boolean(await get<unknown>('ramp'));
}

export function setTutorialSeen(seen: boolean): Promise<void> {
  return set('tutorialSeen', seen);
}

// ── Commitments ───────────────────────────────────────────────────────────

export function getCommitmentOverrides(): Promise<CommitmentOverrides | undefined> {
  return get<CommitmentOverrides>('commitmentOverrides');
}

export function saveCommitmentOverrides(o: CommitmentOverrides): Promise<void> {
  return set('commitmentOverrides', o);
}

// Rapid taps on the settings steppers issue overlapping read-modify-writes;
// chaining them keeps every tap's increment instead of the last read winning.
let overrideQueue: Promise<unknown> = Promise.resolve();

export function updateCommitmentOverride(
  id: string,
  patch: (current: { week?: number; disabled?: boolean }) => {
    week?: number;
    disabled?: boolean;
  },
): Promise<void> {
  const run = overrideQueue.then(async () => {
    const stored = (await getCommitmentOverrides()) ?? {};
    const cur = stored[id as keyof CommitmentOverrides] ?? {};
    await saveCommitmentOverrides({
      ...stored,
      [id]: { ...cur, ...patch(cur) },
    });
  });
  overrideQueue = run.catch(() => undefined);
  return run;
}

// ── Module flags ──────────────────────────────────────────────────────────

/**
 * Work, craft, life, photos, insight and the weekly letter — all off by
 * default. Flipping one back on is instant and touches no other state: the
 * module's own data, ramp week, and overrides were never deleted, only
 * excluded while off.
 */
export async function getModuleFlags(): Promise<ModuleFlags> {
  const stored = await get<Partial<ModuleFlags>>('moduleFlags');
  // Sleep and body were always on before they became optional: a phone that
  // already set up the sleep ramp keeps both until they are switched off.
  const legacy = (await get('ramp')) !== undefined;
  return {
    ...DEFAULT_MODULE_FLAGS,
    sleep: legacy,
    body: legacy,
    ...stored,
    craft: false,
    life: false,
  };
}

export function saveModuleFlags(flags: ModuleFlags): Promise<void> {
  return set('moduleFlags', flags);
}

// ── Training ──────────────────────────────────────────────────────────────

export interface TrainingPause {
  since: string; // ISODate
  reason?: string;
}

export interface TrainingState {
  /** The split as a queue. Editable in settings. */
  split: string[];
  /** Index into split of the NEXT session. */
  pointer: number;
  /** 'queue' (default) or 'fixed' weekly mapping. */
  mode: 'queue' | 'fixed';
  /** Last date a rest slot was allowed to pass. */
  lastRestPass?: string;
  /** Sick / injured / travelling. Freezes the queue entirely. */
  pause?: TrainingPause | null;
}

export const DEFAULT_TRAINING_STATE: TrainingState = {
  split: ['back', 'shoulders', 'rest', 'legs', 'chest', 'rest'],
  pointer: 0,
  mode: 'queue',
  pause: null,
};

export async function getTrainingState(): Promise<TrainingState> {
  const s = await get<Partial<TrainingState>>('trainingState');
  return { ...DEFAULT_TRAINING_STATE, ...s };
}

export function saveTrainingState(s: TrainingState): Promise<void> {
  return set('trainingState', s);
}

/** Exercise definitions per session type, set on first use of each. */
export interface ExerciseDef {
  name: string;
  /** Rep range top used for the overload hint — and for "max reps" work
   * (pull-ups), the clear-it-and-add-weight threshold. */
  repRangeTop: number;
  /** Bottom of the target range, display only — e.g. "10-12 reps". */
  repRangeBottom?: number;
  /** Decides the increment hint: barbell +2.5kg, dumbbell next size up,
   * machine "next pin" (no invented number — pin spacing varies by gym). */
  equipment: 'barbell' | 'dumbbell' | 'bodyweight' | 'machine';
  /** First-ever tap pre-fills these, before any history exists. */
  seedWeight?: number;
  seedReps?: number;
  /** Default rest after a set of THIS exercise, seconds. Auto-starts the
   * timer — heavy compounds need 3+ minutes for phosphocreatine recovery,
   * isolation work recovers in 60-90s and longer just wastes gym time. */
  restSec: number;
  /** Bodyweight exercises normally progress by adding a rep. A few (pull-ups)
   * progress by adding load once the rep ceiling is cleared instead. */
  progressToWeighted?: boolean;
  /** How many blank sets a fresh session starts with. Defaults to 4. */
  sets?: number;
}

export type ExercisePlans = Record<string, ExerciseDef[]>;

/** The full four-day program. Every session type — legs included — is
 * equally editable: add, rename, reorder, remove. */
export const DEFAULT_EXERCISE_PLANS: ExercisePlans = {
  back: [
    { name: 'Pull-ups', repRangeTop: 8, equipment: 'bodyweight', seedReps: 8, restSec: 180, progressToWeighted: true },
    { name: 'Barbell row', repRangeTop: 8, equipment: 'barbell', restSec: 180 },
    { name: 'Lat pulldown', repRangeTop: 12, repRangeBottom: 10, equipment: 'machine', restSec: 120 },
    { name: 'Chest-supported row', repRangeTop: 12, repRangeBottom: 10, equipment: 'machine', restSec: 120 },
    { name: 'Barbell curl', repRangeTop: 10, equipment: 'barbell', restSec: 90 },
  ],
  shoulders: [
    { name: 'DB shoulder press', repRangeTop: 8, equipment: 'dumbbell', seedWeight: 22.5, seedReps: 8, restSec: 150 },
    { name: 'Lateral raise', repRangeTop: 15, repRangeBottom: 12, equipment: 'dumbbell', restSec: 75 },
    { name: 'Face pull', repRangeTop: 15, equipment: 'machine', restSec: 75 },
    { name: 'Cable lateral raise', repRangeTop: 15, repRangeBottom: 12, equipment: 'machine', restSec: 60 },
    { name: 'Shrugs', repRangeTop: 12, equipment: 'barbell', restSec: 90 },
  ],
  legs: [
    { name: 'Leg press', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 180, sets: 4 },
    { name: 'Romanian deadlift', repRangeTop: 10, repRangeBottom: 8, equipment: 'barbell', restSec: 180, sets: 4 },
    { name: 'Leg extension', repRangeTop: 15, repRangeBottom: 12, equipment: 'machine', restSec: 90, sets: 3 },
    { name: 'Seated leg curl', repRangeTop: 12, repRangeBottom: 10, equipment: 'machine', restSec: 90, sets: 3 },
    { name: 'Hip abduction', repRangeTop: 15, equipment: 'machine', restSec: 60, sets: 3 },
    { name: 'Hip adduction', repRangeTop: 15, equipment: 'machine', restSec: 60, sets: 3 },
  ],
  chest: [
    { name: 'Barbell bench press', repRangeTop: 8, equipment: 'barbell', seedWeight: 80, seedReps: 8, restSec: 180 },
    { name: 'Incline DB press', repRangeTop: 10, repRangeBottom: 8, equipment: 'dumbbell', restSec: 150 },
    { name: 'Dips / machine press', repRangeTop: 10, equipment: 'machine', restSec: 120 },
    { name: 'Cable fly', repRangeTop: 15, repRangeBottom: 12, equipment: 'machine', restSec: 75 },
    { name: 'Overhead tricep ext', repRangeTop: 12, repRangeBottom: 10, equipment: 'machine', restSec: 90 },
  ],
};

// Every stored `exercisePlans` written before legs was unlocked has this
// EXACT pair for legs — the lock enforced it on every save, so there was
// never any other possible value. That makes it safe to detect and swap
// for the new list, exactly once: after the swap, legs no longer matches
// this signature, so a user's own future edits are never touched again.
const OLD_LOCKED_LEGS: ExerciseDef[] = [
  { name: 'Back squat', repRangeTop: 8, repRangeBottom: 6, equipment: 'barbell', restSec: 210 },
  { name: 'Romanian deadlift', repRangeTop: 10, repRangeBottom: 8, equipment: 'barbell', restSec: 180 },
];

/**
 * The four-day ramp rotation.
 *
 * Two sets an exercise across all three ramp weeks, 8–12 reps, 90–120s
 * rest, never to failure. The weights aren't here: they're a percentage of
 * your own previous best, calculated per week — see domain/liftRamp.
 *
 * Editable like every other plan once the ramp is running. These are the
 * starting point, not a lock.
 */
export const RAMP_EXERCISE_PLANS: ExercisePlans = {
  mon: [
    { name: 'Pull Down', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Shoulder Press', repRangeTop: 12, repRangeBottom: 8, equipment: 'dumbbell', restSec: 120, sets: 2 },
    { name: 'Squat', repRangeTop: 12, repRangeBottom: 8, equipment: 'barbell', restSec: 120, sets: 2 },
    { name: 'RDL', repRangeTop: 12, repRangeBottom: 8, equipment: 'barbell', restSec: 120, sets: 2 },
    { name: 'Lateral Raise', repRangeTop: 12, repRangeBottom: 8, equipment: 'dumbbell', restSec: 90, sets: 2 },
    { name: 'Bicep Curl', repRangeTop: 12, repRangeBottom: 8, equipment: 'barbell', restSec: 90, sets: 2 },
  ],
  tue: [
    { name: 'Bench Press', repRangeTop: 12, repRangeBottom: 8, equipment: 'barbell', restSec: 120, sets: 2 },
    { name: 'Low Row', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Leg Press', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Leg Curl', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Face Pull', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 90, sets: 2 },
    { name: 'Tricep Pressdown', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 90, sets: 2 },
  ],
  wed: [
    { name: 'Incline Press', repRangeTop: 12, repRangeBottom: 8, equipment: 'dumbbell', restSec: 120, sets: 2 },
    { name: 'Pull Ups', repRangeTop: 12, repRangeBottom: 8, equipment: 'bodyweight', restSec: 120, sets: 2, progressToWeighted: true },
    { name: 'Hip Extension', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Hamstring Curl', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Rear Delt Fly', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 90, sets: 2 },
    { name: 'Hammer Curl', repRangeTop: 12, repRangeBottom: 8, equipment: 'dumbbell', restSec: 90, sets: 2 },
  ],
  thu: [
    { name: 'Decline Press', repRangeTop: 12, repRangeBottom: 8, equipment: 'barbell', restSec: 120, sets: 2 },
    { name: 'High Row', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Squat', repRangeTop: 12, repRangeBottom: 8, equipment: 'barbell', restSec: 120, sets: 2 },
    { name: 'Hip Extension', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 120, sets: 2 },
    { name: 'Shrugs', repRangeTop: 12, repRangeBottom: 8, equipment: 'barbell', restSec: 90, sets: 2 },
    { name: 'Overhead Tricep Extension', repRangeTop: 12, repRangeBottom: 8, equipment: 'machine', restSec: 90, sets: 2 },
  ],
};

export async function getExercisePlans(): Promise<ExercisePlans> {
  const stored = await get<ExercisePlans>('exercisePlans');
  if (!stored) return DEFAULT_EXERCISE_PLANS;
  if (JSON.stringify(stored.legs) === JSON.stringify(OLD_LOCKED_LEGS)) {
    // Non-null: 'legs' is a key defined directly in the literal above.
    const migrated = { ...stored, legs: DEFAULT_EXERCISE_PLANS.legs! };
    await set('exercisePlans', migrated);
    return migrated;
  }
  return stored;
}

export function saveExercisePlans(p: ExercisePlans): Promise<void> {
  return set('exercisePlans', p);
}

// ── Ramp phase ────────────────────────────────────────────────────────────

/**
 * The three-week re-entry block, if one is running.
 *
 * Only a start date is stored. Which week you're in, what percentage that
 * means and whether the phase is over are all derived from it against
 * today — see domain/liftRamp — so there is no week counter to advance, get
 * stuck, or disagree with the calendar.
 */
export interface LiftRampState {
  startDate: string; // ISODate
  /** The split and mode in force before the ramp, restored when it ends so
   * finishing the phase doesn't cost the program that was there before. */
  priorSplit: string[];
  priorMode: 'queue' | 'fixed';
  priorPointer: number;
  /** Set once the "ready to progress" prompt has been acknowledged, so it
   * is shown after week 3 and then not again. */
  transitionSeen?: boolean;
}

export function getLiftRamp(): Promise<LiftRampState | undefined> {
  return get<LiftRampState>('liftRamp');
}

/**
 * Begin the ramp: remember the current program, switch to the Monday-to-
 * Thursday rotation in fixed-weekday mode, and seed the four day plans for
 * anyone who hasn't got them yet.
 *
 * Fixed mode means the day of the week picks the session directly, so there
 * is no pointer to keep in step and a missed Tuesday simply isn't a
 * Tuesday session — exactly the behaviour a weekday program wants.
 */
export async function startLiftRamp(
  startDate: string,
  split: string[],
): Promise<void> {
  return queueTraining(async () => {
    const state = await getTrainingState();
    const ramp: LiftRampState = {
      startDate,
      priorSplit: state.split,
      priorMode: state.mode,
      priorPointer: state.pointer,
    };
    await set('liftRamp', ramp);

    const plans = await getExercisePlans();
    const seeded = { ...RAMP_EXERCISE_PLANS, ...plans };
    // Any day the user has never trained takes the program's own list; a
    // day they've already edited keeps their edits.
    for (const day of Object.keys(RAMP_EXERCISE_PLANS)) {
      if (!plans[day]) seeded[day] = RAMP_EXERCISE_PLANS[day]!;
    }
    await saveExercisePlans(seeded);

    await saveTrainingState({ ...state, split, mode: 'fixed', pointer: 0 });
  });
}

/** End the ramp and put the previous program back exactly as it was. */
export async function endLiftRamp(): Promise<void> {
  return queueTraining(async () => {
    const ramp = await getLiftRamp();
    if (!ramp) return;
    const state = await getTrainingState();
    await saveTrainingState({
      ...state,
      split: ramp.priorSplit,
      mode: ramp.priorMode,
      pointer: ramp.priorPointer,
    });
    await set('liftRamp', null);
  });
}

/** Acknowledge the "ramp phase complete" prompt without ending the phase. */
export async function markRampTransitionSeen(): Promise<void> {
  const ramp = await getLiftRamp();
  if (ramp) await set('liftRamp', { ...ramp, transitionSeen: true });
}

/** Session notes and the end-of-session feel rating. */
export async function saveSessionMeta(
  workoutId: number,
  patch: { notes?: string; feelRating?: number; rampWeek?: number },
): Promise<void> {
  await db.workouts.update(workoutId, patch);
}

/**
 * Which session's skip-promotion the user has already overruled by hand,
 * per session type.
 *
 * A manual reorder saves the visible order as the new plan — but the
 * promotion is derived fresh on every render, so without this it would
 * hoist the exercise straight back and the reorder would look broken.
 * Recording the session it was overruled for suppresses exactly that one
 * promotion, and the next completed session clears it by simply having a
 * different id.
 *
 * Not a tally of anything. It holds one id per session type, overwritten
 * on the next reorder, and nothing reads it but the ordering itself.
 */
export type OrderOverrides = Record<string, number>;

export async function getOrderOverrides(): Promise<OrderOverrides> {
  return (await get<OrderOverrides>('exerciseOrderOverrides')) ?? {};
}

export function saveOrderOverride(sessionType: string, workoutId: number): Promise<void> {
  return orderOverrideQueue(async () => {
    const stored = await getOrderOverrides();
    await set('exerciseOrderOverrides', { ...stored, [sessionType]: workoutId });
  });
}

// Reorder taps land in quick succession; chaining keeps each one instead of
// the last read winning, same pattern as the commitment steppers.
let orderQueue: Promise<unknown> = Promise.resolve();
function orderOverrideQueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = orderQueue.then(fn);
  orderQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// ── Training: atomic, serialized mutations ─────────────────────────────────
//
// Every write to trainingState — auto-passing a rest day, finishing a
// session, undoing that finish, or manually overriding what's next — goes
// through this one queue. Two of these firing close together (a background
// day-boundary check landing while a "Finish session" tap is mid-flight, for
// instance) must never compound into more than the semantically correct
// change; serializing them here is what guarantees the pointer only ever
// moves the amount each individual action is supposed to move it.

let trainingQueue: Promise<unknown> = Promise.resolve();

function queueTraining<T>(fn: () => Promise<T>): Promise<T> {
  const run = trainingQueue.then(fn);
  trainingQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Let any elapsed rest days pass. Safe to call on every app open. */
export function autoPassRestDays(today: string): Promise<TrainingState> {
  return queueTraining(async () => {
    const fresh = await getTrainingState();
    const next = passRestDays(fresh, today);
    if (next !== fresh) await saveTrainingState(next);
    return next;
  });
}

/**
 * Record of the most recent "finish session", kept only so the undo
 * affordance on Home knows whether there's anything to undo today, and so
 * undoing can restore the EXACT prior state rather than guessing "pointer
 * minus one" — a guess that could be wrong if something else touched the
 * queue in between.
 */
export interface LastFinish {
  date: string; // ISODate — the undo banner only shows while this is today
  sessionType: string;
  workoutId: number;
  priorState: TrainingState;
}

export async function getLastFinish(): Promise<LastFinish | undefined> {
  // Cleared by storing null explicitly (see saveLastFinish); normalize that
  // back to undefined so callers only ever check one "nothing here" value.
  return (await get<LastFinish | null>('lastFinish')) ?? undefined;
}

function saveLastFinish(f: LastFinish | null): Promise<void> {
  return set('lastFinish', f);
}

/**
 * Create the row a session's sets will be written to.
 *
 * Called on the FIRST LOGGED SET, never on opening the screen. Merely
 * looking at today's workout must leave no trace: an empty row would show
 * up in history, count as a session, and advance the pointer, so opening
 * the app to check what's next would silently burn a slot in the queue.
 * Nothing here is lost by waiting — the row is created before the first
 * set's write lands, which is the only moment there is anything to save.
 */
export function startTrainingSession(today: string, sessionType: string): Promise<number> {
  return queueTraining(async () => {
    return (await db.workouts.add({
      date: today,
      sessionType,
      exercises: [],
      status: 'in_progress',
    })) as number;
  });
}

/**
 * Today's session left open — reopening the app resumes straight into this,
 * no prompt. Scoped to today so an in_progress session abandoned on an
 * EARLIER day (surfaced instead on Home, with its own finish/discard
 * choice) never blocks today's session from starting fresh.
 */
export function getTodaysInProgressWorkout(today: string): Promise<Workout | undefined> {
  return db.workouts.where({ date: today }).filter((w) => w.status === 'in_progress').first();
}

/**
 * An in_progress session left open on a day before today — surfaced on Home
 * with a finish/discard choice, since silently resuming into it would be
 * surprising this many days later. There is at most one at a time, since a
 * new session never starts while an earlier in_progress row is still open
 * for a PAST day; only today's own row is created alongside it.
 */
export function getStaleInProgressWorkout(today: string): Promise<Workout | undefined> {
  return db.workouts.filter((w) => w.status === 'in_progress' && w.date !== today).first();
}

/**
 * Finish a session: every set was already written to the workout row the
 * moment it was logged (see updateWorkout), so finishing only flips the
 * row's status to complete and advances the pointer by exactly one. Reads
 * the CURRENT state fresh, inside the queue, rather than trusting whatever
 * the caller's UI last rendered — a screen that's been open a while must
 * not be able to advance the queue from a stale snapshot.
 *
 * Finishing with NOTHING LOGGED is not a session. The row is discarded
 * silently, the pointer stays exactly where it was, and no undo record is
 * written — there is nothing to undo, and nothing happened. Returns null in
 * that case, so callers can tell "finished" from "there was nothing here".
 *
 * `endedAt` defaults to now, but a session whose last set was hours ago is
 * closed at that last set instead, so a forgotten finish tap doesn't record
 * a fourteen-hour workout. The caller decides which; see isStale.
 */
export function finishTrainingSession(
  workoutId: number,
  today: string,
  endedAt: number = Date.now(),
): Promise<LastFinish | null> {
  return queueTraining(async () => {
    const workout = await db.workouts.get(workoutId);
    if (!workout) return null;

    // Opened, looked at, closed again. Leave the queue untouched.
    if (!hasLoggedSets(workout)) {
      await db.workouts.delete(workoutId);
      const record = await getLastFinish();
      if (record?.workoutId === workoutId) await saveLastFinish(null);
      return null;
    }

    const fresh = await getTrainingState();
    const passed = passRestDays(fresh, today);
    await db.workouts.update(workoutId, {
      status: 'complete',
      ...withTiming(workout, { endedAt }),
    });

    // A bonus session sits outside the rotation: it logs like any other
    // session but consumes no slot, so the queue is exactly where it was
    // and whatever was next is still next. The undo record is written all
    // the same — undo restores `priorState`, which here is simply the
    // unchanged state, so the two paths need no special-casing downstream.
    const next = isBonus(workout.sessionType)
      ? passed
      : advanceAfterSession(passed, today);
    await saveTrainingState(next);
    if (isBonus(workout.sessionType)) await setBonusDay(null);

    const record: LastFinish = {
      date: workout.date,
      sessionType: workout.sessionType,
      workoutId,
      priorState: passed,
    };
    await saveLastFinish(record);
    return record;
  });
}

/**
 * Undo the last finish: put the pointer back exactly where it was — from
 * the stored snapshot, not a recomputed guess — flip the workout back to
 * in_progress, and clear the record, since once undone there's nothing left
 * to undo. Flipping the status is what lets the ordinary "resume the
 * in-progress session" path pick it straight back up, with nothing
 * special-cased for the just-undone case.
 */
export function undoLastFinish(): Promise<void> {
  return queueTraining(async () => {
    const record = await getLastFinish();
    if (!record) return;
    await saveTrainingState(record.priorState);
    await db.workouts.update(record.workoutId, { status: 'in_progress' });
    await saveLastFinish(null);
  });
}

/**
 * Manually skip today's rest slot ahead, without logging a workout — there's
 * nothing to save or later reopen, just the plan moving on a day early
 * because you asked it to.
 */
export function skipRestDay(today: string): Promise<TrainingState> {
  return queueTraining(async () => {
    const fresh = await getTrainingState();
    const passed = passRestDays(fresh, today);
    const next = advanceAfterSession(passed, today);
    await saveTrainingState(next);
    return next;
  });
}

/**
 * Manual override: jump the pointer to the nearest occurrence of
 * `sessionType` in the split. For training out of order or fixing a missed
 * week yourself — two taps, no code.
 */
export function overrideNextSession(sessionType: string, today: string): Promise<TrainingState> {
  return queueTraining(async () => {
    const fresh = await getTrainingState();
    const next = overrideToSession(fresh, sessionType, today);
    await saveTrainingState(next);
    return next;
  });
}

/**
 * Recompute and store the pointer from the sessions that remain. Call
 * inside the training queue, after history has changed underneath it.
 *
 * Deliberately only ever called when the change actually invalidates the
 * pointer (the most recent session went away). Recomputing on any other
 * edit would clobber rest days that have legitimately passed since.
 */
async function repointFromHistory(): Promise<void> {
  const state = await getTrainingState();
  const completed = (await db.workouts.toArray()).filter(
    // Bonus sessions never moved the pointer, so they can't imply a
    // position for it either — a bonus session as the most recent one
    // would otherwise read as "no idea" and freeze the recomputation.
    (w) => w.status !== 'in_progress' && hasLoggedSets(w) && !isBonus(w.sessionType),
  );
  const pointer = pointerFromHistory(state.split, completed);
  if (pointer === null) return; // Session type no longer in the split — don't guess.
  await saveTrainingState({ ...state, pointer, lastRestPass: undefined });
}

/**
 * Delete a session outright. Routed through the same queue as every other
 * training write so it can't land mid-finish and clobber an upsert.
 *
 * Deleting the MOST RECENT session rolls the pointer back to where it stood
 * before that session — the session is gone, so the advance it caused has
 * to go with it, or the queue silently skips whatever was next. Deleting an
 * older one leaves the pointer alone: the most recent session still implies
 * the same position, and recomputing anyway would discard rest days that
 * have passed since.
 */
export function deleteWorkout(id: number): Promise<void> {
  return queueTraining(async () => {
    const doomed = await db.workouts.get(id);
    // Deleting a bonus session never touches the pointer: it never moved
    // one, so there is no advance to take back.
    const wasLatest =
      doomed !== undefined &&
      hasLoggedSets(doomed) &&
      !isBonus(doomed.sessionType) &&
      !(await db.workouts.toArray()).some(
        (w) =>
          w.id !== id &&
          w.status !== 'in_progress' &&
          hasLoggedSets(w) &&
          !isBonus(w.sessionType) &&
          w.date.localeCompare(doomed.date) > 0,
      );

    await db.workouts.delete(id);
    // Deleting the session the undo banner points at retires the banner —
    // there's nothing left to reopen.
    const record = await getLastFinish();
    if (record?.workoutId === id) await saveLastFinish(null);

    if (wasLatest) await repointFromHistory();
  });
}

/**
 * Switch what today's session IS — the manual override, and it works
 * unconditionally. Every session type is a valid target, including the one
 * already showing and one already trained today; there is no state in which
 * an option is unavailable, because the whole point is overruling whatever
 * the queue decided.
 *
 * Moving the pointer alone isn't enough: an in-progress row's own
 * sessionType is what the log screen displays, so it has to come along or
 * the switch appears to do nothing. An untouched row is deleted; one with
 * sets logged is retargeted, since those sets are real work and deleting
 * them to honour a relabel would be the wrong trade.
 */
export function switchSession(sessionType: string, today: string): Promise<TrainingState> {
  return queueTraining(async () => {
    const open = await db.workouts
      .where({ date: today })
      .filter((w) => w.status === 'in_progress')
      .first();
    if (open?.id !== undefined) {
      if (hasLoggedSets(open)) await db.workouts.update(open.id, { sessionType });
      else await db.workouts.delete(open.id);
    }

    // Bonus isn't in the split, so there is no pointer position that means
    // "today is bonus" and overrideToSession would rightly do nothing. The
    // marker below is what makes the switch stick until something logged
    // takes over — without it the screen would snap straight back to
    // whatever the queue says is next, and the switch would look broken.
    await setBonusDay(isBonus(sessionType) ? today : null);

    const fresh = await getTrainingState();
    const next = overrideToSession(fresh, sessionType, today);
    await saveTrainingState(next);
    return next;
  });
}

/**
 * The day a bonus session was chosen for, or undefined.
 *
 * A single date, overwritten and cleared — never a list, never a history.
 * It exists only so the log screen knows what to show today, and it stops
 * meaning anything the moment the date isn't today, so it can't accumulate
 * or be totalled even in principle.
 */
export async function getBonusDay(): Promise<string | undefined> {
  return (await get<string | null>('bonusDay')) ?? undefined;
}

export async function setBonusDay(date: string | null): Promise<void> {
  await set('bonusDay', date);
  // The picks belong to that day's session and nothing else. Clearing them
  // with it is what keeps this from becoming a list that survives.
  if (date === null) await set('bonusPicks', []);
}

/**
 * The exercises chosen for today's bonus session, by name.
 *
 * Persisted so picking three and logging one doesn't lose the other two on
 * a reload. Wiped along with the bonus day, so it never outlives the
 * session it was made for.
 */
export async function getBonusPicks(): Promise<string[]> {
  return (await get<string[]>('bonusPicks')) ?? [];
}

export function saveBonusPicks(names: string[]): Promise<void> {
  return set('bonusPicks', names);
}

/**
 * One-time repair for sessions that were created just by opening the log
 * screen, before that stopped happening. Each one is an empty row that
 * counted as a session and pushed the queue forward a slot, so removing
 * them has to put the pointer back too.
 *
 * Safe to call on every app open: once the empties are gone it finds
 * nothing and touches neither the rows nor the pointer. Runs at startup,
 * before the UI can create anything, so it can never race a real session.
 */
export function cleanupEmptySessions(): Promise<number> {
  return queueTraining(async () => {
    const empties = (await db.workouts.toArray()).filter((w) => !hasLoggedSets(w));
    if (empties.length === 0) return 0;

    await db.workouts.bulkDelete(empties.map((w) => w.id as number));
    const record = await getLastFinish();
    if (record && empties.some((w) => w.id === record.workoutId)) await saveLastFinish(null);

    await repointFromHistory();
    return empties.length;
  });
}

/**
 * The one place startedAt/endedAt/durationMs are written together, so the
 * stored duration can never drift from the two timestamps it comes from.
 * Pass the pieces that changed; the duration follows.
 */
export function withTiming(
  current: Pick<Workout, 'startedAt' | 'endedAt'>,
  patch: { startedAt?: number; endedAt?: number },
): Partial<Workout> {
  const startedAt = patch.startedAt ?? current.startedAt;
  const endedAt = patch.endedAt ?? current.endedAt;
  return {
    startedAt,
    endedAt,
    durationMs:
      startedAt !== undefined && endedAt !== undefined
        ? Math.max(0, endedAt - startedAt)
        : undefined,
  };
}

/**
 * Write a session's logged sets — called after every single set while a
 * session is in progress (the autosave), and from the history editor for a
 * past one.
 *
 * `at` timestamps the set. The first one also becomes the session's
 * startedAt, which is why timing begins at real work rather than at the
 * moment the screen opened.
 */
export function updateWorkout(
  id: number,
  exercises: WorkoutExercise[],
  at?: number,
): Promise<void> {
  return queueTraining(async () => {
    if (at === undefined) {
      await db.workouts.update(id, { exercises });
      return;
    }
    const current = await db.workouts.get(id);
    await db.workouts.update(id, {
      exercises,
      lastSetAt: at,
      ...(current?.startedAt === undefined ? { startedAt: at } : {}),
    });
  });
}

/** Correct a session's timing after the fact, for when the automatic
 * end-time detection got it wrong. */
export function retimeWorkout(
  id: number,
  patch: { startedAt?: number; endedAt?: number },
): Promise<void> {
  return queueTraining(async () => {
    const current = await db.workouts.get(id);
    if (!current) return;
    await db.workouts.update(id, withTiming(current, patch));
  });
}

// ── Weight & composition ──────────────────────────────────────────────────

export interface WeightPlan {
  targetKg: number;
  targetDate: string; // ISODate
  milestonesKg: number[];
  planRateKgPerWeek: number;
}

export const DEFAULT_WEIGHT_PLAN: WeightPlan = {
  targetKg: 90,
  targetDate: '2026-12-31',
  milestonesKg: [97, 95, 93, 91],
  planRateKgPerWeek: 0.45,
};

export async function getWeightPlan(): Promise<WeightPlan> {
  const p = await get<Partial<WeightPlan>>('weightPlan');
  return { ...DEFAULT_WEIGHT_PLAN, ...p };
}

export function saveWeightPlan(p: WeightPlan): Promise<void> {
  return set('weightPlan', p);
}

/** Lean mass default until InBody readings exist; then maintained from them. */
export const DEFAULT_LEAN_MASS_KG = 78;

export async function getLeanMassKg(): Promise<number> {
  return (await get<number>('leanMassKg')) ?? DEFAULT_LEAN_MASS_KG;
}

export function saveLeanMassKg(kg: number): Promise<void> {
  return set('leanMassKg', kg);
}

/** First date each whole-% stage was reached, e.g. { 22: '2026-08-14' }. */
export type StageDates = Record<number, string>;

export async function getStageDates(): Promise<StageDates> {
  return (await get<StageDates>('stageDates')) ?? {};
}

export function saveStageDates(d: StageDates): Promise<void> {
  return set('stageDates', d);
}

export interface PinnedProjection {
  bfPercent: number;
  weightKg: number;
  pinnedOn: string; // ISODate
}

export function getPinnedProjection(): Promise<PinnedProjection | undefined> {
  return get<PinnedProjection>('pinnedProjection');
}

export function savePinnedProjection(
  p: PinnedProjection | null,
): Promise<void> {
  return set('pinnedProjection', p);
}

/*
 * The observed rate used to be cached here under 'rateCache', keyed on the
 * calendar day. It is computed directly now — see Projection. The stored
 * key is left where it is: a stale value nothing reads is inert, and
 * deleting user config to tidy up is not a trade worth making.
 */

// ── Targets ───────────────────────────────────────────────────────────────

export async function getCalorieTarget(): Promise<number> {
  return (await get<number>('calorieTarget')) ?? 2200;
}

export function saveCalorieTarget(kcal: number): Promise<void> {
  return set('calorieTarget', kcal);
}

/** A macro target as a range — protein and fat are bands, not single numbers. */
export interface MacroRange {
  min: number;
  max: number;
}

export async function getProteinTarget(): Promise<MacroRange> {
  return (await get<MacroRange>('proteinTarget')) ?? { min: 190, max: 210 };
}

export function saveProteinTarget(range: MacroRange): Promise<void> {
  return set('proteinTarget', range);
}

export async function getFatTarget(): Promise<MacroRange> {
  return (await get<MacroRange>('fatTarget')) ?? { min: 60, max: 70 };
}

export function saveFatTarget(range: MacroRange): Promise<void> {
  return set('fatTarget', range);
}

/**
 * Food targets per person. The phone's owner keeps the original keys, so
 * the targets set before food was per-person stay exactly where they are;
 * anyone else gets keys suffixed with their id, defaulting from bodyweight.
 */
export interface Targets {
  kcal: number;
  protein: MacroRange;
  fat: MacroRange;
  /** False until someone has saved targets for this person. */
  set: boolean;
}

export async function getTargets(profile: string, owner: string, bodyweight = 70): Promise<Targets> {
  if (profile === owner) {
    const set = (await get('calorieTarget')) !== undefined || (await get('proteinTarget')) !== undefined;
    return { kcal: await getCalorieTarget(), protein: await getProteinTarget(), fat: await getFatTarget(), set };
  }
  const t = await get<Omit<Targets, 'set'>>(`targets:${profile}`);
  if (t) return { ...t, set: true };
  const r = (n: number) => Math.round(n / 5) * 5;
  return {
    kcal: Math.round((bodyweight * 30) / 50) * 50,
    protein: { min: r(bodyweight * 1.8), max: r(bodyweight * 2.2) },
    fat: { min: r(bodyweight * 0.7), max: r(bodyweight * 1.0) },
    set: false,
  };
}

export async function saveTargets(profile: string, owner: string, t: Omit<Targets, 'set'>): Promise<void> {
  if (profile === owner) {
    await saveCalorieTarget(t.kcal);
    await saveProteinTarget(t.protein);
    await saveFatTarget(t.fat);
    return;
  }
  await set(`targets:${profile}`, { kcal: t.kcal, protein: t.protein, fat: t.fat });
}

/** Daily goals in minutes for the hour-based commitments. */
export async function getFocusGoalMin(): Promise<number> {
  return (await get<number>('focusGoalMin')) ?? 60;
}

export function saveFocusGoalMin(min: number): Promise<void> {
  return set('focusGoalMin', min);
}

export async function getCraftGoalMin(): Promise<number> {
  return (await get<number>('craftGoalMin')) ?? 60;
}

export function saveCraftGoalMin(min: number): Promise<void> {
  return set('craftGoalMin', min);
}

// ── Rest alarm ───────────────────────────────────────────────────────────

/**
 * How the rest timer announces itself. Every channel is independent because
 * they fail in different places: sound is useless with headphones in,
 * vibration does nothing on iOS Safari, and notifications are the only one
 * that works with the screen locked.
 */
export interface AlarmSettings {
  sound: boolean;
  vibration: boolean;
  notifications: boolean;
  tone: ToneId;
  /**
   * Whether the in-app "shall I ask?" card has been answered. Kept separate
   * from the browser's own permission state so declining our card doesn't
   * burn the one chance at the system prompt — it can be offered again from
   * Settings, whereas an actual denial is final.
   */
  askedToNotify: boolean;
}

export const DEFAULT_ALARM_SETTINGS: AlarmSettings = {
  sound: true,
  vibration: true,
  notifications: true,
  tone: DEFAULT_TONE,
  askedToNotify: false,
};

export async function getAlarmSettings(): Promise<AlarmSettings> {
  const stored = await get<Partial<AlarmSettings>>('alarmSettings');
  return { ...DEFAULT_ALARM_SETTINGS, ...stored };
}

export function saveAlarmSettings(s: AlarmSettings): Promise<void> {
  return set('alarmSettings', s);
}

// ── Export reminder ──────────────────────────────────────────────────────

/** Weekly nudge to back up or paste an analysis export, Sundays. Dismissing
 * records the Monday of the week it was dismissed in, so it never nags
 * twice for the same week — it re-arms itself the following Sunday. */
export interface ExportReminderState {
  enabled: boolean;
  dismissedWeek?: string; // ISODate — Monday of the week last dismissed
}

export async function getExportReminder(): Promise<ExportReminderState> {
  const stored = await get<Partial<ExportReminderState>>('exportReminder');
  return { enabled: stored?.enabled ?? true, dismissedWeek: stored?.dismissedWeek };
}

export function saveExportReminder(s: ExportReminderState): Promise<void> {
  return set('exportReminder', s);
}
