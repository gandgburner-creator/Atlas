import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '../components/Button';
import { NumberField, parseNum } from '../components/Chrome';
import { Icon } from '../components/Icon';
import { SketchCard } from '../components/Sketch';
import { getModuleFlags, getTargets } from '../db/config';
import { bodyweightOn, getDeloadWeeks, getOwner, logBodyweight, weightSeries } from '../db/duo';
import { foodLogsFor } from '../db/foods';
import { getProgramVersions } from '../db/profiles';
import { db } from '../db/schema';
import { DEFAULT_MODULE_FLAGS } from '../domain/commitments';
import { sessionStats, weekStartFor, type Profile } from '../domain/duo';
import { daySets, planForDay, versionAt, WEEKDAY_SHORT, weekdayOf } from '../domain/program';
import type { RampConfig } from '../domain/ramp';
import { addDays, formatDayLabel, formatWeekday } from '../domain/time';
import { useNav } from '../nav';
import { DailyRings } from './Home';
import { Onboarding } from './Onboarding';
import { openInTrain, openProgramDay, todaysDay } from './Train';
import { colorFor, nameOf, useProfiles } from './train/ui';

function Bar({ value, min, max, label, unit, single }: { value: number; min: number; max: number; label: string; unit: string; single?: boolean }) {
  const frac = max > 0 ? Math.min(1, value / max) : 0;
  const inBand = value >= min && value <= max;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="annot">{label}</span>
        <span className="tnum text-[14px] font-semibold">
          {Math.round(value).toLocaleString()}
          <span className="caption">
            {' '}
            / {single || min === max ? max.toLocaleString() : `${min}–${max}`} {unit}
          </span>
        </span>
      </div>
      <div className="relative mt-1 h-3 bg-[var(--sunk)]">
        <div className="h-full" style={{ width: `${frac * 100}%`, background: inBand ? 'var(--success)' : 'var(--accent)' }} />
      </div>
    </div>
  );
}

