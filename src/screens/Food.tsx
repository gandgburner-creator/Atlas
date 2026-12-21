import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Button } from '../components/Button';
import { NumberField, parseNum, TabHeader } from '../components/Chrome';
import { Icon } from '../components/Icon';
import { SketchBorder, SketchCard } from '../components/Sketch';
import { getTargets, saveTargets, type MacroRange, type Targets } from '../db/config';
import { bodyweightOn, getOwner } from '../db/duo';
import { addPlate, categoryOf, foodLogsFor, getLastQuantity, logOwner } from '../db/foods';
import { db, type FoodItem, type FoodLog, type Meal, type Plate } from '../db/schema';
import { FOOD_CATEGORIES, suggestTargets } from '../domain/foodLibrary';
import { GOAL_LABEL, type Goal } from '../domain/packages';
import { addDays, formatDayLabel, formatWeekday } from '../domain/time';
import { Chip, nameOf, useProfiles } from './train/ui';
import {
  computeMacros,
  defaultQuantity,
  formatQuantity,
  sumMacros,
  unitLabel,
} from '../domain/food';
import { useNav } from '../nav';

const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];

/** A sensible meal for the time of day, so most entries need no tap. */
function mealNow(): Meal {
  const h = new Date().getHours();
  return h < 11 ? 'breakfast' : h < 16 ? 'lunch' : h < 21 ? 'dinner' : 'snack';
}

/**
 * Food: one person's day at a time. A searchable database grouped into
 * shelves, plates for one-tap combos, quick add for a label you don't want
 * to save, and a running total against that person's targets. Every log
 * write lands the moment quantity is confirmed, and any day can be corrected.
 */
