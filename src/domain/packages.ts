import type { ISODate } from '../db/schema';
import { DUO_PROGRAM, type SlotDef } from './duo';
import { libByName, newId, slotFromLib, type Program, type WeekRule } from './program';

/**
 * Recommended programs ("packages"). Each is a complete week, ready to use as
 * it is or to customise: starting one copies it into the person's own program,
 * which they can then change day by day and exercise by exercise.
 *
 * Every exercise is named exactly as it appears in the exercise library, so a
 * package carries the library's muscles and angles (the coverage chart works
 * on it) and its sensible swaps. A test keeps that true.
 */

export type Goal = 'muscle' | 'strength' | 'fat-loss' | 'athletic' | 'general' | 'glutes';
export type Level = 'beginner' | 'intermediate' | 'advanced';
export type Setting = 'gym' | 'dumbbells' | 'park';

export const GOAL_LABEL: Record<Goal, string> = {
  muscle: 'build muscle',
  strength: 'get stronger',
  'fat-loss': 'lose fat, keep muscle',
  athletic: 'athletic & explosive',
  general: 'general fitness',
  glutes: 'glutes & legs',
};

export interface PkgItem {
  name: string;
  sets: number;
  /** "6-8", or "20" for a fixed count / time. */
  reps: string;
  rest: number;
  group?: string;
  note?: string;
}

export interface PkgDay {
  title: string;
  /** 0 = Monday … 6 = Sunday. */
  weekday: number;
  items: PkgItem[];
}

export interface PackageDef {
  id: string;
  name: string;
  tagline: string;
  description: string;
  goals: Goal[];
  level: Level;
  setting: Setting;
  minutes: number;
  weeks?: number;
  rules?: WeekRule[];
  notes: string[];
  days: PkgDay[];
}

const x = (name: string, sets: number, reps: string, rest: number, o: Partial<PkgItem> = {}): PkgItem => ({
  name, sets, reps, rest, ...o,
});
/** A superset: one set of each back to back, then rest. */
const ss = (letter: string, a: PkgItem, b: PkgItem): PkgItem[] => [
  { ...a, group: letter, rest: 0 },
  { ...b, group: letter },
];

/** The standard 8-week progression for the focus packages. */
const FOCUS_RULES: WeekRule[] = [
  { weeks: [1, 2, 3], note: 'Use the rep ranges as written. Top of the range on every set? Add weight next session.' },
  { weeks: [4], note: 'Lighter week: 3 sets per exercise, same weights, stop 3 reps short of failure.', setCap: 3 },
  { weeks: [5, 6, 7], note: 'First exercise of each day: drop the reps by 2 and go heavier. Everything else keeps progressing.', firstRepShift: 2 },
  { weeks: [8], note: 'Deload: 2 sets at about 10% lighter. Then start the next package.', setCap: 2 },
];

const SESSION_RULES = [
  '2 lighter warm-up sets before the first exercise (not counted).',
  'Stop each set 1–2 reps short of failure.',
  'Superset: one set of each exercise back to back, then rest.',
];

const KNEE = 'just before 90°';

const PUSH: PkgItem[] = [
  x('Barbell Bench Press', 4, '6-8', 120),
  x('Seated DB Shoulder Press', 4, '8-10', 90),
  x('Incline DB Press', 4, '8-12', 90),
  ...ss('A', x('DB Lateral Raise', 4, '12-15', 60), x('Rope Pressdown', 4, '10-12', 60)),
];
const PULL: PkgItem[] = [
  x('Pull-Up', 4, '6-8', 120),
  x('Chest-Supported Row', 4, '8-10', 90),
  x('Lat Pulldown', 4, '10-12', 90),
  ...ss('A', x('Face Pull', 4, '12-15', 60), x('EZ-Bar Curl', 4, '10-12', 60)),
];
const LEGS: PkgItem[] = [
  x('Barbell Back Squat', 4, '6-8', 120, { note: KNEE }),
  x('Romanian Deadlift', 4, '8-10', 120),
  x('Hip Thrust', 4, '8-12', 90),
  ...ss('A', x('Lying Leg Curl', 4, '10-12', 60), x('Standing Calf Raise', 4, '12-15', 60)),
];