export function TodayTab({
  today,
  profile,
  ramp,
  onRampReady,
}: {
  today: string;
  profile: Profile;
  ramp: RampConfig | null;
  onRampReady: (r: RampConfig) => void;
}) {
  const nav = useNav();
  const profiles = useProfiles();
  const flags = useLiveQuery(getModuleFlags, [], DEFAULT_MODULE_FLAGS);
  const [kg, setKg] = useState('');
  const owner = getOwner();
  const weekStart = weekStartFor(today);
  const person = profiles.find((p) => p.id === profile);

  const data = useLiveQuery(async () => {
    const [versions, sessions, food, deloadWeeks, weights] = await Promise.all([
      getProgramVersions(profile),
      db.duoSessions.where('profile').equals(profile).toArray(),
      foodLogsFor(today, profile, owner),
      getDeloadWeeks(),
      weightSeries(profile),
    ]);
    const bw = await bodyweightOn(profile, today);
    const targets = await getTargets(profile, owner, bw);
    return { versions, sessions, food, deloadWeeks, weights, targets, bw };
  }, [profile, today, owner]);

  if (!data) return null;
  const prog = versionAt(data.versions, weekStart);
  const mine = data.sessions.filter((s) => s.weekStart === weekStart);
  const up = prog ? todaysDay(prog, today, mine) : null;
  const upSession = up ? mine.find((s) => s.day === up.day.id) : undefined;
  const deload = data.deloadWeeks.includes(weekStart);
  const eaten = data.food.reduce(
    (a, r) => ({ kcal: a.kcal + r.kcal, protein: a.protein + r.protein, fat: a.fat + r.fat }),
    { kcal: 0, protein: 0, fat: 0 },
  );
  const loggedToday = data.weights.some((w) => w.date === today);
  const lastWeight = data.weights[data.weights.length - 1];

  async function goTrain() {
    if (!prog || !up) return nav.setTab('train');
    const s = upSession ?? (await openProgramDay(profile, prog, up.day.id, weekStart, today, deload));
    openInTrain(s.key, profile);
    nav.setTab('train');
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="hand text-[40px]">{formatWeekday(today)}</h1>
          <span className="tnum caption">{formatDayLabel(today)}</span>
        </div>
        <button
          onClick={() => nav.push({ name: 'settings' })}
          aria-label="Settings"
          className="flex h-12 w-12 items-center justify-center text-[var(--ink-muted)]"
        >
          <Icon name="settings" size={22} />
        </button>
      </header>

      {/* Training */}
      <SketchCard className="px-5 pt-4 pb-5">
        <span className="annot" style={{ color: colorFor(profiles, profile) }}>
          {nameOf(profiles, profile)} · {up?.scheduled ? "today's workout" : up ? 'up next' : 'training'}
        </span>
        {!prog ? (
          <>
            <p className="hand text-[30px] leading-tight">Pick a program</p>
            <p className="caption mt-1">Recommended packages, ready to start and easy to customise.</p>
            <Button className="mt-3 w-full" onClick={() => nav.setTab('train')}>
              Browse programs
            </Button>
          </>
        ) : up ? (
          <>
            <p className="hand text-[32px] leading-tight">{up.day.title}</p>
            <p className="tnum caption">
              {upSession
                ? `${sessionStats(upSession, deload).done}/${sessionStats(upSession, deload).planned} sets${upSession.status === 'complete' ? ' · done' : ' · in progress'}`
                : `${daySets(planForDay(prog, up.day.id, weekStart) ?? up.day)} sets · ${prog.name}`}
            </p>
            <Button className="mt-3 w-full" onClick={() => void goTrain()}>
              {upSession ? (upSession.status === 'complete' ? 'View' : 'Resume') : 'Start workout'}
            </Button>
          </>
        ) : (
          <p className="hand text-[28px] leading-tight">Every session done this week. Rest well.</p>
        )}

        {/* The week at a glance */}
        {prog && (
          <div className="mt-4 grid grid-cols-7 gap-1">
            {WEEKDAY_SHORT.map((w, i) => {
              const date = addDays(weekStart, i);
              const day = prog.days.find((d) => d.weekday === i);
              const s = day ? mine.find((x) => x.day === day.id) : mine.find((x) => x.date === date && x.day !== 'custom');
              const done = s?.status === 'complete';
              const isToday = weekdayOf(today) === i;
              return (
                <div key={w} className="flex flex-col items-center gap-1">
                  <span className={`annot ${isToday ? 'text-[var(--ink)]' : ''}`}>{w}</span>
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold"
                    style={{
                      background: done ? 'var(--success)' : day ? 'var(--sunk)' : 'transparent',
                      color: done ? 'var(--btn-text)' : 'var(--ink-muted)',
                      outline: isToday ? '2px solid var(--ink)' : 'none',
                    }}
                    aria-label={day ? `${w}: ${day.title}${done ? ', done' : ''}` : `${w}: rest`}
                  >
                    {done ? '✓' : day ? '•' : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </SketchCard>

      {/* Food */}
      <button onClick={() => nav.setTab('food')} className="text-left">
        <SketchCard className="px-5 pt-4 pb-4">
          <div className="flex items-baseline justify-between">
            <span className="hand text-[24px]">food today</span>
            <span className="caption">{data.food.length ? `${data.food.length} logged` : 'nothing yet'}</span>
          </div>
          <div className="mt-2 flex flex-col gap-2">
            <Bar label="calories" value={eaten.kcal} min={data.targets.kcal * 0.9} max={data.targets.kcal} unit="kcal" single />
            <Bar label="protein" value={eaten.protein} min={data.targets.protein.min} max={data.targets.protein.max} unit="g" />
          </div>
          <p className="hand mt-2 text-[18px] underline">log food →</p>
        </SketchCard>
      </button>

      {/* Bodyweight */}
      <SketchCard filter="rough2" className="px-5 pt-4 pb-4">
        <div className="flex items-baseline justify-between">
          <span className="hand text-[24px]">bodyweight</span>
          <span className="tnum text-[20px] font-semibold">
            {lastWeight ? `${lastWeight.kg} kg` : person?.bodyweight ? `${person.bodyweight} kg` : '—'}
          </span>
        </div>
        {lastWeight && <p className="caption">{loggedToday ? 'Logged today.' : `Last logged ${formatDayLabel(lastWeight.date)}.`}</p>}
        {!loggedToday && (
          <div className="mt-2 grid grid-cols-[1fr_auto] items-end gap-3">
            <NumberField label="log today" unit="kg" value={kg} onChange={setKg} />
            <Button
              disabled={!parseNum(kg)}
              onClick={() => {
                const v = parseNum(kg);
                if (v && v > 20 && v < 300) void logBodyweight(profile, today, v).then(() => setKg(''));
              }}
            >
              Log
            </Button>
          </div>
        )}
      </SketchCard>

      {/* Optional: the sleep ramp and the daily rings, for those who use them */}
      {flags.sleep &&
        (ramp ? (
          <DailyRings ramp={ramp} today={today} />
        ) : (
          <SketchCard className="px-5 pt-4 pb-5">
            <span className="hand text-[24px]">set up sleep</span>
            <p className="caption mt-1">The sleep module is on. Pick your wake-time ramp to start it.</p>
            <div className="mt-2">
              <Onboarding onReady={onRampReady} />
            </div>
          </SketchCard>
        ))}
    </div>
  );
}
