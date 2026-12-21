import Dexie, { type EntityTable } from 'dexie';

/**
 * Atlas storage.
 *
 * The whole app's schema is declared here, not just the slice that's built.
 * Adding a table later is a version bump and a migration; declaring them all
 * up front costs nothing (empty stores are free) and means the sleep slice
 * doesn't have to be the thing that dictates the shape of everything else.
 *
 * Every table stores RAW observations. Week numbers, wake targets, averages,
 * calorie totals, 1RM estimates — all derived at read time, never persisted.
 * The ramp will change; derived values written to disk would be lies later.
 *
 * `date` is a local calendar day, 'YYYY-MM-DD'. Clock times are local
 * 'HH:MM'. Neither is a UTC instant: "I woke at 07:00" stays 07:00 across a
 * timezone change, which is what a person means. `focusSessions` is the
 * exception — a session is a real interval, so it stores epoch millis.
 */

/** Local calendar day, 'YYYY-MM-DD'. */
export type ISODate = string;

/** Local wall-clock time, 'HH:MM', 24h. */
export type ClockTime = string;

// ── Slice 1: sleep ────────────────────────────────────────────────────────

export interface SleepLog {
  /** Primary key. The day you woke up. */
  date: ISODate;
  /**
   * The target in force when this was logged, snapshotted for history.
   * Display and charts re-derive from the ramp instead of trusting this,
   * so editing the ramp retroactively fixes the whole chart.
   */
  targetWake: ClockTime;
  actualWake: ClockTime;
  /** Estimated, optional. May be after midnight (02:00 = same calendar day). */
  sleepOnset?: ClockTime;
  /** "what happened today" — one line, free text. */
  note?: string;
  createdAt: number;
  updatedAt: number;
}

// ── Later slices: declared, unused ────────────────────────────────────────

export interface WeightLog {
  /** Primary key. One weigh-in per day by construction — a second write for
   * the same date edits the first rather than adding a duplicate, which is
   * why this table has no auto-increment id: an id would let the same day
   * be logged twice. */
  date: ISODate;
  kg: number;
  /** Absent on rows written before timestamps were kept. */
  createdAt?: number;
  updatedAt?: number;
}

/** Grams for `per100g`, a count for `unit` and `scoop` — the food's
 * unitType decides which control the log screen shows. */
export type FoodUnitType = 'per100g' | 'unit' | 'scoop';

/**
 * A food in the database, seeded or custom. The four macro fields are per
 * the unit: per 100g, per one unit, or per one scoop. `kcal` is the LABEL
 * value, authoritative — never recomputed from the macros, since the two
 * don't always agree and the label is what's wanted.
 */
export interface FoodItem {
  id?: number;
  name: string;
  unitType: FoodUnitType;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Pinned to the top of every list. */
  favourite?: boolean;
  /** Calories hide in small volume differences here — flagged in the log
   * screen as "weigh, don't guess". */
  weighDontGuess?: boolean;
  /** A photo of the nutrition label, for checking a self-entered value later. */
  photoId?: number;
  /** Shelf in the food list (see domain/foodLibrary). Absent on foods
   * from before categories existed — they show under "my foods". */
  category?: string;
  createdAt: number;
  updatedAt: number;
}

/** One food and how much of it, inside a plate. */
export interface PlateItem {
  foodId: number;
  /** Same unit as logging that food directly: grams, or a count. */
  quantity: number;
}

/** A saved combination of foods, logged as a single one-tap entry. */
export interface Plate {
  id?: number;
  name: string;
  items: PlateItem[];
  createdAt: number;
  updatedAt: number;
}