export const PACKAGES: PackageDef[] = [
  {
    id: 'cut-3',
    name: 'Cut: keep all muscle',
    tagline: 'Full body, 3 days, built for a calorie deficit',
    description:
      'Full body three days a week, so every muscle is hit two or three times a week. On a deficit that holds on to muscle better than training each muscle once. Alternate the days: A–B–A one week, B–A–B the next.',
    goals: ['fat-loss', 'general'],
    level: 'intermediate',
    setting: 'gym',
    minutes: 45,
    weeks: 8,
    rules: [{ weeks: [4, 8], note: 'Feeling run down? Do 3 sets instead of 4 this week.' }],
    notes: [
      'The goal is to hold your weights, not to add them.',
      'Keep walking on your off days.',
      ...SESSION_RULES,
    ],
    days: [
      {
        title: 'Day A',
        weekday: 1,
        items: [
          x('Barbell Back Squat', 4, '6-8', 120, { note: KNEE }),
          x('Barbell Bench Press', 4, '6-8', 120),
          x('Pull-Up', 4, '6-8', 120),
          ...ss('A', x('DB Lateral Raise', 4, '12-15', 60), x('Rope Pressdown', 4, '10-12', 60)),
        ],
      },
      {
        title: 'Day B',
        weekday: 3,
        items: [
          x('Romanian Deadlift', 4, '6-8', 120),
          x('Seated DB Shoulder Press', 4, '8-10', 90),
          x('Chest-Supported Row', 4, '8-10', 90),
          ...ss('A', x('Face Pull', 4, '12-15', 60), x('EZ-Bar Curl', 4, '10-12', 60)),
        ],
      },
      {
        title: 'Day A again (B next week)',
        weekday: 5,
        items: [
          x('Barbell Back Squat', 4, '6-8', 120, { note: KNEE }),
          x('Barbell Bench Press', 4, '6-8', 120),
          x('Pull-Up', 4, '6-8', 120),
          ...ss('A', x('DB Lateral Raise', 4, '12-15', 60), x('Rope Pressdown', 4, '10-12', 60)),
        ],
      },
    ],
  },
  {
    id: 'legs-4',
    name: 'Leg focus',
    tagline: 'Legs twice a week: a squat day and a hinge day',
    description:
      'Legs twice a week, one day built around the squat and one around the hip hinge. Upper body gets one push day and one pull day. Knee-friendly: squats stop just before 90°.',
    goals: ['muscle', 'glutes'],
    level: 'intermediate',
    setting: 'gym',
    minutes: 45,
    weeks: 8,
    rules: FOCUS_RULES,
    notes: ['Builds muscle best at maintenance calories or slightly above.', ...SESSION_RULES],
    days: [
      {
        title: 'Legs A · squat focus',
        weekday: 0,
        items: [
          x('Barbell Back Squat', 4, '6-8', 120, { note: KNEE }),
          x('High-Foot Leg Press', 4, '10-12', 90, { note: 'limited depth' }),
          x('DB Reverse Lunge', 4, '8-10', 90),
          ...ss('A', x('Lying Leg Curl', 4, '10-12', 60), x('Standing Calf Raise', 4, '12-15', 60)),
        ],
      },
      { title: 'Push', weekday: 1, items: PUSH },
      { title: 'Pull', weekday: 3, items: PULL },
      {
        title: 'Legs B · hinge focus',
        weekday: 5,
        items: [
          x('Romanian Deadlift', 4, '6-8', 120),
          x('Hip Thrust', 4, '8-10', 90),
          x('DB Step-Up', 4, '8-10', 90, { note: 'knee-height box' }),
          ...ss('A', x('Seated Leg Curl', 4, '10-12', 60), x('Seated Calf Raise', 4, '12-15', 60)),
        ],
      },
    ],
  },
  {
    id: 'chest-4',
    name: 'Chest focus',
    tagline: 'A heavy chest day and a volume chest day',
    description:
      'Chest twice a week: one heavy day led by the flat bench, one volume day led by incline work. Back and legs get a day each.',
    goals: ['muscle', 'strength'],
    level: 'intermediate',
    setting: 'gym',
    minutes: 45,
    weeks: 8,
    rules: FOCUS_RULES,
    notes: ['Builds muscle best at maintenance calories or slightly above.', ...SESSION_RULES],
    days: [
      {
        title: 'Chest A · heavy',
        weekday: 0,
        items: [
          x('Barbell Bench Press', 4, '5-7', 150),
          x('Incline DB Press', 4, '8-10', 90),
          x('Seated DB Shoulder Press', 4, '8-10', 90),
          ...ss('A', x('DB Lateral Raise', 4, '12-15', 60), x('Rope Pressdown', 4, '10-12', 60)),
        ],
      },
      { title: 'Pull', weekday: 1, items: PULL },
      {
        title: 'Chest B · volume',
        weekday: 3,
        items: [
          x('Incline Barbell Press', 4, '6-8', 120, { note: '30° bench' }),
          x('Machine Chest Press', 4, '8-10', 90, { note: 'or weighted dips' }),
          x('Low-to-High Cable Fly', 4, '12-15', 60),
          ...ss('A', x('Overhead Cable Triceps Extension', 4, '10-12', 60), x('Push-Up', 4, '10-20', 60, { note: 'near failure' })),
        ],
      },
      { title: 'Legs', weekday: 5, items: LEGS },
    ],
  },
  {
    id: 'back-4',
    name: 'Back focus',
    tagline: 'A width day and a thickness day',
    description:
      'Back twice a week: one day for width (vertical pulls), one for thickness (rows). Push and legs get a day each.',
    goals: ['muscle'],
    level: 'intermediate',
    setting: 'gym',
    minutes: 45,
    weeks: 8,
    rules: FOCUS_RULES,
    notes: ['Builds muscle best at maintenance calories or slightly above.', ...SESSION_RULES],
    days: [
      {
        title: 'Back A · width',
        weekday: 0,
        items: [
          x('Pull-Up', 4, '6-8', 120, { note: 'add weight once you hit 10 reps' }),
          x('Chest-Supported Row', 4, '8-10', 90),
          x('Straight-Arm Pulldown', 4, '12-15', 60),
          ...ss('A', x('Face Pull', 4, '12-15', 60), x('Hammer Curl', 4, '10-12', 60)),
        ],
      },
      { title: 'Push', weekday: 1, items: PUSH },
      {
        title: 'Back B · thickness',
        weekday: 3,
        items: [
          x('Barbell Row', 4, '6-8', 120),
          x('One-Arm DB Row', 4, '8-10', 90),
          x('Wide-Grip Lat Pulldown', 4, '10-12', 90),
          ...ss('A', x('Bent-Over DB Rear Delt Raise', 4, '12-15', 60), x('EZ-Bar Curl', 4, '10-12', 60)),
        ],
      },
      { title: 'Legs', weekday: 5, items: LEGS },
    ],
  },
  {
    id: 'shoulders-4',
    name: 'Shoulder focus',
    tagline: 'A heavy press day and a side & rear delt day',
    description:
      'Shoulders twice a week: one heavy pressing day and one day of side and rear delt volume, the parts that make shoulders look wider.',
    goals: ['muscle'],
    level: 'intermediate',
    setting: 'gym',
    minutes: 45,
    weeks: 8,
    rules: FOCUS_RULES,
    notes: ['Builds muscle best at maintenance calories or slightly above.', ...SESSION_RULES],
    days: [
      {
        title: 'Shoulders A · heavy press',
        weekday: 0,
        items: [
          x('Standing Barbell Overhead Press', 4, '5-7', 150),
          x('Barbell Bench Press', 4, '6-8', 120),
          x('DB Lateral Raise', 4, '12-15', 60),
          ...ss('A', x('Incline DB Press', 4, '8-12', 90), x('Rope Pressdown', 4, '10-12', 90)),
        ],
      },
      { title: 'Pull', weekday: 1, items: PULL },
      {
        title: 'Shoulders B · side & rear delts',
        weekday: 3,
        items: [
          x('Seated DB Shoulder Press', 4, '8-10', 90),
          x('Cable Lateral Raise', 4, '12-15', 60, { note: 'one arm at a time' }),
          x('Reverse Pec Deck', 4, '12-15', 60),
          ...ss('A', x('Hammer Curl', 4, '10-12', 60), x('Overhead Cable Triceps Extension', 4, '10-12', 60)),
        ],
      },
      { title: 'Legs', weekday: 5, items: LEGS },
    ],
  },
  {
    id: 'athletic-4',
    name: 'Balance & explosiveness',
    tagline: 'Two power days, a balance day, a strength day',
    description:
      'Do the explosive work fresh at the start of the session and stop a set as soon as the reps slow down. Knee care: land softly, step down from the box instead of jumping down, no depth jumps.',
    goals: ['athletic', 'general'],
    level: 'intermediate',
    setting: 'gym',
    minutes: 45,
    weeks: 8,
    rules: [
      { weeks: [1, 2, 3, 5, 6, 7], note: 'Jumps and throws keep the same reps: add height, distance or a heavier ball when they feel easy.' },
      { weeks: [4], note: 'Lighter week: 3 sets per exercise.', setCap: 3 },
      { weeks: [8], note: 'Deload: 2 sets, about 10% lighter.', setCap: 2 },
    ],
    notes: SESSION_RULES,
    days: [
      {
        title: 'Lower power',
        weekday: 0,
        items: [
          x('Box Jump (step down)', 4, '3', 120),
          x('Kettlebell Swing', 4, '10', 90),
          x('Trap-Bar Deadlift', 4, '4-5', 150, { note: 'lift fast' }),
          ...ss('A', x('DB Single-Leg RDL', 4, '8', 60), x('Pallof Press', 4, '10', 60)),
        ],
      },
      {
        title: 'Upper power',
        weekday: 1,
        items: [
          x('Medicine Ball Chest Pass', 4, '5', 90, { note: 'against a wall' }),
          x('Landmine Push Press', 4, '5', 90),
          x('Explosive Pull-Up', 4, '4-5', 120, { note: 'pull fast' }),
          x('Barbell Bench Press', 4, '5', 120),
        ],
      },
      {
        title: 'Balance & agility',
        weekday: 3,
        items: [
          x('Lateral Skater Bound', 4, '5', 90, { note: 'hold each landing 2 s' }),
          x('Medicine Ball Rotational Throw', 4, '5', 60),
          x('DB Step-Up', 4, '6', 90, { note: 'knee-height box' }),
          ...ss('A', x('Copenhagen Plank', 4, '20', 60), x('Farmer Carry', 4, '30', 60)),
        ],
      },
      {
        title: 'Strength',
        weekday: 5,
        items: [
          x('Barbell Back Squat', 4, '5', 150, { note: KNEE }),
          x('Romanian Deadlift', 4, '6', 120),
          x('Seated DB Shoulder Press', 4, '6-8', 90),
          x('Chest-Supported Row', 4, '6-8', 90),
        ],
      },
    ],
  },
  {
    id: 'beginner-3',
    name: 'Beginner full body',
    tagline: 'Three short machine-friendly sessions',
    description:
      'The easiest way in: three full-body sessions a week on machines and dumbbells, so you learn the movements safely and still progress every week.',
    goals: ['general', 'muscle', 'fat-loss'],
    level: 'beginner',
    setting: 'gym',
    minutes: 40,
    notes: [
      'Pick a weight you could lift 2–3 more times. Hit the top of the range on every set? Go up a little next time.',
      'Rest days are part of the plan.',
    ],
    days: [
      {
        title: 'Full body A',
        weekday: 0,
        items: [
          x('Leg Press', 3, '10-12', 90),
          x('Machine Chest Press', 3, '10-12', 90),
          x('Lat Pulldown', 3, '10-12', 90),
          x('Machine Shoulder Press', 2, '10-12', 75),
          x('Seated Leg Curl', 2, '10-12', 60),
          x('Plank', 2, '30', 45),
        ],
      },
      {
        title: 'Full body B',
        weekday: 2,
        items: [
          x('Goblet Squat', 3, '10-12', 90),
          x('Incline DB Press', 3, '10-12', 90),
          x('Seated Cable Row', 3, '10-12', 90),
          x('DB Lateral Raise', 2, '12-15', 60),
          x('DB Romanian Deadlift', 2, '10-12', 75),
          x('Dead Bug', 2, '10', 45),
        ],
      },
      {
        title: 'Full body C',
        weekday: 4,
        items: [
          x('Hack Squat', 3, '10-12', 90),
          x('Flat DB Press', 3, '10-12', 90),
          x('Chest-Supported Row', 3, '10-12', 90),
          x('Face Pull', 2, '12-15', 60),
          x('Machine Hip Thrust', 2, '10-12', 75),
          x('Cable Crunch', 2, '12-15', 45),
        ],
      },
    ],
  },
  {
    id: 'upper-lower-4',
    name: 'Upper / lower',
    tagline: 'Four days, every muscle twice a week',
    description:
      'The classic four-day split: two upper days and two lower days. A strength-leaning day and a volume day for each half.',
    goals: ['muscle', 'strength'],
    level: 'intermediate',
    setting: 'gym',
    minutes: 55,
    weeks: 8,
    rules: FOCUS_RULES,
    notes: SESSION_RULES,
    days: [
      {
        title: 'Upper · strength',
        weekday: 0,
        items: [
          x('Barbell Bench Press', 4, '5-7', 150),
          x('Barbell Row', 4, '6-8', 120),
          x('Seated DB Shoulder Press', 3, '8-10', 90),
          x('Lat Pulldown', 3, '8-10', 90),
          ...ss('A', x('EZ-Bar Curl', 3, '10-12', 60), x('Triceps Pressdown', 3, '10-12', 60)),
        ],
      },
      {
        title: 'Lower · strength',
        weekday: 1,
        items: [
          x('Barbell Back Squat', 4, '5-7', 150),
          x('Romanian Deadlift', 3, '6-8', 120),
          x('Leg Press', 3, '10-12', 90),
          x('Seated Leg Curl', 3, '10-12', 60),
          x('Standing Calf Raise', 3, '10-12', 60),
        ],
      },
      {
        title: 'Upper · volume',
        weekday: 3,
        items: [
          x('Incline DB Press', 3, '8-12', 90),
          x('Chest-Supported Row', 3, '8-12', 90),
          x('Pec Deck', 3, '12-15', 60),
          x('Cable Lateral Raise', 3, '12-15', 60),
          ...ss('A', x('Incline DB Curl', 3, '10-12', 60), x('Overhead Cable Triceps Extension', 3, '10-12', 60)),
        ],
      },
      {
        title: 'Lower · volume',
        weekday: 4,
        items: [
          x('Hack Squat', 3, '8-12', 120),
          x('Hip Thrust', 3, '8-12', 90),
          x('DB Bulgarian Split Squat', 3, '10-12', 90),
          x('Lying Leg Curl', 3, '10-12', 60),
          x('Seated Calf Raise', 3, '12-15', 60),
          x('Hanging Leg Raise', 3, '10-15', 60),
        ],
      },
    ],
  },
  {
    id: 'ppl-6',
    name: 'Push / pull / legs',
    tagline: 'Six days for the committed',
    description:
      'Push, pull and legs, twice through the week. The most volume of any package: pick it if you enjoy training most days and can recover from it.',
    goals: ['muscle'],
    level: 'advanced',
    setting: 'gym',
    minutes: 55,
    weeks: 8,
    rules: FOCUS_RULES,
    notes: SESSION_RULES,
    days: [
      {
        title: 'Push A',
        weekday: 0,
        items: [
          x('Barbell Bench Press', 4, '6-8', 150),
          x('Seated DB Shoulder Press', 3, '8-10', 90),
          x('Incline Machine Press', 3, '10-12', 90),
          x('Cable Lateral Raise', 3, '12-15', 60),
          x('Rope Pressdown', 3, '10-12', 60),
        ],
      },
      {
        title: 'Pull A',
        weekday: 1,
        items: [
          x('Pull-Up', 4, '6-8', 120),
          x('Barbell Row', 3, '8-10', 120),
          x('Straight-Arm Pulldown', 3, '12-15', 60),
          x('Face Pull', 3, '12-15', 60),
          x('Incline DB Curl', 3, '10-12', 60),
        ],
      },
      {
        title: 'Legs A',
        weekday: 2,
        items: [
          x('Barbell Back Squat', 4, '6-8', 150),
          x('Romanian Deadlift', 3, '8-10', 120),
          x('Leg Extension', 3, '12-15', 60),
          x('Seated Leg Curl', 3, '10-12', 60),
          x('Standing Calf Raise', 4, '10-12', 60),
        ],
      },
      {
        title: 'Push B',
        weekday: 3,
        items: [
          x('Incline DB Press', 4, '8-10', 120),
          x('Machine Shoulder Press', 3, '10-12', 90),
          x('Cable Crossover', 3, '12-15', 60),
          x('DB Lateral Raise', 3, '12-15', 60),
          x('Overhead Cable Triceps Extension', 3, '10-12', 60),
        ],
      },
      {
        title: 'Pull B',
        weekday: 4,
        items: [
          x('Lat Pulldown', 4, '8-10', 120),
          x('Seated Cable Row', 3, '10-12', 90),
          x('Reverse Pec Deck', 3, '12-15', 60),
          x('DB Shrug', 3, '10-15', 60),
          x('Hammer Curl', 3, '10-12', 60),
        ],
      },
      {
        title: 'Legs B',
        weekday: 5,
        items: [
          x('Hack Squat', 4, '8-10', 120),
          x('Hip Thrust', 3, '8-12', 90),
          x('DB Walking Lunge', 3, '10-14', 90),
          x('Lying Leg Curl', 3, '10-12', 60),
          x('Cable Crunch', 3, '10-15', 60),
        ],
      },
    ],
  },
  {
    id: 'glutes-4',
    name: 'Glutes & legs',
    tagline: 'Lower body twice, upper body twice',
    description:
      'Two lower-body days weighted towards glutes and hamstrings, and two upper days so nothing is left behind. Hip thrusts and hinges are the heart of it.',
    goals: ['glutes', 'muscle'],
    level: 'beginner',
    setting: 'gym',
    minutes: 45,
    weeks: 8,
    rules: FOCUS_RULES,
    notes: SESSION_RULES,
    days: [
      {
        title: 'Glutes & hamstrings',
        weekday: 0,
        items: [
          x('Hip Thrust', 4, '8-12', 120),
          x('Romanian Deadlift', 3, '8-10', 120),
          x('Cable Kickback', 3, '12-15', 60),
          x('Seated Leg Curl', 3, '10-12', 60),
          x('Hip Abduction Machine', 3, '12-15', 60),
        ],
      },
      {
        title: 'Upper body',
        weekday: 1,
        items: [
          x('Lat Pulldown', 3, '10-12', 90),
          x('Machine Chest Press', 3, '10-12', 90),
          x('Seated Cable Row', 3, '10-12', 90),
          x('DB Lateral Raise', 3, '12-15', 60),
          ...ss('A', x('DB Curl', 2, '10-12', 60), x('Rope Pressdown', 2, '10-12', 60)),
        ],
      },
      {
        title: 'Glutes & quads',
        weekday: 3,
        items: [
          x('Barbell Back Squat', 3, '8-10', 120),
          x('DB Bulgarian Split Squat', 3, '8-12', 90),
          x('Leg Press', 3, '10-12', 90),
          x('Back Extension (45°)', 3, '12-15', 60),
          x('Hip Adduction Machine', 3, '12-15', 60),
        ],
      },
      {
        title: 'Upper body + glute pump',
        weekday: 5,
        items: [
          x('Seated DB Shoulder Press', 3, '8-12', 90),
          x('One-Arm DB Row', 3, '10-12', 90),
          x('Incline DB Press', 3, '10-12', 90),
          x('Glute Bridge', 3, '15-20', 45),
          x('Banded Lateral Walk', 2, '15', 45),
          x('Plank', 2, '45', 45),
        ],
      },
    ],
  },
  {
    id: 'dumbbell-3',
    name: 'Dumbbells only',
    tagline: 'Full body at home with a pair of dumbbells',
    description:
      'Everything done with dumbbells and your bodyweight, for training at home or a hotel gym. Three full-body sessions a week.',
    goals: ['general', 'muscle', 'fat-loss'],
    level: 'beginner',
    setting: 'dumbbells',
    minutes: 40,
    notes: ['Too easy at the top of the range? Slow the lowering to 3 seconds before buying heavier dumbbells.'],
    days: [
      {
        title: 'Full body A',
        weekday: 0,
        items: [
          x('Goblet Squat', 3, '10-15', 90),
          x('Flat DB Press', 3, '8-12', 90),
          x('One-Arm DB Row', 3, '10-12', 90),
          x('DB Romanian Deadlift', 3, '10-12', 90),
          x('DB Lateral Raise', 2, '12-15', 60),
          x('Dead Bug', 2, '10', 45),
        ],
      },
      {
        title: 'Full body B',
        weekday: 2,
        items: [
          x('DB Reverse Lunge', 3, '8-12', 90),
          x('Seated DB Shoulder Press', 3, '8-12', 90),
          x('Kroc Row', 2, '10-15', 90),
          x('DB Hip Thrust', 3, '10-15', 75),
          x('Push-Up', 3, '10-20', 60),
          x('Plank', 2, '40', 45),
        ],
      },
      {
        title: 'Full body C',
        weekday: 4,
        items: [
          x('DB Bulgarian Split Squat', 3, '8-12', 90),
          x('Incline DB Press', 3, '8-12', 90),
          x('Renegade Row', 3, '8-10', 90),
          x('DB Single-Leg RDL', 2, '8-12', 75),
          ...ss('A', x('DB Curl', 2, '10-12', 60), x('Overhead DB Triceps Extension', 2, '10-12', 60)),
        ],
      },
    ],
  },
  {
    id: 'park-3',
    name: 'Park: bars and a bench',
    tagline: 'No gym, no weights: three bars, a bench and the floor',
    description:
      'Built for an outdoor fitness corner: a high bar, a chest-height bar, a waist-height bar and a sit-up bench. Full body three days a week, about 40 minutes. Bodyweight only, so you progress by making each exercise harder, not heavier.',
    goals: ['general', 'muscle', 'fat-loss'],
    level: 'intermediate',
    setting: 'park',
    minutes: 40,
    notes: [
      'Top of the range on every set? Make it harder next time: lower for 3 seconds, pause at the hardest point, or move to the harder version in the notes.',
      "Can't reach the bottom of a range? Use the easier version and log it as a swap.",
      'High bar: pull-ups, chin-ups, hanging raises. Chest-height bar: dips. Waist-height bar: rows and incline push-ups.',
      'Knee-friendly: split squats and squats stop just before 90°. Nothing jumps.',
      ...SESSION_RULES.slice(1),
    ],
    days: [
      {
        title: 'Park A · pull + legs',
        weekday: 0,
        items: [
          x('Pull-Up', 4, '5-8', 120, { note: "high bar · under 5? do Negative Pull-Ups (jump up, lower in 4 s)" }),
          x('Bodyweight Split Squat', 3, '10-12', 75, { note: `rear foot on the bench, ${KNEE}` }),
          ...ss(
            'A',
            x('Inverted Row', 3, '8-12', 0, { note: 'waist-height bar · feet further forward = harder' }),
            x('Pike Push-Up', 3, '6-10', 75, { note: 'feet on the bench to make it harder' }),
          ),
          ...ss('B', x('Hanging Knee Raise', 3, '10-15', 0, { note: 'high bar' }), x('Single-Leg Calf Raise', 3, '12-20', 60, { note: 'toes on the platform edge' })),
        ],
      },
      {
        title: 'Park B · push + hinge',
        weekday: 2,
        items: [
          x('Straight Bar Dip', 4, '6-10', 120, { note: 'chest-height bar · too hard? Incline Push-Up on the low bar' }),
          x('Decline Push-Up', 3, '10-15', 75, { note: 'feet on the bench' }),
          x('Bodyweight Single-Leg RDL', 3, '10-12', 60, { note: 'slow, hand on a pole for balance if needed' }),
          ...ss('A', x('Chin-Up', 3, '6-10', 0, { note: 'high bar, palms facing you' }), x('Diamond Push-Up', 3, '8-12', 75)),
          ...ss('B', x('Decline Sit-Up', 3, '10-15', 0, { note: 'the sit-up bench' }), x('Single-Leg Hip Thrust', 3, '10-15', 60, { note: 'shoulders on the bench' })),
        ],
      },
      {
        title: 'Park C · full body + finisher',
        weekday: 4,
        items: [
          x('Pull-Up', 3, '5-8', 120, { note: 'high bar' }),
          x('Bodyweight Squat', 3, '15-25', 60, { note: KNEE }),
          ...ss('A', x('Inverted Row', 3, '10-15', 0, { note: 'waist-height bar' }), x('Push-Up', 3, '12-20', 60)),
          ...ss('B', x('Hanging Leg Raise', 3, '8-12', 0, { note: 'high bar · knees bent if needed' }), x('Plank', 3, '45', 45)),
          x('Burpees', 4, '10', 60, { note: 'no jump at the top if the knee complains' }),
        ],
      },
    ],
  },
  {
    id: 'park-circuit',
    name: 'Park circuit: 2 · 5 · 10',
    tagline: 'Pull-ups, push-ups, sit-ups: ten rounds, a minute between',
    description:
      'One round is 2 pull-ups, 5 push-ups and 10 sit-ups back to back, then a minute of rest. Ten rounds is 20 pull-ups, 50 push-ups and 100 sit-ups in about 25 minutes. Needs a high bar and a sit-up bench (or the floor).',
    goals: ['general', 'fat-loss'],
    level: 'beginner',
    setting: 'park',
    minutes: 25,
    notes: [
      'Each round is A1 → A2 → A3 with no rest, then rest a minute.',
      'All 10 rounds feel easy? Add one pull-up per round first (3 · 5 · 10), then push-ups (3 · 7 · 10), or cut the rest to 45 s.',
      "Can't finish a round? Stop at the rounds you can do cleanly; that's your number to beat next time.",
    ],
    days: [0, 2, 4].map((weekday) => ({
      title: 'Park circuit',
      weekday,
      items: [
        { ...x('Pull-Up', 10, '2', 0, { note: 'high bar, full hang' }), group: 'A' },
        { ...x('Push-Up', 10, '5', 0), group: 'A' },
        { ...x('Decline Sit-Up', 10, '10', 60, { note: 'sit-up bench' }), group: 'A' },
      ],
    })),
  },
];