export function FoodScreen({ today, profile }: { today: string; profile: string }) {
  const nav = useNav();
  const profiles = useProfiles();
  const owner = getOwner();
  const [date, setDate] = useState(today);
  const [meal, setMeal] = useState<Meal>(mealNow);
  const [query, setQuery] = useState('');
  const [shelf, setShelf] = useState<string | null>(null);
  const [activeFoodId, setActiveFoodId] = useState<number | null>(null);
  const [qtyInput, setQtyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [editTargets, setEditTargets] = useState(false);
  const [quick, setQuick] = useState(false);

  const data = useLiveQuery(async () => {
    const [foods, plates, dayLogs, yesterday, recent, bw] = await Promise.all([
      db.foodItems.orderBy('name').toArray(),
      db.plates.toArray(),
      foodLogsFor(date, profile, owner),
      foodLogsFor(addDays(date, -1), profile, owner),
      db.foodLogs.orderBy('id').reverse().limit(400).toArray(),
      bodyweightOn(profile, date),
    ]);
    const targets = await getTargets(profile, owner, bw);
    return { foods, plates, dayLogs, yesterday, recent: recent.filter((r) => logOwner(r, owner) === profile), targets, bw };
  }, [date, profile, owner]);

  if (!data) return null;
  const { foods, plates, dayLogs, yesterday, recent, targets } = data;

  const foodById = new Map(foods.map((f) => [f.id as number, f]));
  const totals = sumMacros(dayLogs);
  const stamp = { date, profile, meal };

  async function openFood(foodId: number) {
    if (activeFoodId === foodId) {
      setActiveFoodId(null);
      return;
    }
    const food = foodById.get(foodId);
    const last = await getLastQuantity(foodId);
    setQtyInput(String(last ?? defaultQuantity(food?.unitType ?? 'unit')));
    setActiveFoodId(foodId);
  }

  async function confirmLog(food: FoodItem) {
    const qty = parseNum(qtyInput);
    if (qty === null || qty <= 0 || food.id === undefined) return;
    const m = computeMacros(food, qty);
    await db.foodLogs.add({ ...stamp, foodId: food.id, quantity: qty, ...m });
    setActiveFoodId(null);
    setQtyInput('');
  }

  async function logPlate(plate: Plate) {
    if (plate.id === undefined) return;
    setBusy(true);
    try {
      const rows: Omit<FoodLog, 'id'>[] = [];
      for (const it of plate.items) {
        const food = foodById.get(it.foodId);
        if (!food) continue;
        const m = computeMacros(food, it.quantity);
        rows.push({ ...stamp, foodId: it.foodId, quantity: it.quantity, plateId: plate.id, ...m });
      }
      if (rows.length > 0) await db.foodLogs.bulkAdd(rows);
    } finally {
      setBusy(false);
    }
  }

  async function copyYesterday() {
    setBusy(true);
    try {
      await db.foodLogs.bulkAdd(
        yesterday.map(({ id: _id, date: _d, ...rest }) => ({ ...rest, date, profile })),
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry(id?: number) {
    if (id === undefined) return;
    await db.foodLogs.delete(id);
  }

  async function saveDayAsPlate() {
    // The day's distinct foods (summing repeats) into a fresh plate, opened
    // for naming and adjustment.
    const byFood = new Map<number, number>();
    for (const l of dayLogs) {
      if (l.foodId === null) continue;
      byFood.set(l.foodId, (byFood.get(l.foodId) ?? 0) + l.quantity);
    }
    if (byFood.size === 0) return;
    const id = await addPlate({
      name: 'New plate',
      items: [...byFood.entries()].map(([foodId, quantity]) => ({ foodId, quantity })),
    });
    nav.push({ name: 'plate-editor', id });
  }

  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const matches = words.length ? foods.filter((f) => words.every((w) => f.name.toLowerCase().includes(w))) : [];
  const shelves = [...new Set(foods.map(categoryOf))].sort(
    (a, b) => shelfOrder(a) - shelfOrder(b) || a.localeCompare(b),
  );
  const onShelf = shelf ? foods.filter((f) => categoryOf(f) === shelf) : [];
  const favourites = foods.filter((f) => f.favourite);

  // Recent and frequent for this person.
  const recentIds: number[] = [];
  const counts = new Map<number, number>();
  for (const r of recent) {
    if (r.foodId === null) continue;
    if (!recentIds.includes(r.foodId) && recentIds.length < 8) recentIds.push(r.foodId);
    counts.set(r.foodId, (counts.get(r.foodId) ?? 0) + 1);
  }
  const frequentIds = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id]) => id)
    .filter((id) => !recentIds.includes(id));
  const pick = (ids: number[]) => ids.map((id) => foodById.get(id)).filter((f): f is FoodItem => Boolean(f));

  const section = (title: string, list: FoodItem[]) => (
    <FoodSection
      title={title}
      foods={list}
      activeFoodId={activeFoodId}
      qtyInput={qtyInput}
      onQtyChange={setQtyInput}
      onOpen={openFood}
      onConfirm={confirmLog}
      onEdit={(id) => nav.push({ name: 'food-editor', id })}
    />
  );

  const isToday = date === today;
  return (
    <div className="flex flex-col gap-5">
      <TabHeader title="Food" annot={profiles.length > 1 ? nameOf(profiles, profile) : 'log · plates · database'} />

      {/* Day */}
      <div className="flex items-center justify-between">
        <button aria-label="previous day" onClick={() => setDate(addDays(date, -1))} className="hand h-11 w-11 text-[26px]">
          ‹
        </button>
        <button onClick={() => setDate(today)} className="hand text-[22px]">
          {isToday ? 'today' : `${formatWeekday(date)} ${formatDayLabel(date)}`}
        </button>
        <button
          aria-label="next day"
          disabled={isToday}
          onClick={() => setDate(addDays(date, 1))}
          className="hand h-11 w-11 text-[26px] disabled:opacity-25"
        >
          ›
        </button>
      </div>

      <TotalsCard totals={totals} kcalTarget={targets.kcal} proteinTarget={targets.protein} fatTarget={targets.fat} />
      <div className="-mt-3 flex justify-end">
        <button onClick={() => setEditTargets((v) => !v)} className="hand text-[16px] text-[var(--ink-muted)] underline">
          {editTargets ? 'close targets' : targets.set ? 'edit targets' : 'set your targets'}
        </button>
      </div>
      {editTargets && (
        <TargetsForm
          key={profile}
          initial={targets}
          bodyweight={data.bw}
          goal={profiles.find((p) => p.id === profile)?.answers?.goal}
          onSave={(t) => {
            void saveTargets(profile, owner, t);
            setEditTargets(false);
          }}
        />
      )}

      {/* Which meal new entries go to */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="annot">adding to</span>
        {MEALS.map((m) => (
          <Chip key={m} on={meal === m} onClick={() => setMeal(m)}>
            {m}
          </Chip>
        ))}
      </div>

      {plates.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="hand text-[24px]">plates</span>
          <div className="flex flex-col gap-2">
            {plates.map((p) => (
              <SketchCard key={p.id} filter="rough2" className="px-4 py-3">
                <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="hand truncate text-[21px]">{p.name}</p>
                  <p className="caption truncate">{p.items.length} items</p>
                </div>
                <button
                  onClick={() => nav.push({ name: 'plate-editor', id: p.id })}
                  className="hand shrink-0 px-1 text-[16px] text-[var(--ink-muted)]"
                >
                  edit
                </button>
                <Button variant="secondary" className="shrink-0 px-3 text-[14px]" disabled={busy} onClick={() => logPlate(p)}>
                  Log
                </Button>
                </div>
              </SketchCard>
            ))}
          </div>
        </div>
      )}

      {/* Search */}
      <div className="relative flex h-[52px] items-center gap-2 bg-[var(--paper)] px-4 [--field-stroke:var(--ink)] focus-within:[--field-stroke:var(--accent)]">
        <SketchBorder filter="rough2" radius={4} strokeWidth={2.2} stroke="var(--field-stroke)" />
        <span className="relative text-[var(--ink-muted)]">
          <Icon name="search" size={19} stroke="var(--ink-muted)" />
        </span>
        <input
          value={query}
          aria-label="search foods"
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`search ${foods.length} foods`}
          className="relative w-full bg-transparent text-[16px] font-medium outline-none placeholder:text-[var(--ink-faint)]"
        />
      </div>

      {q ? (
        matches.length ? (
          section('results', matches.slice(0, 60))
        ) : (
          <p className="caption">
            Nothing called that. Add it as a food below, or use quick add for a one-off.
          </p>
        )
      ) : (
        <>
          {favourites.length > 0 && section('favourites', favourites)}
          {recentIds.length > 0 && section('recent', pick(recentIds))}
          {frequentIds.length > 0 && section('frequent', pick(frequentIds))}
          <div className="flex flex-col gap-2">
            <span className="annot">browse</span>
            <div className="flex flex-wrap gap-2">
              {shelves.map((c) => (
                <Chip key={c} on={shelf === c} onClick={() => setShelf(shelf === c ? null : c)}>
                  {c}
                </Chip>
              ))}
            </div>
          </div>
          {shelf && section(shelf, onShelf)}
        </>
      )}

      <div className="flex justify-between">
        <button onClick={() => setQuick((v) => !v)} className="hand py-2 text-[20px] text-[var(--accent)]">
          {quick ? '× close quick add' : '+ quick add'}
        </button>
        <button onClick={() => nav.push({ name: 'food-editor' })} className="hand py-2 text-[20px] text-[var(--accent)]">
          + new food
        </button>
      </div>
      {quick && (
        <QuickAdd
          onAdd={(m) => {
            void db.foodLogs.add({ ...stamp, foodId: null, source: 'quick', quantity: 1, ...m });
            setQuick(false);
          }}
        />
      )}

      {/* The day's log, by meal */}
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <span className="hand text-[24px]">{isToday ? 'today' : formatDayLabel(date)}</span>
          {dayLogs.length > 0 && (
            <button onClick={saveDayAsPlate} className="hand text-[16px] text-[var(--ink-muted)] underline">
              save as a plate
            </button>
          )}
        </div>
        {dayLogs.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="caption">Nothing logged{isToday ? ' yet today' : ''}.</p>
            {yesterday.length > 0 && (
              <Button variant="secondary" disabled={busy} onClick={() => void copyYesterday()}>
                Copy the day before ({yesterday.length} items)
              </Button>
            )}
          </div>
        ) : (
          [...MEALS, undefined].map((m) => {
            const rows = dayLogs.filter((l) => l.meal === m);
            if (!rows.length) return null;
            const kcal = rows.reduce((n, r) => n + r.kcal, 0);
            return (
              <SketchCard key={m ?? 'other'} className="px-4 py-2">
                <div className="flex items-baseline justify-between pt-1">
                  <span className="annot">{m ?? 'logged'}</span>
                  <span className="tnum caption">{Math.round(kcal)} kcal</span>
                </div>
                {rows.map((l) => {
                  const food = l.foodId === null ? undefined : foodById.get(l.foodId);
                  return (
                    <div
                      key={l.id}
                      className="flex items-center justify-between gap-2 border-b-[1.5px] border-dashed border-[var(--rule)] py-2 last:border-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-medium">
                          {food?.name ?? (l.source === 'quick' || l.foodId === null ? 'quick add' : 'deleted food')}
                        </p>
                        <p className="tnum caption">
                          {food ? `${formatQuantity(food.unitType, l.quantity)} · ` : ''}
                          {Math.round(l.kcal)} kcal · {Math.round(l.protein)} g protein
                        </p>
                      </div>
                      <button onClick={() => removeEntry(l.id)} className="hand shrink-0 px-2 text-[16px] text-[var(--ink-muted)]">
                        remove
                      </button>
                    </div>
                  );
                })}
              </SketchCard>
            );
          })
        )}
      </div>
    </div>
  );
}