export interface FoodLog {
  id?: number;
  date: ISODate;
  /**
   * Reference into foodItems, or null for an entry that never had one.
   *
   * The pre-v4 widget logged loose "quick" entries with a free-text
   * `itemId` and no food behind them. Those rows are real meals and their
   * snapshotted macros still sum correctly, so they are kept — but they
   * point at nothing, and `null` says so where a dangling id would not.
   * See `source`.
   */
  foodId: number | null;
  /** 'quick' marks an entry typed in directly rather than chosen from the
   * food database. Absent means it came from a food. */
  source?: 'quick';
  /** Grams for `per100g` foods, a count for `unit`/`scoop`. */
  quantity: number;
  /**
   * Snapshotted at log time from the food's values — so correcting a food's
   * label later never rewrites what was actually eaten on a past day.
   */
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  /** Set when this entry was logged as part of a plate, not standalone. */
  plateId?: number;
  /** Who ate it. Absent on every entry from before food was per-person:
   * those belong to the phone's owner, read that way, never rewritten. */
  profile?: string;
  /** breakfast / lunch / dinner / snack. Absent = unsorted, still counted. */
  meal?: Meal;
}

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface WorkoutSet {
  reps: number;
  weight: number;
  /** Epoch millis the set was confirmed and locked. Absent on sets logged
   * before the confirm step existed, and on ones still being edited. */
  confirmedAt?: number;
}

export interface WorkoutExercise {
  name: string;
  sets: WorkoutSet[];
}

export interface Workout {
  id?: number;
  date: ISODate;
  /** e.g. 'push' | 'pull' | 'legs' — defined by config.splitDefinition. */
  sessionType: string;
  exercises: WorkoutExercise[];
  /**
   * Every set is written to this row the moment it's logged, so the row
   * exists from the instant the session starts. 'in_progress' means it's
   * still open (mid-session, or left open from a previous day); 'complete'
   * means "finish session" was tapped. Absent on old rows = complete — they
   * were always saved whole under the pre-autosave model.
   */
  status?: 'in_progress' | 'complete';

  /** Free text for the session — how it went, what hurt, what to change. */
  notes?: string;
  /** 1–5, asked once at the end. Energy trend, not a score for the session:
   * nothing reads this to judge whether the session was good enough. */
  feelRating?: number;
  /** 1–3 while the ramp phase is running, absent outside it. Recorded on
   * the row so a session's percentage stays readable later even if the ramp
   * start date is edited afterwards. */
  rampWeek?: number;

  // ── Timing ──────────────────────────────────────────────────────────
  // Epoch millis, unlike `date` — a session is a real interval, and its
  // duration and time of day are both instants rather than calendar days.
  // All absent on sessions logged before timing existed, which is why
  // every reader treats them as optional rather than backfilling a guess.

  /** First logged set. NOT when the screen was opened — opening isn't
   * training, and counting from there would inflate every session. */
  startedAt?: number;
  /** Most recent logged set. The evidence for whether a "finish" tapped
   * hours later is real or forgotten (see STALE_GAP_MS). */
  lastSetAt?: number;
  /** When the session was closed out. Usually the finish tap, but a stale
   * session is closed at its last set instead, on request. */
  endedAt?: number;
  /**
   * endedAt − startedAt, stored rather than derived so a corrected session
   * carries its correction. Always written together with the two above, by
   * withTiming() in db/config.ts, so the three can never disagree.
   */
  durationMs?: number;
}

export interface FocusSession {
  id?: number;
  /** Epoch millis — a session is an instant-anchored interval, not a day. */
  start: number;
  /** Absent while the session is still running — that, not `completed`, is
   * what marks a row as still open (see startFocusSession/endFocusSession). */
  end?: number;
  intent: string;
  tag: string;
  /** 1–5, how the session felt. Set only when it ends. */
  satisfaction?: number;
  /** Whether the INTENT was accomplished — asked and set only when the
   * session ends; meaningless (and absent) while one is still running. */
  completed?: boolean;
  /** Which section the hours count toward. Absent on old rows = 'work'. */
  area?: 'work' | 'craft';
}

export interface LifeLog {
  date: ISODate;
  restBlock: boolean;
  call: boolean;
  social: boolean;
}

export interface Photo {
  id?: number;
  date: ISODate;
  /** e.g. 'progress' | 'inbody' | 'meal'. */
  type: string;
  blob: Blob;
}

/**
 * An InBody scan. The core five fields are required to mark the reading
 * complete; everything else is optional and hidden behind "more
 * measurements" in the form. The row is written as a draft as soon as the
 * first field is filled in, so all fields are optional at the storage
 * layer — validation of the core set happens at save time, in the form.
 * `photoId` points at the printout photo in the photos table.
 */