/** The couple program Atlas started with, offered alongside the rest. */
const COUPLE: PackageDef = {
  id: 'couple-5',
  name: 'Atlas couple program',
  tagline: 'Five days, one body part a day',
  description:
    'The program Atlas was built around: shoulders, back, legs, chest and an optional machine finisher, each about 45 minutes. Made for training together.',
  goals: ['muscle', 'general'],
  level: 'intermediate',
  setting: 'gym',
  minutes: 45,
  notes: ['Double progression: hit the top of the range on every set, then add weight.'],
  days: (['mon', 'tue', 'wed', 'thu', 'sat'] as const).map((d, i) => ({
    title: DUO_PROGRAM[d].title,
    weekday: [0, 1, 2, 3, 5][i]!,
    items: DUO_PROGRAM[d].slots.map((s) => x(s.name, s.sets, `${s.repLow}-${s.repHigh}`, s.rest)),
  })),
};
PACKAGES.push(COUPLE);

export const PACKAGE_BY_ID = new Map(PACKAGES.map((p) => [p.id, p]));

function parseReps(r: string): [number, number] {
  const [lo, hi] = r.split('-').map((n) => Number(n.trim()));
  return [lo ?? 8, hi ?? lo ?? 8];
}

/** A package as a slot: library data where the library knows the exercise. */
function itemSlot(it: PkgItem, id: string): SlotDef {
  const [lo, hi] = parseReps(it.reps);
  const lib = libByName(it.name);
  if (lib) return slotFromLib(lib, id, { sets: it.sets, repLow: lo, repHigh: hi, rest: it.rest, group: it.group, note: it.note });
  // The couple program names a few exercises the library spells differently.
  const couple = Object.values(DUO_PROGRAM).flatMap((d) => d.slots).find((s) => s.name === it.name);
  return {
    id, name: it.name, sets: it.sets, repLow: lo, repHigh: hi, rest: it.rest,
    mult: couple?.mult ?? 1, bodyweight: couple?.bodyweight, alts: couple?.alts ?? [], group: it.group, note: it.note,
  };
}