const SHELF_ORDER = [...FOOD_CATEGORIES, 'my foods'] as string[];
const shelfOrder = (c: string) => {
  const i = SHELF_ORDER.indexOf(c);
  return i < 0 ? SHELF_ORDER.length : i;
};

function QuickAdd({ onAdd }: { onAdd: (m: { kcal: number; protein: number; carbs: number; fat: number }) => void }) {
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const k = parseNum(kcal);
  return (
    <SketchCard filter="rough2" className="flex flex-col gap-3 px-4 py-4">
      <p className="caption">For a label you won't eat again. It counts in the totals; it isn't saved as a food.</p>
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="kcal" value={kcal} onChange={setKcal} integer />
        <NumberField label="protein" unit="g" value={protein} onChange={setProtein} optional />
        <NumberField label="carbs" unit="g" value={carbs} onChange={setCarbs} optional />
        <NumberField label="fat" unit="g" value={fat} onChange={setFat} optional />
      </div>
      <Button
        disabled={k === null || k < 0}
        onClick={() => onAdd({ kcal: k ?? 0, protein: parseNum(protein) ?? 0, carbs: parseNum(carbs) ?? 0, fat: parseNum(fat) ?? 0 })}
      >
        Add
      </Button>
    </SketchCard>
  );
}

function TargetsForm({
  initial,
  bodyweight,
  goal,
  onSave,
}: {
  initial: Targets;
  bodyweight: number;
  goal?: Goal;
  onSave: (t: Omit<Targets, 'set'>) => void;
}) {
  const [kcal, setKcal] = useState(String(initial.kcal));
  const [pMin, setPMin] = useState(String(initial.protein.min));
  const [pMax, setPMax] = useState(String(initial.protein.max));
  const [fMin, setFMin] = useState(String(initial.fat.min));
  const [fMax, setFMax] = useState(String(initial.fat.max));
  const vals = [kcal, pMin, pMax, fMin, fMax].map(parseNum);
  const ok = vals.every((v) => v !== null && v >= 0) && vals[1]! <= vals[2]! && vals[3]! <= vals[4]!;
  return (
    <SketchCard filter="rough2" className="flex flex-col gap-3 px-4 py-4">
      <NumberField label="calories" unit="kcal" value={kcal} onChange={setKcal} integer />
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="protein from" unit="g" value={pMin} onChange={setPMin} integer />
        <NumberField label="to" unit="g" value={pMax} onChange={setPMax} integer />
        <NumberField label="fat from" unit="g" value={fMin} onChange={setFMin} integer />
        <NumberField label="to" unit="g" value={fMax} onChange={setFMax} integer />
      </div>
      <button
        className="hand self-start text-[17px] underline"
        onClick={() => {
          const t = suggestTargets(bodyweight, goal ?? 'general');
          setKcal(String(t.kcal));
          setPMin(String(t.protein.min));
          setPMax(String(t.protein.max));
          setFMin(String(t.fat.min));
          setFMax(String(t.fat.max));
        }}
      >
        suggest from {bodyweight} kg{goal ? ` and "${GOAL_LABEL[goal]}"` : ''}
      </button>
      <p className="caption">A rough starting point, not advice. Adjust by how your weight actually moves.</p>
      <Button
        disabled={!ok}
        onClick={() =>
          onSave({
            kcal: vals[0]!,
            protein: { min: vals[1]!, max: vals[2]! },
            fat: { min: vals[3]!, max: vals[4]! },
          })
        }
      >
        Save targets
      </Button>
    </SketchCard>
  );
}

