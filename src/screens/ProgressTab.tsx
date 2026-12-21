import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { TabHeader } from '../components/Chrome';
import { SketchCard } from '../components/Sketch';
import { getTargets } from '../db/config';
import { bodyweightOn, getDeloadWeeks, getOwner, weightSeries } from '../db/duo';
import { logOwner } from '../db/foods';
import { getProgramVersions } from '../db/profiles';
import { db, type DuoSession } from '../db/schema';
import type { ModuleFlags } from '../domain/commitments';
import { bestE1rm, buildHistory, epley, weekScore, type Profile } from '../domain/duo';
import { LIBRARY } from '../domain/exerciseLibrary';
import { unitLabel } from '../domain/program';
import type { RampConfig } from '../domain/ramp';
import { addDays, formatDayLabel, weekStartOf } from '../domain/time';
import { useNav } from '../nav';
import { HabitsProgress } from './Progress';
import { daysForWeek } from './train/Board';
import { Chip, fmt, LineChart, nameOf, useProfiles } from './train/ui';

const UNIT_BY_NAME = new Map(LIBRARY.map((e) => [e.name, e.unit]));

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <SketchCard filter="rough2" className="px-4 pt-3 pb-3">
      <span className="annot">{label}</span>
      <p className="tnum text-[26px] leading-tight font-semibold">{value}</p>
      {sub && <p className="caption">{sub}</p>}
    </SketchCard>
  );
}

