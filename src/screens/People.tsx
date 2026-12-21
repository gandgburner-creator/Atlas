import { useState, useSyncExternalStore } from 'react';
import { Button } from '../components/Button';
import { SketchBorder, SketchCard } from '../components/Sketch';
import {
  getHousehold,
  getOwner,
  getSyncDetail,
  getSyncStatus,
  onSyncStatus,
  setHousehold,
  startSyncIfLinked,
  validHousehold,
} from '../db/duo';
import { colorOf, updateProfile } from '../db/profiles';
import { useNav } from '../nav';
import { TextInput, useProfiles } from './train/ui';

const STATUS_TEXT = {
  off: 'Not linked: this phone only.',
  connecting: 'Connecting… everything is saved here either way.',
  synced: 'Linked and up to date.',
  error: "Can't reach the shared store right now. Everything is saved on this phone and will send when it can.",
} as const;

export function SyncCard() {
  const status = useSyncExternalStore(onSyncStatus, getSyncStatus);
  const [code, setCode] = useState('');
  const linked = getHousehold();
  const { detail, lastOk } = getSyncDetail();
  return (
    <SketchCard filter="rough2" className="px-5 pt-4 pb-4">
      <span className="hand text-[24px]">sync between phones</span>
      <p className="caption mt-1">{STATUS_TEXT[status]}</p>
      <p className="caption mt-1">
        Shares people, programs, workouts and the challenge with every phone using the same code. Food, sleep and the
        rest stay on each phone.
      </p>
      {linked && (
        <>
          <p className="caption mt-1">
            Code on this phone: <span className="tnum font-semibold break-all">{linked}</span>. It must match the other
            phone exactly.
          </p>
          {detail && <p className="caption mt-1 text-[var(--accent)]">Reason: {detail}</p>}
          {lastOk > 0 && <p className="caption mt-1">Last in sync {new Date(lastOk).toLocaleTimeString()}.</p>}
          <button onClick={() => void startSyncIfLinked()} className="hand mt-2 mr-4 text-[17px] underline">
            sync now
          </button>
        </>
      )}
      {linked ? (
        <button
          onClick={() => {
            setHousehold(null);
            void startSyncIfLinked();
          }}
          className="hand mt-2 text-[17px] text-[var(--ink-muted)] underline"
        >
          unlink this phone (keeps all your data)
        </button>
      ) : (
        <>
          <p className="caption mt-1">
            Type the same household code on each phone: 12+ letters or numbers, like a password.
          </p>
          <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-3">
            <div className="relative flex h-[52px] items-center bg-[var(--paper)] px-3 [--field-stroke:var(--ink)] focus-within:[--field-stroke:var(--accent)]">
              <SketchBorder filter="rough2" radius={4} strokeWidth={2} stroke="var(--field-stroke)" />
              <input
                aria-label="household code"
                value={code}
                onChange={(e) => setCode(e.target.value.trim())}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="household code"
                className="relative w-full bg-transparent text-[16px] font-medium outline-none placeholder:text-[var(--ink-faint)]"
              />
            </div>
            <Button
              disabled={!validHousehold(code)}
              onClick={() => {
                setHousehold(code);
                setCode('');
                void startSyncIfLinked();
              }}
            >
              Link
            </Button>
          </div>
        </>
      )}
    </SketchCard>
  );
}

/** Everyone who trains here: rename, and add someone new. Nobody is ever deleted, so no one's log is. */
export function PeopleCard() {
  const nav = useNav();
  const profiles = useProfiles();
  const owner = getOwner();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  return (
    <SketchCard className="px-5 pt-4 pb-4">
      <span className="hand text-[26px]">people</span>
      <p className="caption mt-0.5">
        Everyone who trains with this phone or the linked household. Each has their own program, food log, targets and
        bodyweight.
      </p>
      <div className="mt-2 flex flex-col">
        {profiles.map((p) => (
          <div key={p.id} className="border-b-[1.5px] border-dashed border-[var(--rule)] py-2.5 last:border-0">
            {editing === p.id ? (
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <TextInput label="name" value={name} onChange={setName} autoFocus />
                </div>
                <Button
                  className="px-4"
                  disabled={!name.trim()}
                  onClick={() => {
                    void updateProfile(p.id, { name: name.trim() });
                    setEditing(null);
                  }}
                >
                  Save
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span className="block h-3 w-3 rounded-full" style={{ background: colorOf(p) }} />
                  <span className="hand text-[22px]">{p.name}</span>
                  {p.id === owner && <span className="annot">this phone</span>}
                </span>
                <span className="flex items-center gap-3">
                  <button
                    onClick={() => void updateProfile(p.id, { color: (p.color + 1) % 4 })}
                    className="hand text-[17px] text-[var(--ink-muted)] underline"
                  >
                    colour
                  </button>
                  <button
                    onClick={() => {
                      setName(p.name);
                      setEditing(p.id);
                    }}
                    className="hand text-[17px] underline"
                  >
                    rename
                  </button>
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
      <Button variant="secondary" className="mt-3 w-full" onClick={() => nav.push({ name: 'add-person' })}>
        Add a person
      </Button>
    </SketchCard>
  );
}