// ── Totals ────────────────────────────────────────────────────────────────

function rangeStatus(value: number, range: MacroRange): 'under' | 'in' | 'over' {
  if (value < range.min) return 'under';
  if (value > range.max) return 'over';
  return 'in';
}

function TotalsCard({
  totals,
  kcalTarget,
  proteinTarget,
  fatTarget,
}: {
  totals: { kcal: number; protein: number; carbs: number; fat: number };
  kcalTarget: number;
  proteinTarget: MacroRange;
  fatTarget: MacroRange;
}) {
  const proteinState = rangeStatus(totals.protein, proteinTarget);
  const fatState = rangeStatus(totals.fat, fatTarget);
  const color = (s: 'under' | 'in' | 'over') => (s === 'in' ? 'var(--success)' : 'var(--ink)');

  return (
    <SketchCard className="px-4 pt-4 pb-4">
      <div className="grid grid-cols-3 gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="hand text-[19px] text-[var(--ink-muted)]">calories</span>
          <span className="tnum text-[24px] font-semibold leading-tight">
            {Math.round(totals.kcal).toLocaleString()}
          </span>
          <span className="tnum caption">of {kcalTarget.toLocaleString()}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="hand text-[19px] text-[var(--ink-muted)]">protein</span>
          <span className="tnum text-[24px] font-semibold leading-tight" style={{ color: color(proteinState) }}>
            {Math.round(totals.protein)}g
          </span>
          <span className="tnum caption">
            {proteinTarget.min}-{proteinTarget.max}g
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="hand text-[19px] text-[var(--ink-muted)]">fat</span>
          <span className="tnum text-[24px] font-semibold leading-tight" style={{ color: color(fatState) }}>
            {Math.round(totals.fat)}g
          </span>
          <span className="tnum caption">
            {fatTarget.min}-{fatTarget.max}g
          </span>
        </div>
      </div>
    </SketchCard>
  );
}