export function Progress({
  ramp,
  today,
  moduleFlags,
  profile,
}: {
  ramp: RampConfig | null;
  today: string;
  moduleFlags: ModuleFlags;
  profile: Profile;
}) {
  const nav = useNav();
  const profiles = useProfiles();
  const owner = getOwner();
  const [pick, setPick] = useState<string | null>(null);
  const [allLifts, setAllLifts] = useState(false);

  const data = useLiveQuery(async () => {
    const weekStart = weekStartOf(today);
    const from = addDays(today, -6);
    const [sessions, legacy, weights, versions, deloadWeeks, food, bw] = await Promise.all([
      db.duoSessions.where('profile').equals(profile).toArray(),
      db.workouts.toArray(),
      weightSeries(profile),
      getProgramVersions(profile),
      getDeloadWeeks(),
      db.foodLogs.where('date').between(from, today, true, true).toArray(),
      bodyweightOn(profile, today),
    ]);
    const targets = await getTargets(profile, owner, bw);
    return { sessions, legacy, weights, versions, deloadWeeks, food: food.filter((r) => logOwner(r, owner) === profile), bw, targets, weekStart };
  }, [profile, today, owner]);

  const hist = useMemo(
    () => (data ? buildHistory(profile, data.sessions as DuoSession[], data.legacy, undefined, data.bw, owner) : []),
    [data, profile, owner],
  );
  // Lifts, most recently trained first.
  const names = useMemo(() => {
    const last = new Map<string, string>();
    for (const h of hist) last.set(h.name, h.date);
    return [...last.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([n]) => n);
  }, [hist]);

  if (!data) return null;
  const name = pick && names.includes(pick) ? pick : (names[0] ?? null);
  const unit = name ? (UNIT_BY_NAME.get(name) ?? 'reps') : 'reps';
  const timed = unit !== 'reps';
  const pts = hist
    .filter((h) => h.name === name)
    .map((h) => ({
      date: h.date,
      v: timed ? Math.max(...h.sets.map((s) => s.reps)) : Math.max(...h.sets.map((s) => epley(s.load, s.reps))),
    }));

  // The last eight weeks against each week's own plan.
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(data.weekStart, -7 * (7 - i)));
  const completion = weeks.map((w) => {
    const s = weekScore(
      data.sessions.filter((x) => x.weekStart === w),
      data.deloadWeeks.includes(w),
      daysForWeek(data.versions, w) ?? [],
    );
    return s.planned ? s.completionPct : null;
  });

  // Food: the last seven days, counting only days with something logged.
  const byDay = new Map<string, { kcal: number; protein: number }>();
  for (const r of data.food) {
    const d = byDay.get(r.date) ?? { kcal: 0, protein: 0 };
    d.kcal += r.kcal;
    d.protein += r.protein;
    byDay.set(r.date, d);
  }
  const days = [...byDay.values()];
  const avg = (f: (d: { kcal: number; protein: number }) => number) =>
    days.length ? Math.round(days.reduce((n, d) => n + f(d), 0) / days.length) : 0;
  const shown = allLifts ? names : names.slice(0, 10);
  const lastW = data.weights[data.weights.length - 1];
  const firstW = data.weights.find((w) => w.date >= addDays(today, -28)) ?? data.weights[0];

  return (
    <div className="flex flex-col gap-5">
      <TabHeader title="Progress" annot={profiles.length > 1 ? nameOf(profiles, profile) : `week of ${formatDayLabel(data.weekStart)}`} />

      <div className="grid grid-cols-2 gap-3">
        <Mini
          label="bodyweight"
          value={lastW ? `${lastW.kg} kg` : '—'}
          sub={lastW && firstW && firstW.date !== lastW.date ? `${lastW.kg - firstW.kg >= 0 ? '+' : ''}${fmt(lastW.kg - firstW.kg)} kg in 4 wks` : undefined}
        />
        <Mini label="this week" value={completion[7] === null ? '—' : `${completion[7]}%`} sub="of planned sets" />
        <Mini label="calories" value={days.length ? avg((d) => d.kcal).toLocaleString() : '—'} sub={`7-day avg · goal ${data.targets.kcal.toLocaleString()}`} />
        <Mini
          label="protein"
          value={days.length ? `${avg((d) => d.protein)} g` : '—'}
          sub={`7-day avg · ${data.targets.protein.min}–${data.targets.protein.max} g`}
        />
      </div>
      {days.length > 0 && days.length < 7 && (
        <p className="caption -mt-3">Food averages use the {days.length} day{days.length === 1 ? '' : 's'} with something logged.</p>
      )}

      <SketchCard className="px-4 pt-4 pb-3">
        <span className="hand text-[24px]">{timed ? 'best per session' : 'best e1RM per session'}</span>
        {names.length === 0 ? (
          <p className="caption mt-1">Log a workout and each lift gets a line here.</p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap gap-2">
              {shown.map((n) => (
                <Chip key={n} on={n === name} onClick={() => setPick(n)}>
                  {n}
                </Chip>
              ))}
              {names.length > 10 && (
                <button onClick={() => setAllLifts((v) => !v)} className="hand px-2 text-[17px] underline">
                  {allLifts ? 'fewer' : `all ${names.length}`}
                </button>
              )}
            </div>
            <div className="mt-3">
              <LineChart labels={pts.map((p) => formatDayLabel(p.date))} series={[{ color: 'var(--accent)', pts: pts.map((p) => p.v) }]} />
            </div>
            {name && (
              <p className="tnum caption mt-1">
                {timed
                  ? `best ever ${Math.max(0, ...pts.map((p) => p.v))} ${unitLabel(unit)}`
                  : `best ever ${fmt(bestE1rm(hist, name))} kg (estimated one-rep max)`}
              </p>
            )}
          </>
        )}
      </SketchCard>

      <SketchCard className="px-4 pt-4 pb-3">
        <span className="hand text-[24px]">consistency</span>
        <p className="caption">Sets done ÷ planned, the last 8 weeks.</p>
        <div className="mt-2 flex h-[90px] items-end gap-1.5">
          {completion.map((c, i) => (
            <div key={weeks[i]} className="flex h-full flex-1 flex-col items-center gap-1">
              <div className="relative w-full flex-1 bg-[var(--sunk)]">
                <div
                  className="absolute right-0 bottom-0 left-0"
                  style={{ height: `${Math.min(100, c ?? 0)}%`, background: (c ?? 0) >= 100 ? 'var(--success)' : 'var(--accent)' }}
                />
              </div>
              <span className="tnum text-[10px] text-[var(--ink-muted)]">{formatDayLabel(weeks[i]!).split(' ').slice(-1)[0]}</span>
            </div>
          ))}
        </div>
      </SketchCard>

      <SketchCard className="px-4 pt-4 pb-3">
        <span className="hand text-[24px]">bodyweight</span>
        <div className="mt-2">
          <LineChart
            labels={data.weights.map((w) => formatDayLabel(w.date))}
            series={[{ color: 'var(--accent)', pts: data.weights.map((w) => w.kg) }]}
          />
        </div>
      </SketchCard>

      {moduleFlags.body && profile === owner && (
        <button onClick={() => nav.push({ name: 'body' })} className="text-left">
          <SketchCard filter="rough2" className="px-5 pt-4 pb-4">
            <span className="hand text-[24px]">body →</span>
            <p className="caption mt-1">Weight trend and plan, stages{moduleFlags.insight ? ', composition and InBody' : ''}, and the old training log.</p>
          </SketchCard>
        </button>
      )}

      {moduleFlags.sleep && ramp && profile === owner && <HabitsProgress ramp={ramp} today={today} moduleFlags={moduleFlags} />}
    </div>
  );
}