export interface InBodyReading {
  id?: number;
  date: ISODate;
  /** Absent while the reading is a draft in progress. */
  status?: 'in_progress' | 'complete';
  weightKg?: number;
  skeletalMuscleMassKg?: number;
  bodyFatMassKg?: number;
  bodyFatPercent?: number;
  fatFreeMassKg?: number;
  // Segmental lean mass, kg
  leanRightArm?: number;
  leanLeftArm?: number;
  leanTrunk?: number;
  leanRightLeg?: number;
  leanLeftLeg?: number;
  // Segmental fat mass, kg
  fatRightArm?: number;
  fatLeftArm?: number;
  fatTrunk?: number;
  fatRightLeg?: number;
  fatLeftLeg?: number;
  // Metabolic & health
  visceralFatLevel?: number;
  basalMetabolicRate?: number;
  totalBodyWaterL?: number;
  ecwTbwRatio?: number;
  proteinMassKg?: number;
  mineralMassKg?: number;
  bmi?: number;
  inbodyScore?: number;
  waistHipRatio?: number;
  photoId?: number;
}

/** The weekly letter: a few lines written once a week, never graded. */
export interface Letter {
  /** Monday of the week it covers. Primary key. */
  weekStart: ISODate;
  title: string;
  body: string;
  writtenAt: number;
}

/** A craft pipeline item: Idea > Scripted > Filmed > Edited > Published. */
export interface CraftItem {
  id?: number;
  title: string;
  status: 'idea' | 'scripted' | 'filmed' | 'edited' | 'published';
  note?: string;
  createdAt: number;
  updatedAt: number;
}

// ── Two-person program ───────────────────────────────────────────────────

export interface DuoSet {
  weight: number;
  reps: number;
  /** Epoch ms. Present = confirmed (and scored). */
  confirmedAt: number;
}

export interface DuoExercise {
  /** Program slot, e.g. 'mon-1'. */
  slotId: string;
  /** What was actually done, including a swap. */
  name: string;
  sets: (DuoSet | null)[];
}

/**
 * One session. The key is deterministic (profile:weekStart:day) so the same
 * session written on two devices is the same record, which is what lets a
 * shared store merge cleanly later.
 */
/** One exercise in a custom workout, picked from the library. */
export interface DuoCustomSlot {
  id: string;
  name: string;
  sets: number;
  repLow: number;
  repHigh: number;
  rest: number;
  mult: number;
  bodyweight?: boolean;
  /** Library entry it came from, which is what the muscle/angle chart reads. */
  libId?: string;
  /** Seconds, metres or minutes instead of reps. */
  unit?: 'reps' | 'sec' | 'm' | 'min';
}

export interface DuoSession {
  key: string;
  /** Profile id ('ghaith', 'gaby', or a generated id for anyone added later). */
  profile: string;
  /** Monday of the week it counts toward. */
  weekStart: ISODate;
  /** Which of the program's days this is (not which weekday it was done), or 'custom'. */
  day: string;
  /**
   * The plan as it stood when the session was started. Absent on sessions
   * from before programs could be edited: those read the couple program of
   * their week. Kept so editing a program never rewrites a past session.
   */
  plan?: { title: string; slots: import('../domain/duo').SlotDef[] };
  /** Custom workouts only: their name and the exercises picked. Not part of
   * the weekly program, so they are never scored. */
  customName?: string;
  customPlan?: DuoCustomSlot[];
  /** Program sessions only: exercises dropped for this session (a machine
   * was taken, an injury). They leave the plan, so finishing the rest still
   * completes the session. */
  removedSlots?: string[];
  /** Program sessions only: exercises added on the day. Logged and counted in
   * volume, but not part of the plan, so they never add points. */
  extras?: DuoCustomSlot[];
  /** Local date it was actually done. */
  date: ISODate;
  /** Latest log on or before `date`, frozen so past weeks never change. */
  bodyweight: number;
  exercises: DuoExercise[];
  note?: string;
  deload: boolean;
  status: 'in_progress' | 'complete';
  startedAt: number;
  endedAt?: number;
  /** Last local or merged edit; the sync layer's tiebreaker. */
  updatedAt?: number;
}

