import { useEffect, useState, type CSSProperties } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '../components/Button';
import { DashedRule, SketchBorder, SketchCard } from '../components/Sketch';
import {
  deleteTemplate,
  getDeloadWeeks,
  getOwner,
  getPrefs,
  getSeasonStart,
  getTemplates,
  startCustomSession,
  startDuoSession,
  toggleDeload,
  type WorkoutTemplate,
} from '../db/duo';
import { getProgramVersions, type ProfileDef } from '../db/profiles';
import { db, type DuoCustomSlot, type DuoSession } from '../db/schema';
import { EMPTY_PREFS, planOf, sessionStats, weekScore, weekStartFor, type Profile } from '../domain/duo';
import {
  dayOn,
  daySets,
  planForDay,
  ruleFor,
  versionAt,
  WEEKDAY_SHORT,
  weekdayOf,
  type Program,
} from '../domain/program';
import { formatDayLabel } from '../domain/time';
import { CustomBuilder } from './DuoCustom';
import { RestBar, useRestTimer } from './TrainingShared';
import { daysForWeek, Board } from './train/Board';
import { blankProgram, PackageBrowser, PackageDetail, ProgramEditor, ProgramView } from './train/Program';
import { SessionView } from './train/Session';
import { Chip, colorFor, nameOf, useProfiles, WhoPicker } from './train/ui';

type View = 'week' | 'program' | 'board';

/** A session another screen (Today) asked Train to open on arrival. */
let pendingOpen: { key: string; profile: Profile } | null = null;
export function openInTrain(key: string, profile: Profile): void {
  pendingOpen = { key, profile };
}
type ProgramMode = { kind: 'view' } | { kind: 'browse' } | { kind: 'package'; id: string } | { kind: 'edit'; program: Program };

/** The session to open for a program day this week, starting it (with a snapshot of the plan) if needed. */
export async function openProgramDay(
  profile: Profile,
  program: Program,
  dayId: string,
  weekStart: string,
  today: string,
  deload: boolean,
): Promise<DuoSession> {
  const plan = planForDay(program, dayId, weekStart);
  return startDuoSession(profile, weekStart, dayId, today, deload, plan);
}

/** The day that's "today" for a program: scheduled today, else the first one not done yet this week. */
export function todaysDay(program: Program, today: string, mine: DuoSession[]) {
  const scheduled = dayOn(program, today);
  if (scheduled) return { day: scheduled, scheduled: true };
  const next = program.days.find((d) => !mine.some((s) => s.day === d.id && s.status === 'complete'));
  return next ? { day: next, scheduled: false } : null;
}

