import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '../../components/Button';
import { DashedRule, SketchCard } from '../../components/Sketch';
import { getProgramVersions, setProgram, type ProfileDef } from '../../db/profiles';
import type { SlotDef } from '../../domain/duo';
import { LIB_BY_ID } from '../../domain/exerciseLibrary';
import {
  GOAL_LABEL,
  PACKAGES,
  PACKAGE_BY_ID,
  programFromPackage,
  recommend,
  type PackageDef,
} from '../../domain/packages';
import {
  daySets,
  newId,
  programWeek,
  ruleFor,
  slotFromLib,
  unitLabel,
  versionAt,
  WEEKDAY_SHORT,
  type Program,
  type ProgramDay,
} from '../../domain/program';
import { addDays, formatDayLabel, weekStartOf } from '../../domain/time';
import { ExerciseBrowser, HitChart } from '../DuoCustom';
import { Chip, Stepper, TextInput } from './ui';

const reps = (s: Pick<SlotDef, 'repLow' | 'repHigh' | 'unit'>) =>
  `${s.repLow === s.repHigh ? s.repLow : `${s.repLow}–${s.repHigh}`}${s.unit && s.unit !== 'reps' ? ` ${unitLabel(s.unit)}` : ''}`;

const whenLabel = (d: { weekday: number | null }) => (d.weekday === null ? 'any day' : WEEKDAY_SHORT[d.weekday]);