export interface DuoWeight {
  /** profile:date */
  key: string;
  profile: string;
  date: ISODate;
  kg: number;
  updatedAt: number;
}

// ── Config ────────────────────────────────────────────────────────────────

/**
 * Key/value rather than columns: config keys arrive one slice at a time
 * (calorieTarget, splitDefinition, currentPhase...) and a KV store absorbs
 * each one without a schema version bump. `value` is typed per key by the
 * accessors in ./config.ts, which are the only sanctioned way in.
 */
export interface ConfigEntry {
  key: string;
  value: unknown;
}

export class AtlasDB extends Dexie {
  sleepLogs!: EntityTable<SleepLog, 'date'>;
  weightLogs!: EntityTable<WeightLog, 'date'>;
  foodLogs!: EntityTable<FoodLog, 'id'>;
  workouts!: EntityTable<Workout, 'id'>;
  focusSessions!: EntityTable<FocusSession, 'id'>;
  lifeLogs!: EntityTable<LifeLog, 'date'>;
  photos!: EntityTable<Photo, 'id'>;
  inbody!: EntityTable<InBodyReading, 'id'>;
  craftItems!: EntityTable<CraftItem, 'id'>;
  letters!: EntityTable<Letter, 'weekStart'>;
  config!: EntityTable<ConfigEntry, 'key'>;
  foodItems!: EntityTable<FoodItem, 'id'>;
  plates!: EntityTable<Plate, 'id'>;
  duoSessions!: EntityTable<DuoSession, 'key'>;
  duoWeights!: EntityTable<DuoWeight, 'key'>;

  constructor() {
    super('atlas');
    // Indexes are for what gets queried: a day, or a range of days.
    this.version(1).stores({
      sleepLogs: 'date',
      weightLogs: 'date',
      foodLogs: '++id, date, itemId',
      workouts: '++id, date, sessionType',
      focusSessions: '++id, start, tag',
      lifeLogs: 'date',
      photos: '++id, date, type',
      config: 'key',
    });
    // v2: the full app. Existing tables untouched — sleep data carries over
    // byte for byte. focusSessions rows gain an un-indexed `area` property
    // ('work' | 'craft') which needs no schema change.
    this.version(2).stores({
      inbody: '++id, date',
      craftItems: '++id, status',
    });
    this.version(3).stores({
      letters: 'weekStart',
    });
    // v4: food rebuilt around a real food database. foodLogs moves from a
    // free-text itemId to a numeric foodId — old rows keep their data (the
    // snapshotted kcal/protein/fat/carbs still sum correctly into past
    // totals) but no longer resolve to a name, which is fine: the old
    // widget only ever logged loose "quick" entries.
    this.version(4).stores({
      foodLogs: '++id, date, foodId, plateId',
      foodItems: '++id, name, favourite',
      plates: '++id, name',
    });
    // v5: schema drift cleanup. v4 changed the shape of new foodLogs rows
    // but left the old ones alone, so the table carried two shapes at once
    // and the declared type was a lie for half of it. Same story for
    // `status` on workouts, added after the first sessions were logged.
    //
    // Both are data-only migrations — no index changes — so the stores()
    // call restates v4 unchanged and the work happens in upgrade().
    this.version(5)
      .stores({
        foodLogs: '++id, date, foodId, plateId',
      })
      .upgrade(async (tx) => {
        await tx
          .table('foodLogs')
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            if (row.foodId !== undefined) return;
            // A pre-v4 quick entry: keep the meal, say plainly that it
            // references no food rather than inventing an id for it.
            row.foodId = null;
            row.source = 'quick';
            delete row.itemId;
          });
        await tx
          .table('workouts')
          .toCollection()
          .modify((row: Record<string, unknown>) => {
            // Rows predating the field. Every read already treats absent as
            // complete (the filters test `!== 'in_progress'`), so this
            // changes no behaviour — it makes the stored data say what the
            // app already believes, which matters once it's exported.
            if (row.status === undefined) row.status = 'complete';
          });
      });
    // v6: the two-person program. Two new tables, nothing existing touched.
    this.version(6).stores({
      duoSessions: 'key, profile, weekStart',
      duoWeights: 'key, profile, date',
    });
  }
}

export const db = new AtlasDB();