// ── Food list / quantity entry ───────────────────────────────────────────

function FoodSection({
  title,
  foods,
  activeFoodId,
  qtyInput,
  onQtyChange,
  onOpen,
  onConfirm,
  onEdit,
}: {
  title: string;
  foods: FoodItem[];
  activeFoodId: number | null;
  qtyInput: string;
  onQtyChange: (v: string) => void;
  onOpen: (id: number) => void;
  onConfirm: (food: FoodItem) => void;
  onEdit: (id: number) => void;
}) {
  if (foods.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="annot">{title}</span>
      <SketchCard className="px-4 py-1">
        {foods.map((food, i) => (
          <FoodRow
            key={food.id}
            food={food}
            open={activeFoodId === food.id}
            qtyInput={qtyInput}
            onQtyChange={onQtyChange}
            onOpen={() => onOpen(food.id as number)}
            onConfirm={() => onConfirm(food)}
            onEdit={() => onEdit(food.id as number)}
            last={i === foods.length - 1}
          />
        ))}
      </SketchCard>
    </div>
  );
}

function FoodRow({
  food,
  open,
  qtyInput,
  onQtyChange,
  onOpen,
  onConfirm,
  onEdit,
  last,
}: {
  food: FoodItem;
  open: boolean;
  qtyInput: string;
  onQtyChange: (v: string) => void;
  onOpen: () => void;
  onConfirm: () => void;
  onEdit: () => void;
  last: boolean;
}) {
  return (
    <div className={`py-2 ${last ? '' : 'border-b-[1.5px] border-dashed border-[var(--rule)]'}`}>
      <div className="flex items-center gap-2">
        <button onClick={onOpen} className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-1.5">
            {food.favourite && <Icon name="star" size={14} stroke="var(--accent)" />}
            <span className="truncate text-[15px] font-medium">{food.name}</span>
          </span>
          {food.weighDontGuess && (
            <span
              className="mt-0.5 inline-block px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
              style={{ background: 'var(--sunk)', color: 'var(--accent)', borderRadius: 3 }}
            >
              weigh, don't guess
            </span>
          )}
        </button>
        <button onClick={onEdit} className="hand shrink-0 px-1 text-[15px] text-[var(--ink-muted)]">
          edit
        </button>
      </div>
      {open && (
        <div className="mt-2 flex items-end gap-2">
          <div className="flex-1">
            <NumberField
              label={`quantity (${unitLabel(food.unitType)})`}
              value={qtyInput}
              onChange={onQtyChange}
              autoFocus
              integer={food.unitType !== 'per100g'}
            />
          </div>
          <Button onClick={onConfirm} disabled={parseNum(qtyInput) === null} className="shrink-0">
            Log
          </Button>
        </div>
      )}
    </div>
  );
}
