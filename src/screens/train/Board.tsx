import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '../../components/Button';
import { SketchCard } from '../../components/Sketch';
import { setSeasonStart } from '../../db/duo';
import { getProgramVersions, type ProfileDef } from '../../db/profiles';
import type { DuoSession } from '../../db/schema';
import { buildSeason, nextSeasonStart, type ScoredDay } from '../../domain/duo';
import { planForDay, versionAt, type ProgramVersion } from '../../domain/program';
import { formatDayLabel } from '../../domain/time';
import { colorFor, LineChart, nameOf } from './ui';

/** Everyone's program history, so each week is scored against what each person had planned that week. */
export function useAllPrograms(profiles: ProfileDef[]): Record<string, ProgramVersion[]> | undefined {
  const ids = profiles.map((p) => p.id).join(',');
  return useLiveQuery(async () => {
    const out: Record<string, ProgramVersion[]> = {};
    for (const p of profiles) out[p.id] = await getProgramVersions(p.id);
    return out;
  }, [ids]);
}

export function daysForWeek(versions: ProgramVersion[] | undefined, weekStart: string): ScoredDay[] | undefined {
  const prog = versions && versionAt(versions, weekStart);
  if (!prog) return undefined;
  return prog.days.map((d) => ({ id: d.id, slots: planForDay(prog, d.id, weekStart)?.slots ?? d.slots }));
}

export function Board({
  today,
  sessions,
  deloadWeeks,
  seasonStart,
  profiles,
}: {
  today: string;
  sessions: DuoSession[];
  deloadWeeks: string[];
  seasonStart: string;
  profiles: ProfileDef[];
}) {
  const programs = useAllPrograms(profiles);
  const ids = useMemo(() => profiles.map((p) => p.id), [profiles]);
  const season = useMemo(
    () =>
      buildSeason(sessions, seasonStart, today, deloadWeeks, ids, (p, w) => daysForWeek(programs?.[p], w) ?? []),
    [sessions, seasonStart, today, deloadWeeks, ids, programs],
  );
  const [confirmNew, setConfirmNew] = useState(false);
  if (!programs) return null;

  if (profiles.length < 2) {
    return (
      <SketchCard className="px-5 py-5">
        <span className="hand text-[28px]">the board</span>
        <p className="caption mt-1">
          A weekly challenge needs at least two people. Add someone in Settings (people), or link a friend's phone with
          the same household code, and you'll race each other here.
        </p>
      </SketchCard>
    );
  }

  const cur = season.weeks[season.weeks.length - 1];
  const weekLabels = season.weeks.map((w) => formatDayLabel(w.weekStart));
  const ranked = [...ids].sort(
    (a, b) => (season.wins[b] ?? 0) - (season.wins[a] ?? 0) || (season.points[b] ?? 0) - (season.points[a] ?? 0),
  );

  if (!season.started) {
    return (
      <SketchCard className="px-5 py-5">
        <span className="hand text-[28px]">the season starts {formatDayLabel(season.startsOn)}</span>
        <p className="caption mt-1">Anything logged before then counts as practice. Nothing is scored yet.</p>
      </SketchCard>
    );
  }

  const Legend = () => (
    <div className="mt-2 flex flex-wrap gap-4">
      {ids.map((p) => (
        <span key={p} className="caption flex items-center gap-1.5">
          <span className="block h-2.5 w-2.5 rounded-full" style={{ background: colorFor(profiles, p) }} />
          {nameOf(profiles, p)}
        </span>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <SketchCard className="px-5 pt-4 pb-5">
        <span className="annot">season since {formatDayLabel(season.startsOn)} · weeks won</span>
        <div className="mt-2 flex flex-col gap-2">
          {ranked.map((p, i) => (
            <div key={p} className="flex items-baseline justify-between gap-3">
              <span className="hand text-[26px] leading-none" style={{ color: colorFor(profiles, p) }}>
                {season.leader === p ? '👑 ' : `${i + 1}. `}
                {nameOf(profiles, p)}
              </span>
              <span className="tnum text-[15px] font-semibold">
                {season.wins[p] ?? 0} won · {cur?.scores[p]?.points ?? 0} pts this week
              </span>
            </div>
          ))}
        </div>
        <p className="tnum caption mt-3">
          Perfect-week streaks:{' '}
          {ids.map((p) => `${nameOf(profiles, p)} ${season.streak[p]?.current ?? 0} (best ${season.streak[p]?.best ?? 0})`).join(' · ')}
        </p>
        <p className="caption mt-2">
          1 point a set, +10 a finished session, +20 for a perfect week. Programs differ in size, so completion below is
          the like-for-like view.
        </p>
      </SketchCard>

      <SketchCard className="px-4 pt-4 pb-3">
        <span className="hand text-[24px]">the race</span>
        <p className="caption">Cumulative season points.</p>
        <div className="mt-2">
          <LineChart
            labels={weekLabels}
            series={ids.map((p) => ({ color: colorFor(profiles, p), pts: season.cumulative[p] ?? [] }))}
          />
        </div>
        <Legend />
      </SketchCard>

      <SketchCard className="px-4 pt-4 pb-3">
        <span className="hand text-[24px]">weekly completion</span>
        <p className="caption">Sets done ÷ planned.</p>
        <div className="mt-2 flex flex-col gap-2">
          {season.weeks.slice(-6).map((w) => (
            <div key={w.weekStart}>
              <span className="annot">{formatDayLabel(w.weekStart)}</span>
              {ids.map((p) => (
                <div key={p} className="mt-1 flex items-center gap-2">
                  <div className="relative h-3.5 flex-1 bg-[var(--sunk)]">
                    <div
                      className="h-full"
                      style={{ width: `${Math.min(100, w.scores[p]?.completionPct ?? 0)}%`, background: colorFor(profiles, p) }}
                    />
                  </div>
                  <span className="tnum w-10 text-right text-[13px] font-semibold">{w.scores[p]?.completionPct ?? 0}%</span>
                </div>
              ))}
            </div>
          ))}
        </div>
        <Legend />
      </SketchCard>

      <SketchCard className="px-4 pt-4 pb-3">
        <span className="hand text-[24px]">relative volume</span>
        <p className="caption">Weekly volume ÷ bodyweight.</p>
        <div className="mt-2">
          <LineChart
            labels={weekLabels}
            series={ids.map((p) => ({ color: colorFor(profiles, p), pts: season.weeks.map((w) => w.scores[p]?.relVolume ?? 0) }))}
          />
        </div>
        <Legend />
      </SketchCard>

      <div>
        {!confirmNew ? (
          <button onClick={() => setConfirmNew(true)} className="hand text-[17px] text-[var(--ink-muted)] underline">
            new season
          </button>
        ) : (
          <SketchCard filter="rough2" className="px-4 py-3">
            <p className="text-[14px] leading-snug">
              Reset the scoreboard from {formatDayLabel(nextSeasonStart(today))}. Every session and log is kept.
            </p>
            <div className="mt-2 flex gap-2">
              <Button variant="secondary" className="flex-1 text-[14px]" onClick={() => setConfirmNew(false)}>
                Cancel
              </Button>
              <Button
                className="flex-1 text-[14px]"
                onClick={() => {
                  void setSeasonStart(nextSeasonStart(today));
                  setConfirmNew(false);
                }}
              >
                Start new season
              </Button>
            </div>
          </SketchCard>
        )}
      </div>
    </div>
  );
}