/** A day's exercises as a compact list, supersets bracketed. */
function DayList({ slots }: { slots: SlotDef[] }) {
  return (
    <div className="flex flex-col">
      {slots.map((s, i) => {
        const pairedAbove = !!s.group && slots[i - 1]?.group === s.group;
        const pairedBelow = !!s.group && slots[i + 1]?.group === s.group;
        return (
          <div
            key={s.id}
            className="flex items-baseline justify-between gap-3 py-1"
            style={
              pairedAbove || pairedBelow
                ? { borderLeft: '2.5px solid var(--accent)', paddingLeft: 8, marginLeft: 2 }
                : undefined
            }
          >
            <span className="min-w-0 text-[15px] font-medium">
              {s.name}
              {s.note && <span className="caption"> · {s.note}</span>}
            </span>
            <span className="tnum caption shrink-0">
              {s.sets} × {reps(s)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ── Packages ──────────────────────────────────────────────────────────────

function PackageCard({ pkg, onOpen, tag }: { pkg: PackageDef; onOpen: () => void; tag?: string }) {
  return (
    <button onClick={onOpen} className="text-left">
      <SketchCard filter="rough2" className="px-4 py-3">
        {tag && <span className="annot text-[var(--accent)]">{tag}</span>}
        <span className="hand block text-[24px] leading-tight">{pkg.name}</span>
        <p className="text-[14px] leading-snug">{pkg.tagline}</p>
        <p className="tnum caption mt-1">
          {pkg.days.length} days/week · ~{pkg.minutes} min · {pkg.level}
          {pkg.weeks ? ` · ${pkg.weeks} weeks` : ''}
          {pkg.setting === 'dumbbells' ? ' · dumbbells only' : pkg.setting === 'park' ? ' · park, no weights' : ''}
        </p>
      </SketchCard>
    </button>
  );
}

export function PackageBrowser({
  person,
  onOpen,
  onBack,
  onBlank,
}: {
  person?: ProfileDef;
  onOpen: (id: string) => void;
  onBack: () => void;
  onBlank: () => void;
}) {
  const ranked = person?.answers ? recommend(person.answers) : [];
  const top = ranked.slice(0, 2).map((p) => p.id);
  const goals = Object.keys(GOAL_LABEL) as (keyof typeof GOAL_LABEL)[];
  const [goal, setGoal] = useState<string | null>(null);
  const list = PACKAGES.filter((p) => !goal || p.goals.includes(goal as never));
  return (
    <div className="flex flex-col gap-4">
      <button onClick={onBack} className="hand self-start text-[18px] text-[var(--ink-muted)] underline">
        ← program
      </button>
      <div>
        <span className="hand text-[32px] leading-none">workout packages</span>
        <p className="caption mt-1">
          Complete weeks, ready to go. Start one as it is, then change anything: days, exercises, sets, reps, rest.
        </p>
      </div>
      {top.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="annot">recommended for {person?.name}</span>
          {top.map((id) => (
            <PackageCard key={id} pkg={PACKAGE_BY_ID.get(id)!} onOpen={() => onOpen(id)} tag="fits your answers" />
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Chip on={goal === null} onClick={() => setGoal(null)}>
          all
        </Chip>
        {goals.map((g) => (
          <Chip key={g} on={goal === g} onClick={() => setGoal(goal === g ? null : g)}>
            {GOAL_LABEL[g]}
          </Chip>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        {list.map((p) => (
          <PackageCard key={p.id} pkg={p} onOpen={() => onOpen(p.id)} />
        ))}
      </div>
      <SketchCard filter="rough2" className="px-4 py-4">
        <span className="hand text-[22px]">or start from a blank page</span>
        <p className="caption mt-1">Three empty days to fill from the exercise library.</p>
        <Button variant="secondary" className="mt-2 w-full" onClick={onBlank}>
          Build my own
        </Button>
      </SketchCard>
    </div>
  );
}

/** When a new program should start: this week, unless this week is already underway. */
function StartChoice({
  today,
  underway,
  onStart,
  label,
}: {
  today: string;
  underway: boolean;
  onStart: (from: string) => void;
  label: string;
}) {
  const thisWeek = weekStartOf(today);
  const nextWeek = addDays(thisWeek, 7);
  return (
    <div className="flex flex-col gap-2">
      <Button onClick={() => onStart(underway ? nextWeek : thisWeek)}>
        {label} {underway ? `from Monday ${formatDayLabel(nextWeek)}` : 'this week'}
      </Button>
      <Button variant="secondary" onClick={() => onStart(underway ? thisWeek : nextWeek)}>
        {underway ? 'Start this week instead' : `Start Monday ${formatDayLabel(nextWeek)} instead`}
      </Button>
      <p className="caption text-center">
        {underway
          ? "You've trained this week, so it starts next Monday by default. Finished weeks and their scores never change."
          : 'Weeks already finished keep the program they were done on.'}
      </p>
    </div>
  );
}

export function PackageDetail({
  id,
  person,
  today,
  underway,
  onBack,
  onStarted,
}: {
  id: string;
  person: ProfileDef;
  today: string;
  underway: boolean;
  onBack: () => void;
  onStarted: () => void;
}) {
  const pkg = PACKAGE_BY_ID.get(id);
  const preview = useMemo(() => (pkg ? programFromPackage(pkg, weekStartOf(today)) : null), [pkg, today]);
  if (!pkg || !preview) return null;
  return (
    <div className="flex flex-col gap-4">
      <button onClick={onBack} className="hand self-start text-[18px] text-[var(--ink-muted)] underline">
        ← packages
      </button>
      <SketchCard className="px-5 pt-4 pb-5">
        <span className="hand text-[30px] leading-tight">{pkg.name}</span>
        <p className="tnum caption">
          {pkg.days.length} days/week · ~{pkg.minutes} min · {pkg.level}
          {pkg.weeks ? ` · ${pkg.weeks}-week block` : ''}
        </p>
        <p className="mt-2 text-[15px] leading-snug">{pkg.description}</p>
        {pkg.rules && pkg.rules.length > 0 && (
          <>
            <DashedRule className="mt-3 pt-2" />
            <span className="annot">how the weeks run</span>
            {pkg.rules.map((r) => (
              <p key={r.weeks.join()} className="mt-1 text-[14px] leading-snug">
                <span className="tnum font-semibold">
                  {r.weeks.length > 1 ? `Weeks ${r.weeks[0]}–${r.weeks[r.weeks.length - 1]}` : `Week ${r.weeks[0]}`}:
                </span>{' '}
                {r.note}
              </p>
            ))}
          </>
        )}
        {pkg.notes.length > 0 && (
          <>
            <DashedRule className="mt-3 pt-2" />
            <span className="annot">rules</span>
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-[14px] leading-snug">
              {pkg.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </>
        )}
      </SketchCard>

      {preview.days.map((d) => (
        <SketchCard key={d.id} filter="rough2" className="px-4 pt-3 pb-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="hand text-[22px]">{d.title}</span>
            <span className="annot shrink-0">{whenLabel(d)}</span>
          </div>
          <DayList slots={d.slots} />
        </SketchCard>
      ))}

      <HitChart
        title="the whole week hits"
        note="Every day together. Solid is main work; faded is supporting muscles (half credit)."
        plan={preview.days.flatMap((d) => d.slots)}
      />

      <StartChoice
        today={today}
        underway={underway}
        label={`Start for ${person.name}`}
        onStart={(from) => {
          void setProgram(person.id, programFromPackage(pkg, from), from).then(onStarted);
        }}
      />
    </div>
  );
}

// ── The program as it is now ──────────────────────────────────────────────

export function ProgramView({
  person,
  today,
  onBrowse,
  onEdit,
}: {
  person: ProfileDef;
  today: string;
  onBrowse: () => void;
  onEdit: (p: Program) => void;
}) {
  const versions = useLiveQuery(() => getProgramVersions(person.id), [person.id]);
  if (!versions) return null;
  const weekStart = weekStartOf(today);
  const prog = versionAt(versions, weekStart);
  const upcoming = versions.find((v) => v.from > weekStart);

  if (!prog) {
    return (
      <div className="flex flex-col gap-4">
        <SketchCard className="px-5 pt-4 pb-5">
          <span className="hand text-[28px]">no program yet</span>
          <p className="caption mt-1">
            {upcoming
              ? `${upcoming.program.name} starts ${formatDayLabel(upcoming.from)}.`
              : 'Pick a package to start from, or build your own week.'}
          </p>
          <Button className="mt-3 w-full" onClick={onBrowse}>
            Choose a package
          </Button>
        </SketchCard>
      </div>
    );
  }

  const { week, cycle } = programWeek(prog, weekStart);
  const rule = ruleFor(prog, weekStart);
  return (
    <div className="flex flex-col gap-4">
      <SketchCard className="px-5 pt-4 pb-5">
        <span className="annot">{person.name}'s program</span>
        <p className="hand text-[30px] leading-tight">{prog.name}</p>
        <p className="tnum caption">
          {prog.days.length} days/week
          {prog.weeks ? ` · week ${week} of ${prog.weeks}${cycle > 1 ? ` (round ${cycle})` : ''}` : ''}
          {prog.packageId && PACKAGE_BY_ID.get(prog.packageId) ? ' · from a package, customisable' : ''}
        </p>
        {rule && <p className="mt-2 text-[14px] leading-snug text-[var(--accent)]">This week: {rule.note}</p>}
        {upcoming && (
          <p className="caption mt-2">
            From {formatDayLabel(upcoming.from)}: {upcoming.program.name}.
          </p>
        )}
        <div className="mt-3 flex gap-2">
          <Button className="flex-1" onClick={() => onEdit(prog)}>
            Customise
          </Button>
          <Button variant="secondary" className="flex-1" onClick={onBrowse}>
            Change package
          </Button>
        </div>
      </SketchCard>

      {prog.days.map((d) => (
        <SketchCard key={d.id} filter="rough2" className="px-4 pt-3 pb-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="hand text-[22px]">{d.title}</span>
            <span className="tnum annot shrink-0">
              {whenLabel(d)} · {daySets(d)} sets
            </span>
          </div>
          <DayList slots={d.slots} />
        </SketchCard>
      ))}

      <HitChart
        title="the whole week hits"
        note="All days together. Solid is main work; faded is supporting muscles (half credit)."
        plan={prog.days.flatMap((d) => d.slots)}
      />

      {prog.notes && prog.notes.length > 0 && (
        <SketchCard filter="rough2" className="px-4 py-3">
          <span className="annot">rules</span>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-[14px] leading-snug">
            {prog.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </SketchCard>
      )}
    </div>
  );
}

// ── Editing ───────────────────────────────────────────────────────────────

export function blankProgram(today: string): Program {
  const id = newId();
  return {
    id,
    name: 'My program',
    startWeek: weekStartOf(today),
    days: [0, 2, 4].map((wd, i) => ({ id: `${id}-${newId('d')}`, title: `Day ${i + 1}`, weekday: wd, slots: [] })),
    updatedAt: Date.now(),
  };
}

function nextLetter(slots: SlotDef[]): string {
  const used = new Set(slots.map((s) => s.group).filter(Boolean));
  return 'ABCDEFGHIJ'.split('').find((l) => !used.has(l)) ?? 'Z';
}

function SlotEditor({
  slot,
  index,
  count,
  pairedWithNext,
  onChange,
  onMove,
  onRemove,
  onPair,
  onSwap,
}: {
  slot: SlotDef;
  index: number;
  count: number;
  pairedWithNext: boolean;
  onChange: (s: SlotDef) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
  onPair: () => void;
  onSwap: () => void;
}) {
  const [open, setOpen] = useState(false);
  const timed = slot.unit && slot.unit !== 'reps';
  const step = timed ? (slot.unit === 'sec' ? 5 : slot.unit === 'm' ? 5 : 1) : 1;
  return (
    <div className="border-b-[1.5px] border-dashed border-[var(--rule)] py-2 last:border-0">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-baseline justify-between gap-3 text-left">
        <span className="min-w-0 text-[15px] font-semibold">
          {slot.group && <span className="tnum mr-1 text-[13px] text-[var(--accent)]">{slot.group}</span>}
          {slot.name}
        </span>
        <span className="tnum caption shrink-0">
          {slot.sets} × {reps(slot)} · {slot.rest}s
        </span>
      </button>
      {open && (
        <div className="mt-2 flex flex-col gap-1 bg-[var(--sunk)] px-3 py-2">
          <Stepper
            label="sets"
            value={String(slot.sets)}
            onMinus={() => onChange({ ...slot, sets: Math.max(1, slot.sets - 1) })}
            onPlus={() => onChange({ ...slot, sets: Math.min(10, slot.sets + 1) })}
          />
          <Stepper
            label={timed ? `from (${unitLabel(slot.unit)})` : 'reps from'}
            value={String(slot.repLow)}
            onMinus={() => onChange({ ...slot, repLow: Math.max(1, slot.repLow - step) })}
            onPlus={() => onChange({ ...slot, repLow: slot.repLow + step, repHigh: Math.max(slot.repHigh, slot.repLow + step) })}
          />
          <Stepper
            label={timed ? `to (${unitLabel(slot.unit)})` : 'reps to'}
            value={String(slot.repHigh)}
            onMinus={() => onChange({ ...slot, repHigh: Math.max(slot.repLow, slot.repHigh - step) })}
            onPlus={() => onChange({ ...slot, repHigh: slot.repHigh + step })}
          />
          <Stepper
            label="rest"
            value={`${slot.rest}s`}
            onMinus={() => onChange({ ...slot, rest: Math.max(0, slot.rest - 15) })}
            onPlus={() => onChange({ ...slot, rest: Math.min(600, slot.rest + 15) })}
          />
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
            {index < count - 1 && (
              <button onClick={onPair} className="hand text-[17px] underline">
                {pairedWithNext ? 'unpair superset' : 'superset with next'}
              </button>
            )}
            <button onClick={onSwap} className="hand text-[17px] underline">
              swap exercise
            </button>
            <button onClick={() => onMove(-1)} disabled={index === 0} className="hand text-[17px] underline disabled:opacity-30">
              move up
            </button>
            <button onClick={() => onMove(1)} disabled={index === count - 1} className="hand text-[17px] underline disabled:opacity-30">
              move down
            </button>
            <button onClick={onRemove} className="hand text-[17px] text-[var(--accent)] underline">
              remove
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function DayEditor({
  day,
  index,
  count,
  onChange,
  onMove,
  onRemove,
}: {
  day: ProgramDay;
  index: number;
  count: number;
  onChange: (d: ProgramDay) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  // 'add' = adding an exercise; a slot id = swapping that slot.
  const [picking, setPicking] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const slots = day.slots;
  const setSlots = (next: SlotDef[]) => onChange({ ...day, slots: next });

  function pick(libId: string) {
    const e = LIB_BY_ID.get(libId);
    if (!e) return;
    if (picking === 'add') {
      setSlots([...slots, slotFromLib(e, `${day.id}-${newId('s')}`)]);
    } else {
      setSlots(
        slots.map((s) =>
          s.id === picking
            ? { ...slotFromLib(e, `${day.id}-${newId('s')}`, { sets: s.sets, rest: s.rest, group: s.group, note: undefined }) }
            : s,
        ),
      );
      setPicking(null);
    }
  }

  return (
    <SketchCard className="px-4 pt-4 pb-4">
      <TextInput label="day name" value={day.title} onChange={(v) => onChange({ ...day, title: v })} placeholder="Day name" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {WEEKDAY_SHORT.map((w, i) => (
          <Chip key={w} on={day.weekday === i} onClick={() => onChange({ ...day, weekday: i })}>
            {w}
          </Chip>
        ))}
        <Chip on={day.weekday === null} onClick={() => onChange({ ...day, weekday: null })}>
          any
        </Chip>
      </div>
      <div className="mt-2">
        {slots.length === 0 && <p className="caption py-2">No exercises yet.</p>}
        {slots.map((s, i) => (
          <SlotEditor
            key={s.id}
            slot={s}
            index={i}
            count={slots.length}
            pairedWithNext={!!s.group && slots[i + 1]?.group === s.group}
            onChange={(n) => setSlots(slots.map((x) => (x.id === s.id ? n : x)))}
            onMove={(d) => {
              const j = i + d;
              if (j < 0 || j >= slots.length) return;
              const next = [...slots];
              [next[i], next[j]] = [next[j]!, next[i]!];
              setSlots(next);
            }}
            onRemove={() => setSlots(slots.filter((x) => x.id !== s.id))}
            onPair={() => {
              const nx = slots[i + 1];
              if (!nx) return;
              if (s.group && nx.group === s.group) {
                const g = s.group;
                setSlots(slots.map((x) => (x.group === g ? { ...x, group: undefined } : x)));
              } else {
                const g = s.group ?? nextLetter(slots);
                // The first of a pair goes straight into the second.
                setSlots(
                  slots.map((x, k) =>
                    k === i ? { ...x, group: g, rest: 0 } : k === i + 1 ? { ...x, group: g, rest: x.rest || 60 } : x,
                  ),
                );
              }
            }}
            onSwap={() => setPicking(s.id)}
          />
        ))}
      </div>
      {picking ? (
        <div className="mt-3">
          <div className="flex items-center justify-between">
            <span className="annot">{picking === 'add' ? 'add exercises' : 'swap for'}</span>
            <button onClick={() => setPicking(null)} className="hand text-[17px] underline">
              done
            </button>
          </div>
          <div className="mt-2">
            <ExerciseBrowser
              added={new Set(slots.map((s) => s.libId).filter((x): x is string => !!x))}
              onAdd={pick}
            />
          </div>
        </div>
      ) : (
        <Button variant="secondary" className="mt-3 w-full" onClick={() => setPicking('add')}>
          Add exercises
        </Button>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
        <button onClick={() => onMove(-1)} disabled={index === 0} className="hand text-[17px] underline disabled:opacity-30">
          day earlier
        </button>
        <button onClick={() => onMove(1)} disabled={index === count - 1} className="hand text-[17px] underline disabled:opacity-30">
          day later
        </button>
        {confirmRemove ? (
          <span className="flex gap-3">
            <button onClick={onRemove} className="hand text-[17px] text-[var(--accent)] underline">
              yes, remove this day
            </button>
            <button onClick={() => setConfirmRemove(false)} className="hand text-[17px] underline">
              keep
            </button>
          </span>
        ) : (
          <button onClick={() => setConfirmRemove(true)} className="hand text-[17px] text-[var(--accent)] underline">
            remove day
          </button>
        )}
      </div>
    </SketchCard>
  );
}

export function ProgramEditor({
  person,
  initial,
  today,
  underway,
  onClose,
}: {
  person: ProfileDef;
  initial: Program;
  today: string;
  underway: boolean;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Program>(() => structuredClone(initial));
  const days = draft.days;
  const setDays = (next: ProgramDay[]) => setDraft({ ...draft, days: next });
  const clash = WEEKDAY_SHORT.filter((_, i) => days.filter((d) => d.weekday === i).length > 1);
  const empty = days.some((d) => d.slots.length === 0);

  return (
    <div className="flex flex-col gap-4">
      <button onClick={onClose} className="hand self-start text-[18px] text-[var(--ink-muted)] underline">
        ← cancel
      </button>
      <div>
        <span className="hand text-[32px] leading-none">customise</span>
        <p className="caption mt-1">
          Tap an exercise to change sets, reps, rest or supersets. Sessions you've already done keep what they were.
        </p>
      </div>
      <TextInput label="program name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} placeholder="Program name" />

      {days.map((d, i) => (
        <DayEditor
          key={d.id}
          day={d}
          index={i}
          count={days.length}
          onChange={(n) => setDays(days.map((x) => (x.id === d.id ? n : x)))}
          onMove={(dir) => {
            const j = i + dir;
            if (j < 0 || j >= days.length) return;
            const next = [...days];
            [next[i], next[j]] = [next[j]!, next[i]!];
            setDays(next);
          }}
          onRemove={() => setDays(days.filter((x) => x.id !== d.id))}
        />
      ))}

      <Button
        variant="secondary"
        onClick={() => {
          const used = new Set(days.map((d) => d.weekday));
          const wd = [0, 1, 2, 3, 4, 5, 6].find((n) => !used.has(n)) ?? null;
          setDays([...days, { id: `${draft.id}-${newId('d')}`, title: `Day ${days.length + 1}`, weekday: wd, slots: [] }]);
        }}
      >
        Add a day
      </Button>

      <HitChart
        title="the whole week hits"
        note="Updates as you edit. Solid is main work; faded is supporting muscles (half credit)."
        plan={days.flatMap((d) => d.slots)}
      />

      {clash.length > 0 && (
        <p className="caption text-[var(--accent)]">Two days are on {clash.join(', ')}. Only the first shows as "today".</p>
      )}
      {empty && <p className="caption">A day with no exercises can't be started. Add some, or remove the day.</p>}
      <StartChoice
        today={today}
        underway={underway}
        label="Save"
        onStart={(from) => {
          const clean = { ...draft, name: draft.name.trim() || 'My program', days: draft.days.filter((d) => d.slots.length) };
          void setProgram(person.id, clean, from).then(onClose);
        }}
      />
    </div>
  );
}