function WeekView({
  person,
  today,
  sessions,
  deloadWeeks,
  onOpen,
  onBuild,
  onProgram,
}: {
  person: ProfileDef;
  today: string;
  sessions: DuoSession[];
  deloadWeeks: string[];
  onOpen: (key: string) => void;
  onBuild: (t?: WorkoutTemplate) => void;
  onProgram: () => void;
}) {
  const profile = person.id;
  const templates = useLiveQuery(() => getTemplates(profile), [profile], [] as WorkoutTemplate[]);
  const versions = useLiveQuery(() => getProgramVersions(profile), [profile]);
  const weekStart = weekStartFor(today);
  const deload = deloadWeeks.includes(weekStart);
  const mine = sessions.filter((s) => s.profile === profile && s.weekStart === weekStart);
  const customs = mine.filter((s) => s.day === 'custom');
  if (!versions) return null;
  const prog = versionAt(versions, weekStart);
  const wk = weekScore(mine, deload, daysForWeek(versions, weekStart) ?? []);
  const rule = prog && ruleFor(prog, weekStart);
  const up = prog ? todaysDay(prog, today, mine) : null;
  const find = (id: string) => mine.find((s) => s.day === id);
  // Sessions this week from days no longer in the program (it changed mid-week): still shown, still theirs.
  const orphans = prog ? mine.filter((s) => s.day !== 'custom' && !prog.days.some((d) => d.id === s.day)) : [];

  async function start(dayId: string) {
    if (!prog) return;
    const s = await openProgramDay(profile, prog, dayId, weekStart, today, deload);
    onOpen(s.key);
  }

  return (
    <div className="flex flex-col gap-4">
      {!prog ? (
        <SketchCard className="px-5 pt-4 pb-5">
          <span className="hand text-[28px] leading-tight">no program yet</span>
          <p className="caption mt-1">
            Choose a recommended package (or build your own week) and it shows up here, day by day.
          </p>
          <Button className="mt-3 w-full" onClick={onProgram}>
            Choose a program
          </Button>
        </SketchCard>
      ) : (
        <SketchCard className="px-5 pt-4 pb-5">
          <span className="annot">{up ? (up.scheduled ? 'today' : 'up next') : 'this week'}</span>
          {up ? (
            <>
              <p className="hand text-[32px] leading-tight">{up.day.title}</p>
              <p className="tnum caption">
                {daySets(planForDay(prog, up.day.id, weekStart) ?? up.day)} sets · {prog.name}
              </p>
              <Button className="mt-3 w-full" onClick={() => (find(up.day.id) ? onOpen(find(up.day.id)!.key) : void start(up.day.id))}>
                {find(up.day.id) ? (find(up.day.id)!.status === 'complete' ? 'View' : 'Resume') : 'Start'}
              </Button>
            </>
          ) : (
            <p className="hand text-[30px] leading-tight">Every day done. Rest up.</p>
          )}
          {rule && <p className="caption mt-2 text-[var(--accent)]">{rule.note}</p>}
        </SketchCard>
      )}

      {prog && (
        <SketchCard className="px-5 pt-4 pb-3">
          <div className="flex items-baseline justify-between">
            <span className="hand text-[24px]">this week</span>
            <span className="tnum caption font-semibold">
              {wk.sets}/{wk.planned} sets · {wk.points} pts
            </span>
          </div>
          <DashedRule className="mt-2" />
          {prog.days.map((d) => {
            const s = find(d.id);
            const st = s ? sessionStats(s, deload) : null;
            const planned = daySets(planForDay(prog, d.id, weekStart) ?? d);
            const isToday = d.weekday === weekdayOf(today);
            return (
              <div key={d.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <span className="hand block text-[22px] leading-none">
                    {d.weekday === null ? '' : `${WEEKDAY_SHORT[d.weekday]}: `}
                    {d.title}
                  </span>
                  <p className="tnum caption">
                    {st ? `${st.done}/${st.planned} sets${st.complete ? ' · complete' : ''}` : `${deload ? Math.ceil(planned / 2) : planned} sets`}
                    {s && d.weekday !== null && weekdayOf(s.date) !== d.weekday ? ` · done ${formatDayLabel(s.date)}` : ''}
                  </p>
                </div>
                <Button
                  variant={isToday && !s ? 'primary' : 'secondary'}
                  className="shrink-0 px-4 text-[14px]"
                  onClick={() => (s ? onOpen(s.key) : void start(d.id))}
                >
                  {!s ? 'Start' : s.status === 'in_progress' ? 'Resume' : 'View'}
                </Button>
              </div>
            );
          })}
          {orphans.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <span className="hand block text-[22px] leading-none">{planOf(s).title}</span>
                <p className="caption">from the earlier program · {s.status === 'complete' ? 'done' : 'in progress'}</p>
              </div>
              <Button variant="secondary" className="shrink-0 px-4 text-[14px]" onClick={() => onOpen(s.key)}>
                {s.status === 'complete' ? 'View' : 'Resume'}
              </Button>
            </div>
          ))}
          <DashedRule className="mt-1 pt-2" />
          <div className="flex items-center justify-between py-1">
            <span className="text-[15px] font-medium">Deload this week</span>
            <button
              role="switch"
              aria-checked={deload}
              onClick={() => void toggleDeload(weekStart)}
              className="relative px-4 py-2 text-[14px] font-semibold"
              style={deload ? { background: 'var(--btn-fill)', color: 'var(--btn-text)', borderRadius: 999 } : { color: 'var(--ink)' }}
            >
              {!deload && <SketchBorder radius={999} strokeWidth={1.8} stroke="var(--rule)" />}
              <span className="relative">{deload ? 'on' : 'off'}</span>
            </button>
          </div>
          <p className="caption">Half the sets, rounded up, for everyone. Scoring uses the reduced plan.</p>
        </SketchCard>
      )}

      <SketchCard filter="rough2" className="px-5 pt-4 pb-4">
        <span className="hand text-[24px]">one-off workout</span>
        <p className="caption mt-0.5">
          Pick body parts, choose from every exercise for them, and see which muscles and angles you'll hit. Extra work,
          not scored.
        </p>
        <Button variant="secondary" className="mt-3 w-full" onClick={() => onBuild()}>
          Build a workout
        </Button>
        {templates.map((t) => (
          <div key={t.id} className="mt-3 flex items-center justify-between gap-3 border-t-[1.5px] border-dashed border-[var(--rule)] pt-3">
            <div className="min-w-0">
              <span className="hand block truncate text-[20px]">{t.name}</span>
              <span className="caption">{t.plan.length} exercises</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button aria-label={`delete ${t.name}`} onClick={() => void deleteTemplate(profile, t.id)} className="hand px-1 text-[20px] text-[var(--ink-muted)]">
                ×
              </button>
              <Button
                variant="secondary"
                className="px-3 text-[14px]"
                onClick={async () => {
                  const s = await startCustomSession(profile, weekStart, today, t.name, t.plan);
                  onOpen(s.key);
                }}
              >
                Start
              </Button>
              <Button variant="secondary" className="px-3 text-[14px]" onClick={() => onBuild(t)}>
                Edit
              </Button>
            </div>
          </div>
        ))}
        {customs.length > 0 && (
          <div className="mt-3 border-t-[1.5px] border-dashed border-[var(--rule)] pt-2">
            <span className="annot">this week</span>
            {customs.map((c) => {
              const st = sessionStats(c, false);
              return (
                <div key={c.key} className="flex items-center justify-between gap-3 py-1.5">
                  <div className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{c.customName || 'Custom workout'}</span>
                    <span className="tnum caption">
                      {st.done}/{st.planned} sets · {c.status === 'complete' ? 'done' : 'in progress'}
                    </span>
                  </div>
                  <Button variant="secondary" className="shrink-0 px-3 text-[14px]" onClick={() => onOpen(c.key)}>
                    {c.status === 'complete' ? 'View' : 'Resume'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </SketchCard>
    </div>
  );
}

export function TrainScreen({ today, profile: phoneProfile }: { today: string; profile: Profile }) {
  // Who is training right now. Starts as the profile picked in the header;
  // the in-session switch moves it so several people can log on one phone.
  const [arrival] = useState(() => {
    const p = pendingOpen;
    pendingOpen = null;
    return p;
  });
  const [who, setWho] = useState<Profile>(arrival?.profile ?? phoneProfile);
  useEffect(() => {
    if (!arrival) setWho(phoneProfile);
  }, [phoneProfile, arrival]);
  const [view, setView] = useState<View>('week');
  const [mode, setMode] = useState<ProgramMode>({ kind: 'view' });
  const [openKey, setOpenKey] = useState<string | null>(arrival?.key ?? null);
  const [building, setBuilding] = useState<{ name: string; plan: DuoCustomSlot[] } | null>(null);
  const restTimer = useRestTimer();

  const profiles = useProfiles();
  // The screen takes the colour of whoever is training.
  const accent = { '--accent': colorFor(profiles, who) } as CSSProperties;
  const sessions = useLiveQuery(() => db.duoSessions.toArray(), [], [] as DuoSession[]);
  const legacy = useLiveQuery(() => db.workouts.toArray(), [], []);
  const prefs = useLiveQuery(() => getPrefs(who), [who], EMPTY_PREFS);
  const deloadWeeks = useLiveQuery(getDeloadWeeks, [], [] as string[]);
  const seasonStart = useLiveQuery(getSeasonStart, [], '2026-10-19');
  const versions = useLiveQuery(() => getProgramVersions(who), [who]);

  const person = profiles.find((p) => p.id === who) ?? profiles[0];
  const open = openKey ? sessions.find((s) => s.key === openKey) : undefined;
  const weekStart = weekStartFor(today);
  const underway = sessions.some((s) => s.profile === who && s.weekStart === weekStart && s.day !== 'custom');

  // Scroll to the top whenever the screen changes underneath.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [openKey, view, mode.kind, building]);

  if (!person) return null;

  /** Open the same workout for someone else: same custom workout, same day id, or their own today. */
  async function switchTo(p: Profile) {
    if (!open) return;
    if (open.day === 'custom') {
      const s = await startCustomSession(p, open.weekStart, today, open.customName ?? '', open.customPlan ?? [], open.key.split(':')[3]);
      setWho(p);
      setOpenKey(s.key);
      return;
    }
    const theirs = versionAt(await getProgramVersions(p), open.weekStart);
    const mine = sessions.filter((s) => s.profile === p && s.weekStart === open.weekStart);
    const deload = deloadWeeks.includes(open.weekStart);
    const day = theirs?.days.find((d) => d.id === open.day) ?? (theirs ? todaysDay(theirs, today, mine)?.day : undefined);
    setWho(p);
    if (!theirs || !day) {
      setOpenKey(null);
      return;
    }
    const s = await openProgramDay(p, theirs, day.id, open.weekStart, today, deload);
    setOpenKey(s.key);
  }

  const prog = versions ? versionAt(versions, weekStart) : undefined;
  const ruleNote = open && prog && open.weekStart === weekStart ? ruleFor(prog, weekStart)?.note : undefined;

  return (
    <div style={accent} className={`flex flex-col gap-5 ${restTimer.timer ? 'pb-28' : 'pb-4'}`}>
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="hand text-[40px]" style={{ color: colorFor(profiles, who) }}>
          {nameOf(profiles, who)}
        </h1>
        <span className="annot shrink-0">train · week of {formatDayLabel(weekStart)}</span>
      </header>

      {!open && !building && mode.kind === 'view' && (
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            {(['week', 'program', 'board'] as View[]).map((v) => (
              <Chip key={v} on={view === v} onClick={() => setView(v)}>
                {v}
              </Chip>
            ))}
          </div>
          {view !== 'board' && <WhoPicker profiles={profiles} active={who} onPick={setWho} label="for" />}
        </div>
      )}

      {building ? (
        <CustomBuilder
          profile={who}
          today={today}
          initial={building.plan.length ? building : undefined}
          onClose={() => setBuilding(null)}
          onStart={(key) => {
            setBuilding(null);
            setOpenKey(key);
          }}
        />
      ) : open ? (
        <SessionView
          session={open}
          profile={who}
          profiles={profiles}
          sessions={sessions}
          legacy={legacy}
          legacyOwner={getOwner()}
          prefs={prefs}
          deloadWeeks={deloadWeeks}
          ruleNote={ruleNote}
          onBack={() => setOpenKey(null)}
          onLogged={(n, rest) => {
            // The first half of a superset goes straight into the second: no timer.
            if (rest > 0) restTimer.start(n, rest);
          }}
          onSwitch={(p) => void switchTo(p)}
        />
      ) : view === 'program' || mode.kind !== 'view' ? (
        mode.kind === 'browse' ? (
          <PackageBrowser
            person={person}
            onBack={() => setMode({ kind: 'view' })}
            onOpen={(id) => setMode({ kind: 'package', id })}
            onBlank={() => setMode({ kind: 'edit', program: blankProgram(today) })}
          />
        ) : mode.kind === 'package' ? (
          <PackageDetail
            id={mode.id}
            person={person}
            today={today}
            underway={underway}
            onBack={() => setMode({ kind: 'browse' })}
            onStarted={() => {
              setMode({ kind: 'view' });
              setView('program');
            }}
          />
        ) : mode.kind === 'edit' ? (
          <ProgramEditor
            person={person}
            initial={mode.program}
            today={today}
            underway={underway}
            onClose={() => setMode({ kind: 'view' })}
          />
        ) : (
          <ProgramView
            person={person}
            today={today}
            onBrowse={() => setMode({ kind: 'browse' })}
            onEdit={(p) => setMode({ kind: 'edit', program: p })}
          />
        )
      ) : view === 'week' ? (
        <WeekView
          person={person}
          today={today}
          sessions={sessions}
          deloadWeeks={deloadWeeks}
          onOpen={setOpenKey}
          onBuild={(t) => setBuilding({ name: t?.name ?? '', plan: t?.plan ?? [] })}
          onProgram={() => {
            setView('program');
            setMode({ kind: 'browse' });
          }}
        />
      ) : (
        <Board today={today} sessions={sessions} deloadWeeks={deloadWeeks} seasonStart={seasonStart} profiles={profiles} />
      )}

      <RestBar restTimer={restTimer} />
    </div>
  );
}