/** Copy a package into a fresh program of one's own, starting the given week. */
export function programFromPackage(pkg: PackageDef, startWeek: ISODate): Program {
  const token = newId();
  return {
    id: token,
    name: pkg.name,
    packageId: pkg.id,
    startWeek,
    weeks: pkg.weeks,
    rules: pkg.rules,
    notes: pkg.notes,
    days: pkg.days.map((d, i) => {
      const dayId = `${token}-d${i + 1}`;
      return { id: dayId, title: d.title, weekday: d.weekday, slots: d.items.map((it, j) => itemSlot(it, `${dayId}-${j + 1}`)) };
    }),
    updatedAt: Date.now(),
  };
}

export interface Answers {
  goal: Goal;
  days: number;
  level: Level;
  setting: Setting;
}

/** Packages ranked for a person's answers: goal first, then days, then setting and level. */
export function recommend(a: Answers): PackageDef[] {
  const score = (p: PackageDef) =>
    (p.goals[0] === a.goal ? 6 : p.goals.includes(a.goal) ? 4 : 0) +
    (p.days.length === a.days ? 3 : Math.abs(p.days.length - a.days) === 1 ? 1 : -2) +
    (p.setting === a.setting ? 3 : a.setting !== 'gym' ? -6 : 0) +
    (p.level === a.level ? 1 : a.level === 'beginner' && p.level === 'advanced' ? -3 : 0);
  return [...PACKAGES].sort((x1, x2) => score(x2) - score(x1));
}
