import { useEffect, useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { parseNum } from '../../components/Chrome';
import { DashedRule, SketchBorder, SketchCard } from '../../components/Sketch';
import {
  addExtra,
  confirmDuoSet,
  finishDuoSession,
  removeExtra,
  removeSlot,
  reopenDuoSession,
  restoreSlot,
  setDuoNote,
  setExtraSets,
  updatePrefs,
} from '../../db/duo';
import type { ProfileDef } from '../../db/profiles';
import type { DuoSession, DuoSet, Workout } from '../../db/schema';
import {
  buildHistory,
  isPr,
  lastForSlot,
  lastTime,
  planOf,
  resolveSlot,
  SESSION_TARGET_MIN,
  SESSION_WARN_MIN,
  sessionPrCount,
  sessionStats,
  targetFor,
  toSlot,
  weekScore,
  type DuoPrefs,
  type HistEntry,
  type Profile,
  type ResolvedSlot,
} from '../../domain/duo';
import { LIB_BY_ID, type RepUnit } from '../../domain/exerciseLibrary';
import { unitLabel } from '../../domain/program';
import { formatDayLabel } from '../../domain/time';
import { ExerciseBrowser, HitChart } from '../DuoCustom';
import { Chip, fmt, Stat, TextInput, WhoPicker } from './ui';

const UNIT_SHORT: Record<RepUnit, string> = { reps: 'reps', sec: 'sec', m: 'm', min: 'min' };

// ── Set row ───────────────────────────────────────────────────────────────

function SetRow({
  index,
  set,
  prefill,
  placeholderReps,
  bodyweightMove,
  unit,
  pr,
  onConfirm,
}: {
  index: number;
  set: DuoSet | null;
  prefill: string;
  placeholderReps: number;
  bodyweightMove: boolean;
  unit: RepUnit;
  pr: boolean;
  onConfirm: (weight: number, reps: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [w, setW] = useState(prefill);
  const [r, setR] = useState('');
  // Until the user has typed, keep following the suggested weight.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched && !set) setW(prefill);
  }, [prefill, touched, set]);

  const timed = unit !== 'reps';
  if (set && !editing) {
    return (
      <button
        onClick={() => {
          setW(set.weight ? String(set.weight) : '');
          setR(String(set.reps));
          setTouched(true);
          setEditing(true);
        }}
        className="relative flex h-[52px] items-center justify-between px-4"
        style={{ background: 'var(--sunk)' }}
        aria-label={`set ${index + 1} locked, tap to edit`}
      >
        <SketchBorder filter="rough2" radius={5} strokeWidth={2.6} stroke="var(--success)" />
        <span className="annot relative">set {index + 1}</span>
        <span className="tnum relative flex items-center gap-2 text-[19px] font-semibold">
          {pr && (
            <span className="annot" style={{ color: 'var(--accent)' }}>
              PR
            </span>
          )}
          {set.weight !== 0 || !(timed || bodyweightMove)
            ? `${bodyweightMove && set.weight > 0 ? '+' : ''}${set.weight} kg × `
            : ''}
          {set.reps}
          {timed ? ` ${UNIT_SHORT[unit]}` : ''}
        </span>
      </button>
    );
  }

  // Bodyweight and timed work can be done with no added weight.
  const weightOptional = timed || bodyweightMove;
  const weight = w.trim() === '' && weightOptional ? 0 : parseNum(w);
  const reps = parseNum(r);
  const ok = weight !== null && reps !== null && reps > 0;
  return (
    <div className="flex items-center gap-2">
      <span className="annot w-9 shrink-0">set {index + 1}</span>
      <div className="relative flex h-[52px] min-w-0 flex-1 items-center gap-1 bg-[var(--paper)] px-2 [--field-stroke:var(--ink)] focus-within:[--field-stroke:var(--accent)]">
        <SketchBorder filter="rough2" radius={4} strokeWidth={2} stroke="var(--field-stroke)" />
        {bodyweightMove && (
          <button
            onClick={() => {
              setTouched(true);
              setW((v) => (v.startsWith('-') ? v.slice(1) : `-${v || '0'}`));
            }}
            className="hand relative px-1 text-[18px] text-[var(--ink-muted)]"
            aria-label="toggle assist"
          >
            ±
          </button>
        )}
        <input
          aria-label="weight"
          inputMode="decimal"
          value={w}
          placeholder={weightOptional ? '+kg' : 'kg'}
          onChange={(e) => {
            setTouched(true);
            setW(e.target.value.replace(',', '.'));
          }}
          className="tnum relative w-full bg-transparent text-[20px] font-semibold outline-none placeholder:text-[var(--ink-faint)]"
        />
      </div>
      <div className="relative flex h-[52px] w-[78px] shrink-0 items-center bg-[var(--paper)] px-2 [--field-stroke:var(--ink)] focus-within:[--field-stroke:var(--accent)]">
        <SketchBorder filter="rough2" radius={4} strokeWidth={2} stroke="var(--field-stroke)" />
        <input
          aria-label={UNIT_SHORT[unit]}
          inputMode="numeric"
          value={r}
          placeholder={String(placeholderReps)}
          onChange={(e) => setR(e.target.value.replace(/\D/g, ''))}
          className="tnum relative w-full bg-transparent text-[20px] font-semibold outline-none placeholder:text-[var(--ink-faint)]"
        />
        {timed && <span className="caption relative shrink-0">{UNIT_SHORT[unit]}</span>}
      </div>
      <Button
        className="shrink-0 px-3 text-[15px]"
        disabled={!ok}
        onClick={() => {
          if (!ok) return;
          onConfirm(weight, Math.round(reps));
          setEditing(false);
        }}
      >
        {set ? 'Save' : 'Confirm'}
      </Button>
    </div>
  );
}

// ── One exercise ──────────────────────────────────────────────────────────

function ExerciseBlock({
  profile,
  session,
  r,
  deload,
  hist,
  onLogged,
  tag,
  extra,
  onRemove,
}: {
  profile: Profile;
  session: DuoSession;
  r: ResolvedSlot;
  deload: boolean;
  hist: HistEntry[];
  onLogged: (name: string, rest: number) => void;
  /** Superset position, "A1". */
  tag?: string;
  /** Added for today only: its set count is editable. */
  extra?: boolean;
  onRemove?: () => void;
}) {
  const [opts, setOpts] = useState(false);
  const ex = session.exercises.find((e) => e.slotId === r.slotId);
  const sets = ex?.sets ?? [];
  const planned = deload ? Math.ceil(r.sets / 2) : r.sets;
  const exact = lastTime(hist, r.name);
  // Same slot, different exercise: show it, but don't project from it.
  const viaSlot = exact ? undefined : lastForSlot(hist, r.slotId);
  const last = exact ?? viaSlot;
  const target = viaSlot
    ? { weight: null, label: `new variation. Last time was ${viaSlot.name}` }
    : targetFor(exact, r);
  const anyDone = sets.some(Boolean);
  const lastLoaded = [...sets].reverse().find(Boolean);
  const weightOptional = r.unit !== 'reps' || r.bodyweight;
  const prefill = lastLoaded
    ? lastLoaded.weight === 0 && weightOptional
      ? ''
      : String(lastLoaded.weight)
    : target.weight !== null
      ? String(target.weight)
      : '';
  const unit = r.unit === 'reps' ? '' : ` ${unitLabel(r.unit)}`;
  const range = `${r.repLow === r.repHigh ? r.repLow : `${r.repLow}–${r.repHigh}`}${unit}${r.perLeg ? ' per side' : ''}`;
  const show = (s: { weight: number; reps: number }) =>
    `${s.weight ? `${s.weight}×` : ''}${s.reps}${r.unit === 'reps' ? '' : unitLabel(r.unit)}`;

  return (
    <SketchCard className="px-4 pt-4 pb-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="hand block text-[26px] leading-tight">
            {tag && (
              <span className="tnum mr-1.5 align-middle text-[14px] font-semibold text-[var(--accent)]">{tag}</span>
            )}
            {r.name}
          </span>
          <p className="caption">
            {planned} × {range} · {r.rest ? `rest ${r.rest}s` : 'no rest, straight on'}
            {extra ? ' · added today' : ''}
          </p>
        </div>
        <button onClick={() => setOpts((v) => !v)} className="hand shrink-0 px-1 py-1 text-[16px] text-[var(--ink-muted)]">
          {opts ? 'done' : 'edit'}
        </button>
      </div>
      {r.note && <p className="caption mt-1">{r.note}</p>}
      {r.cue && <p className="caption mt-1 text-[var(--accent)]">{r.cue}</p>}

      {opts && (
        <div className="mt-3 flex flex-col gap-3 bg-[var(--sunk)] px-3 py-3">
          {r.alts.length > 0 && (
            <div>
              <span className="annot">swap</span>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {[r.baseName, ...r.alts.map((a) => a.name)].map((n) => (
                  <Chip
                    key={n}
                    on={n === r.name}
                    onClick={() => {
                      if (anyDone) return;
                      void updatePrefs(profile, (p) => {
                        const swaps = { ...p.swaps };
                        if (n === r.baseName) delete swaps[r.slotId];
                        else swaps[r.slotId] = n;
                        return { ...p, swaps };
                      });
                    }}
                  >
                    {n}
                  </Chip>
                ))}
              </div>
              {anyDone && <p className="caption mt-1">Swap before the first set; this one is already underway.</p>}
            </div>
          )}
          {extra && (
            <div className="flex items-center justify-between">
              <span className="annot">sets</span>
              <div className="flex items-center gap-3">
                <button className="hand px-2 text-[22px]" onClick={() => void setExtraSets(session.key, r.slotId, r.sets - 1)}>−</button>
                <span className="tnum text-[17px] font-semibold">{r.sets}</span>
                <button className="hand px-2 text-[22px]" onClick={() => void setExtraSets(session.key, r.slotId, r.sets + 1)}>+</button>
              </div>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span className="annot">rest</span>
            <div className="flex items-center gap-3">
              <button className="hand px-2 text-[22px]" onClick={() => void updatePrefs(profile, (p) => ({ ...p, rests: { ...p.rests, [r.slotId]: Math.max(0, r.rest - 15) } }))}>−</button>
              <span className="tnum text-[17px] font-semibold">{r.rest}s</span>
              <button className="hand px-2 text-[22px]" onClick={() => void updatePrefs(profile, (p) => ({ ...p, rests: { ...p.rests, [r.slotId]: r.rest + 15 } }))}>+</button>
            </div>
          </div>
          {r.unit === 'reps' && (
            <div className="flex items-center justify-between">
              <span className="annot">progression step</span>
              <div className="flex items-center gap-3">
                <button className="hand px-2 text-[22px]" onClick={() => void updatePrefs(profile, (p) => ({ ...p, steps: { ...p.steps, [r.slotId]: Math.max(0.5, r.step - 0.5) } }))}>−</button>
                <span className="tnum text-[17px] font-semibold">+{r.step} kg</span>
                <button className="hand px-2 text-[22px]" onClick={() => void updatePrefs(profile, (p) => ({ ...p, steps: { ...p.steps, [r.slotId]: r.step + 0.5 } }))}>+</button>
              </div>
            </div>
          )}
          {onRemove &&
            (anyDone ? (
              <p className="caption">Can't remove an exercise with logged sets.</p>
            ) : (
              <button onClick={onRemove} className="hand self-start text-[18px] text-[var(--accent)] underline">
                {extra ? 'remove this exercise' : 'skip this exercise today'}
              </button>
            ))}
        </div>
      )}

      <div className="mt-2 bg-[var(--sunk)] px-3 py-2">
        <span className="annot">last time</span>
        <p className="tnum mt-0.5 text-[16px] font-semibold leading-snug">
          {last ? last.sets.map(show).join('  ·  ') : 'first time'}
          {viaSlot && <span className="caption block font-medium">{viaSlot.name}</span>}
        </p>
        <span className="annot mt-1 block">today's target</span>
        <p className="tnum text-[16px] font-semibold">{target.label}</p>
      </div>

      <div className="mt-3 flex flex-col gap-2">
        {Array.from({ length: planned }, (_, i) => (
          <SetRow
            key={`${r.name}-${i}`}
            index={i}
            set={sets[i] ?? null}
            prefill={prefill}
            placeholderReps={last?.sets[i]?.reps ?? last?.sets[last.sets.length - 1]?.reps ?? r.repHigh}
            bodyweightMove={r.bodyweight}
            unit={r.unit}
            pr={r.unit === 'reps' && isPr(hist, r.name, sets, i, r.bodyweight, session.bodyweight)}
            onConfirm={(weight, reps) => {
              void confirmDuoSet(session.key, r.slotId, r.name, i, { weight, reps });
              onLogged(r.name, r.rest);
            }}
          />
        ))}
      </div>
    </SketchCard>
  );
}

// ── Session ───────────────────────────────────────────────────────────────

function Clock({ startedAt }: { startedAt: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  const secs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const m = Math.floor(secs / 60);
  const warn = m >= SESSION_WARN_MIN;
  return (
    <span className="tnum text-[15px] font-semibold" style={{ color: warn ? 'var(--accent)' : 'var(--ink-muted)' }}>
      {String(m).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')} / {SESSION_TARGET_MIN}:00
    </span>
  );
}

/** Superset tags (A1, A2…) for the slots that share a group letter. */
function supersetTags(slots: { id: string; group?: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  const count = new Map<string, number>();
  for (const s of slots) {
    if (!s.group) continue;
    const n = (count.get(s.group) ?? 0) + 1;
    count.set(s.group, n);
    out.set(s.id, `${s.group}${n}`);
  }
  // A lone letter isn't a superset.
  for (const [id, tag] of out) if ((count.get(tag.replace(/\d+$/, '')) ?? 0) < 2) out.delete(id);
  return out;
}

export function SessionView({
  session,
  profile,
  profiles,
  sessions,
  legacy,
  legacyOwner,
  prefs,
  deloadWeeks,
  ruleNote,
  onBack,
  onLogged,
  onSwitch,
}: {
  session: DuoSession;
  profile: Profile;
  profiles: ProfileDef[];
  sessions: DuoSession[];
  legacy: Workout[];
  legacyOwner: Profile;
  prefs: DuoPrefs;
  deloadWeeks: string[];
  ruleNote?: string;
  onBack: () => void;
  onLogged: (name: string, rest: number) => void;
  onSwitch: (p: Profile) => void;
}) {
  const isCustom = session.day === 'custom';
  // A custom workout is exactly the sets chosen, whatever the week.
  const deload = !isCustom && deloadWeeks.includes(session.weekStart);
  const [showChart, setShowChart] = useState(false);
  const hist = useMemo(
    () => buildHistory(profile, sessions, legacy, session.key, session.bodyweight, legacyOwner),
    [profile, sessions, legacy, session.key, session.bodyweight, legacyOwner],
  );
  const [note, setNote] = useState(session.note ?? '');
  const day = planOf(session);
  const stats = sessionStats(session, deload);
  const finished = session.status === 'complete';
  const tags = supersetTags(day.slots);
  const chartPlan = [...day.slots, ...(session.extras ?? []).map(toSlot)];

  if (finished) {
    const mine = sessions.filter((s) => s.profile === profile && s.weekStart === session.weekStart);
    const without = mine.filter((s) => s.key !== session.key);
    const pts = weekScore(mine, deload, []).points - weekScore(without, deload, []).points;
    const prs = sessionPrCount(session, hist);
    return (
      <div className="flex flex-col gap-4">
        <WhoPicker profiles={profiles} active={profile} onPick={onSwitch} />
        <SketchCard className="px-5 pt-4 pb-5">
          <span className="hand text-[28px]">{day.title}: done</span>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Stat label="sets" value={`${stats.done}/${stats.planned}`} />
            <Stat label="volume kg" value={fmt(stats.volume)} />
            <Stat label="points" value={isCustom ? 'extra' : `+${pts}`} />
            <Stat label="PRs" value={String(prs)} />
          </div>
          {stats.volume > 0 && (
            <p className="mt-3 text-[16px]">
              You moved <span className="tnum font-semibold">{fmt(stats.relVolume)}×</span> your bodyweight.
            </p>
          )}
          {session.note && <p className="caption mt-2">“{session.note}”</p>}
        </SketchCard>
        <HitChart plan={chartPlan} />
        <Button onClick={onBack}>Back to the week</Button>
        <Button variant="secondary" onClick={() => void reopenDuoSession(session.key)}>
          Finished by mistake? Reopen this workout
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <button onClick={onBack} className="hand text-[18px] text-[var(--ink-muted)] underline">
          ← week
        </button>
        <Clock startedAt={session.startedAt} />
      </div>
      <WhoPicker profiles={profiles} active={profile} onPick={onSwitch} />
      <div>
        <span className="hand text-[30px] leading-none">{day.title}</span>
        <p className="caption">
          {isCustom ? 'Custom workout: extra work, not scored' : `Week of ${formatDayLabel(session.weekStart)}`}
          {deload ? ' · deload week' : ''}
        </p>
        {ruleNote && !isCustom && <p className="caption mt-1 text-[var(--accent)]">{ruleNote}</p>}
      </div>

      <div>
        <button onClick={() => setShowChart((v) => !v)} className="hand text-[18px] text-[var(--ink-muted)] underline">
          {showChart ? 'hide what this hits' : 'what this hits'}
        </button>
        {showChart && (
          <div className="mt-2">
            <HitChart plan={chartPlan} />
          </div>
        )}
      </div>

      {day.slots
        .filter((s) => !(session.removedSlots ?? []).includes(s.id))
        .map((s) => (
          <ExerciseBlock
            key={s.id}
            profile={profile}
            session={session}
            r={resolveSlot(s, prefs, profile)}
            deload={deload}
            hist={hist}
            onLogged={onLogged}
            tag={tags.get(s.id)}
            onRemove={isCustom ? undefined : () => void removeSlot(session.key, s.id)}
          />
        ))}
      {!isCustom &&
        (session.extras ?? []).map((x) => (
          <ExerciseBlock
            key={x.id}
            profile={profile}
            session={session}
            r={resolveSlot(toSlot(x), prefs, profile)}
            deload={false}
            hist={hist}
            onLogged={onLogged}
            extra
            onRemove={() => void removeExtra(session.key, x.id)}
          />
        ))}
      {!isCustom && <AddRemovePanel session={session} slots={day.slots} />}

      <div className="flex flex-col gap-2">
        <label htmlFor="duo-note" className="hand text-[20px]">
          note
        </label>
        <div className="relative flex min-h-[56px] items-center bg-[var(--paper)] px-4 [--field-stroke:var(--ink)] focus-within:[--field-stroke:var(--accent)]">
          <SketchBorder filter="rough2" radius={4} strokeWidth={2.2} stroke="var(--field-stroke)" />
          <input
            id="duo-note"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              void setDuoNote(session.key, e.target.value);
            }}
            placeholder="Optional"
            className="relative w-full bg-transparent text-base outline-none placeholder:text-[var(--ink-faint)]"
          />
        </div>
      </div>

      <Button onClick={() => void finishDuoSession(session.key)}>{stats.complete ? 'Finish' : 'Finish now'}</Button>
      {!stats.complete && <p className="caption text-center">Sets you haven't confirmed simply don't score.</p>}
    </div>
  );
}

/** Skipped-today list with Restore, plus adding an exercise from the library or by name. */
function AddRemovePanel({ session, slots }: { session: DuoSession; slots: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [equip, setEquip] = useState<'machine' | 'barbell' | 'dumbbell' | 'bodyweight'>('machine');
  const removed = slots.filter((s) => (session.removedSlots ?? []).includes(s.id));
  const added = new Set((session.extras ?? []).map((x) => x.libId).filter((x): x is string => !!x));
  return (
    <div className="flex flex-col gap-2">
      {removed.length > 0 && (
        <SketchCard filter="rough2" className="px-4 py-3">
          <span className="annot">skipped today</span>
          {removed.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 py-1">
              <span className="text-[15px] font-medium">{s.name}</span>
              <button onClick={() => void restoreSlot(session.key, s.id)} className="hand text-[18px] underline">
                restore
              </button>
            </div>
          ))}
        </SketchCard>
      )}
      <Button variant="secondary" onClick={() => setOpen((v) => !v)}>
        {open ? 'Close' : 'Add an exercise'}
      </Button>
      {open && (
        <SketchCard filter="rough2" className="px-4 py-4">
          <p className="caption mb-2">Added for today only. To keep it, add it to the day in your program.</p>
          <ExerciseBrowser
            added={added}
            onAdd={(id) => {
              const e = LIB_BY_ID.get(id);
              if (!e) return;
              void addExtra(session.key, {
                name: e.name,
                sets: 3,
                repLow: e.repLow,
                repHigh: e.repHigh,
                rest: e.rest,
                mult: e.mult,
                bodyweight: e.bodyweight,
                libId: e.id,
                ...(e.unit !== 'reps' ? { unit: e.unit } : {}),
              });
            }}
          />
          <DashedRule className="mt-4 pt-3" />
          <span className="annot">not in the list? add your own</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {(['machine', 'barbell', 'dumbbell', 'bodyweight'] as const).map((q) => (
              <Chip key={q} on={equip === q} onClick={() => setEquip(q)}>
                {q}
              </Chip>
            ))}
          </div>
          <div className="mt-2">
            <TextInput label="exercise name" value={name} onChange={setName} placeholder="Exercise name" />
          </div>
          <Button
            className="mt-2 w-full"
            disabled={!name.trim()}
            onClick={() => {
              void addExtra(session.key, {
                name: name.trim(),
                sets: 3,
                repLow: 8,
                repHigh: 12,
                rest: 90,
                mult: equip === 'dumbbell' ? 2 : 1,
                bodyweight: equip === 'bodyweight' || undefined,
              });
              setName('');
            }}
          >
            Add it
          </Button>
        </SketchCard>
      )}
    </div>
  );
}
