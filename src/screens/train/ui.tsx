import type { ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { SketchBorder } from '../../components/Sketch';
import { colorOf, getProfiles, type ProfileDef } from '../../db/profiles';

/** Shared bits for the train screens, all in the sketchbook style. */

export const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString();

export function Chip({
  on,
  onClick,
  children,
  color,
  label,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  color?: string;
  label?: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      aria-label={label}
      className="relative px-3 py-2 text-[14px] font-semibold"
      style={
        on
          ? { background: color ?? 'var(--btn-fill)', color: 'var(--btn-text)', borderRadius: 999 }
          : { color: 'var(--ink)' }
      }
    >
      {!on && <SketchBorder radius={999} strokeWidth={1.8} stroke={color ?? 'var(--rule)'} />}
      <span className="relative">{children}</span>
    </button>
  );
}

/** − value + in one row, for sets, reps, rest. */
export function Stepper({
  label,
  value,
  onMinus,
  onPlus,
}: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="annot">{label}</span>
      <div className="flex items-center gap-2">
        <button aria-label={`less ${label}`} className="hand h-10 w-10 text-[24px]" onClick={onMinus}>
          −
        </button>
        <span className="tnum min-w-[64px] text-center text-[17px] font-semibold">{value}</span>
        <button aria-label={`more ${label}`} className="hand h-10 w-10 text-[24px]" onClick={onPlus}>
          +
        </button>
      </div>
    </div>
  );
}

export function TextInput({
  value,
  onChange,
  placeholder,
  label,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label: string;
  autoFocus?: boolean;
}) {
  return (
    <div className="relative flex h-[52px] items-center bg-[var(--paper)] px-4 [--field-stroke:var(--ink)] focus-within:[--field-stroke:var(--accent)]">
      <SketchBorder filter="rough2" radius={4} strokeWidth={2.2} stroke="var(--field-stroke)" />
      <input
        aria-label={label}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="relative w-full bg-transparent text-[16px] font-medium outline-none placeholder:text-[var(--ink-faint)]"
      />
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="tnum text-[28px] leading-none font-semibold">{value}</p>
      <span className="annot">{label}</span>
    </div>
  );
}

/** A plain SVG line chart in the app's pencil style. */
export function LineChart({
  series,
  labels,
}: {
  series: { color: string; pts: (number | null)[] }[];
  labels?: string[];
}) {
  const all = series.flatMap((s) => s.pts.filter((p): p is number => p !== null));
  const n = Math.max(1, ...series.map((s) => s.pts.length));
  if (all.length === 0) return <p className="caption">Nothing to plot yet.</p>;
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const W = 300;
  const H = 110;
  const x = (i: number) => (n === 1 ? W / 2 : 8 + (i * (W - 16)) / (n - 1));
  const y = (v: number) => H - 10 - ((v - lo) / span) * (H - 24);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="chart">
        <line x1="0" y1={H - 4} x2={W} y2={H - 4} stroke="var(--rule)" strokeWidth="1.5" strokeDasharray="4 4" />
        {series.map((s, si) => {
          const pts = s.pts
            .map((p, i) => (p === null ? null : `${x(i)},${y(p)}`))
            .filter((p): p is string => p !== null);
          return (
            <g key={si} filter="url(#roughSoft)">
              <polyline points={pts.join(' ')} fill="none" stroke={s.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {s.pts.map((p, i) => (p === null ? null : <circle key={i} cx={x(i)} cy={y(p)} r="3.2" fill={s.color} />))}
            </g>
          );
        })}
      </svg>
      <div className="tnum caption flex justify-between">
        <span>{labels?.[0] ?? ''}</span>
        <span>
          {fmt(lo)} to {fmt(hi)}
        </span>
        <span>{labels && labels.length > 1 ? labels[labels.length - 1] : ''}</span>
      </div>
    </div>
  );
}

/** Everyone who trains on this phone or in the linked household, live. */
export function useProfiles(): ProfileDef[] {
  return useLiveQuery(getProfiles, [], [] as ProfileDef[]);
}

export function nameOf(profiles: ProfileDef[], id: string): string {
  return profiles.find((p) => p.id === id)?.name ?? id;
}

export function colorFor(profiles: ProfileDef[], id: string): string {
  return colorOf(profiles.find((p) => p.id === id));
}

/** Pick who is training / logging. Hidden when there's only one person. */
export function WhoPicker({
  profiles,
  active,
  onPick,
  label = 'logging for',
}: {
  profiles: ProfileDef[];
  active: string;
  onPick: (p: string) => void;
  label?: string;
}) {
  if (profiles.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="annot">{label}</span>
      {profiles.map((p) => (
        <Chip key={p.id} on={p.id === active} color={colorOf(p)} onClick={() => p.id !== active && onPick(p.id)}>
          {p.name}
        </Chip>
      ))}
    </div>
  );
}
