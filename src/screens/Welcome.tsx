import { useState } from 'react';
import { Button } from '../components/Button';
import { NumberField, parseNum } from '../components/Chrome';
import { SketchCard } from '../components/Sketch';
import { saveTargets } from '../db/config';
import { getOwner, logBodyweight, setHousehold, startSyncIfLinked, storeProfile, validHousehold } from '../db/duo';
import { addProfile, colorOf, setProgram } from '../db/profiles';
import { suggestTargets } from '../domain/foodLibrary';
import { GOAL_LABEL, programFromPackage, recommend, type Answers, type Goal, type Level, type Setting } from '../domain/packages';
import { weekStartOf } from '../domain/time';
import { Chip, TextInput, useProfiles } from './train/ui';

/**
 * Meeting someone new: their name, what they're after, a recommended
 * package to start on, and food targets to begin with. Used on a brand-new
 * phone and for "add a person". Everything chosen here can be changed later.
 */
export function Welcome({
  mode,
  today,
  onDone,
  onCancel,
}: {
  mode: 'first' | 'add';
  today: string;
  onDone: (profileId: string) => void;
  onCancel?: () => void;
}) {
  const profiles = useProfiles();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [answers, setAnswers] = useState<Answers>({ goal: 'muscle', days: 4, level: 'beginner', setting: 'gym' });
  const [pkgId, setPkgId] = useState<string | null>(null);
  const [kg, setKg] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const recs = recommend(answers).slice(0, 3);
  const weight = parseNum(kg);
  const targets = suggestTargets(weight && weight > 25 && weight < 300 ? weight : 70, answers.goal);

  async function finish() {
    if (busy) return;
    setBusy(true);
    const bw = weight && weight > 25 && weight < 300 ? weight : undefined;
    const p = await addProfile(name, { answers, ...(bw ? { bodyweight: bw } : {}) });
    // A brand-new phone belongs to its first person.
    if (mode === 'first') storeProfile(p.id);
    const monday = weekStartOf(today);
    const pkg = recs.find((r) => r.id === pkgId);
    if (pkg) await setProgram(p.id, programFromPackage(pkg, monday), monday);
    if (bw) await logBodyweight(p.id, today, bw);
    await saveTargets(p.id, getOwner(), { kcal: targets.kcal, protein: targets.protein, fat: targets.fat });
    onDone(p.id);
  }

  const title = (t: string, sub?: string) => (
    <div>
      <span className="annot">
        {mode === 'first' ? 'welcome to atlas' : 'add a person'} · {step + 1} of 4
      </span>
      <h1 className="hand text-[38px] leading-tight">{t}</h1>
      {sub && <p className="caption mt-1">{sub}</p>}
    </div>
  );

  return (
    <div className="flex flex-col gap-5 pb-6">
      {onCancel && step === 0 && (
        <button onClick={onCancel} className="hand self-start pt-3 text-[18px] text-[var(--ink-muted)] underline">
          ← back
        </button>
      )}
      {step > 0 && (
        <button onClick={() => setStep(step - 1)} className="hand self-start pt-3 text-[18px] text-[var(--ink-muted)] underline">
          ← back
        </button>
      )}

      {step === 0 && (
        <>
          {title(
            mode === 'first' ? "Who's training?" : 'Who are we adding?',
            mode === 'first'
              ? 'Atlas logs your workouts and your food. A few questions and you get a program to start with.'
              : 'Their own program, food log and targets. Train together and switch between you mid-session.',
          )}
          <TextInput label="name" value={name} onChange={setName} placeholder="Name" autoFocus />
          <Button disabled={!name.trim()} onClick={() => setStep(1)}>
            Next
          </Button>

          {mode === 'first' && profiles.length > 0 && (
            <SketchCard filter="rough2" className="px-4 py-4">
              <span className="hand text-[22px]">already in atlas?</span>
              <p className="caption mt-1">Tap your name to use this phone as you.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {profiles.map((p) => (
                  <Chip
                    key={p.id}
                    on={false}
                    color={colorOf(p)}
                    onClick={() => {
                      storeProfile(p.id);
                      onDone(p.id);
                    }}
                  >
                    I'm {p.name}
                  </Chip>
                ))}
              </div>
            </SketchCard>
          )}
          {mode === 'first' && (
            <SketchCard filter="rough2" className="px-4 py-4">
              <span className="hand text-[22px]">joining someone?</span>
              <p className="caption mt-1">
                Type their household code (Settings, sync between phones). Their people appear above, then tap your name.
              </p>
              <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-3">
                <TextInput label="household code" value={code} onChange={(v) => setCode(v.trim())} placeholder="household code" />
                <Button
                  disabled={!validHousehold(code)}
                  onClick={() => {
                    setHousehold(code);
                    void startSyncIfLinked();
                  }}
                >
                  Link
                </Button>
              </div>
            </SketchCard>
          )}
        </>
      )}

      {step === 1 && (
        <>
          {title(`What's the goal, ${name.trim()}?`)}
          <div className="flex flex-wrap gap-2">
            {(Object.keys(GOAL_LABEL) as Goal[]).map((g) => (
              <Chip key={g} on={answers.goal === g} onClick={() => setAnswers({ ...answers, goal: g })}>
                {GOAL_LABEL[g]}
              </Chip>
            ))}
          </div>
          <div>
            <span className="hand text-[22px]">days a week</span>
            <div className="mt-1 flex flex-wrap gap-2">
              {[2, 3, 4, 5, 6].map((d) => (
                <Chip key={d} on={answers.days === d} onClick={() => setAnswers({ ...answers, days: d })}>
                  {d}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <span className="hand text-[22px]">experience</span>
            <div className="mt-1 flex flex-wrap gap-2">
              {(['beginner', 'intermediate', 'advanced'] as Level[]).map((l) => (
                <Chip key={l} on={answers.level === l} onClick={() => setAnswers({ ...answers, level: l })}>
                  {l}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <span className="hand text-[22px]">where</span>
            <div className="mt-1 flex flex-wrap gap-2">
              {([
                ['gym', 'a full gym'],
                ['dumbbells', 'dumbbells / home'],
                ['park', 'a park / bars only'],
              ] as [Setting, string][]).map(([s, l]) => (
                <Chip key={s} on={answers.setting === s} onClick={() => setAnswers({ ...answers, setting: s })}>
                  {l}
                </Chip>
              ))}
            </div>
          </div>
          <Button
            onClick={() => {
              setPkgId(recommend(answers)[0]?.id ?? null);
              setStep(2);
            }}
          >
            See programs
          </Button>
        </>
      )}

      {step === 2 && (
        <>
          {title('Pick a program', 'Recommended from your answers. You can change days, exercises, sets and reps any time.')}
          {recs.map((p, i) => (
            <button key={p.id} onClick={() => setPkgId(p.id)} className="text-left" aria-pressed={pkgId === p.id}>
              <SketchCard filter="rough2" className="px-4 py-3" stroke={pkgId === p.id ? 'var(--accent)' : undefined}>
                {i === 0 && <span className="annot text-[var(--accent)]">best fit</span>}
                <span className="hand block text-[24px] leading-tight">
                  {pkgId === p.id ? '✓ ' : ''}
                  {p.name}
                </span>
                <p className="text-[14px] leading-snug">{p.tagline}</p>
                <p className="tnum caption mt-1">
                  {p.days.length} days/week · ~{p.minutes} min · {p.level}
                </p>
              </SketchCard>
            </button>
          ))}
          <button onClick={() => setPkgId(null)} className="hand self-start text-[18px] underline" aria-pressed={pkgId === null}>
            {pkgId === null ? '✓ ' : ''}decide later (browse every package from train)
          </button>
          <Button onClick={() => setStep(3)}>Next</Button>
        </>
      )}

      {step === 3 && (
        <>
          {title('Bodyweight & food targets', 'Bodyweight scales the challenge fairly and sets a starting point for food.')}
          <NumberField label="bodyweight" unit="kg" value={kg} onChange={setKg} optional />
          <SketchCard filter="rough2" className="px-4 py-4">
            <span className="annot">starting targets</span>
            <p className="tnum mt-1 text-[18px] font-semibold">
              {targets.kcal.toLocaleString()} kcal · protein {targets.protein.min}–{targets.protein.max} g · fat{' '}
              {targets.fat.min}–{targets.fat.max} g
            </p>
            <p className="caption mt-1">
              A rough estimate from bodyweight and goal, {weight ? '' : 'using 70 kg until you add yours, '}not advice.
              Change them on the food screen whenever you like.
            </p>
          </SketchCard>
          <Button disabled={busy} onClick={() => void finish()}>
            {mode === 'first' ? "Let's go" : `Add ${name.trim()}`}
          </Button>
        </>
      )}
    </div>
  );
}
