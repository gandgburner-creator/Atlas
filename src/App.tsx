import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Icon, type IconName } from './components/Icon';
import { SketchDefs } from './components/Sketch';
import {
  autoPassRestDays,
  cleanupEmptySessions,
  getModuleFlags,
  getRamp,
  getTutorialSeen,
  setTutorialSeen,
} from './db/config';
import { ensureDuoSeed, getStoredProfile, startSyncIfLinked, storeProfile } from './db/duo';
import { seedFoodDatabase, seedFoodLibrary } from './db/foods';
import { ensureProfiles } from './db/profiles';
import type { Profile } from './domain/duo';
import { DEFAULT_MODULE_FLAGS, type ModuleFlags } from './domain/commitments';
import type { RampConfig } from './domain/ramp';
import { todayISO } from './domain/time';
import { NavProvider, useNav, type Tab } from './nav';
import { BodyScreen } from './screens/Body';
import { ExportScreen } from './screens/Export';
import { FoodScreen } from './screens/Food';
import { FoodEditorScreen } from './screens/FoodEditor';
import { PlateEditorScreen } from './screens/PlateEditor';
import { InBodyDetail, InBodyForm } from './screens/InBody';
import { Progress } from './screens/ProgressTab';
import { Projection } from './screens/Projection';
import { Settings } from './screens/Settings';
import { Today as SleepToday } from './screens/Today';
import { TodayTab } from './screens/TodayTab';
import { TrainScreen } from './screens/Train';
import { Tutorial } from './screens/Tutorial';
import { TrainingHistory } from './screens/TrainingHistory';
import { TrainingLog } from './screens/TrainingLog';
import { TrainingSession } from './screens/TrainingSession';
import { Welcome } from './screens/Welcome';
import { WorkScreen } from './screens/Work';
import { PushHeader } from './components/Chrome';
import { colorOf } from './db/profiles';
import { useProfiles } from './screens/train/ui';

/**
 * Keeps "today" honest across a midnight rollover — the app is likely to be
 * left open overnight on a phone and resumed in the morning, when the date
 * has changed but the React tree hasn't.
 */
function useToday(): string {
  const [date, setDate] = useState(todayISO);

  useEffect(() => {
    const check = () => setDate(todayISO());
    const id = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  return date;
}

interface TabDef {
  id: Tab;
  icon: IconName;
  label: string;
  /** Which module flag gates this tab out of the bottom nav. Always shown
   * when absent — today/body/food/progress are the fixed four. */
  module?: keyof ModuleFlags;
}

const TABS: TabDef[] = [
  { id: 'today', icon: 'home', label: 'today' },
  { id: 'train', icon: 'lift', label: 'train' },
  { id: 'food', icon: 'food', label: 'food' },
  { id: 'progress', icon: 'board', label: 'progress' },
  { id: 'work', icon: 'work', label: 'work', module: 'work' },
];

/** Whose app this is right now, shown on every tab. Hidden with only one person. */
function ProfileSwitch({ profile, onChange }: { profile: Profile; onChange: (p: Profile) => void }) {
  const profiles = useProfiles();
  if (profiles.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-1 pt-2" role="group" aria-label="profile">
      {profiles.map((p) => (
        <button
          key={p.id}
          onClick={() => onChange(p.id)}
          aria-pressed={p.id === profile}
          className="hand px-2.5 py-1 text-[17px]"
          style={{
            color: p.id === profile ? colorOf(p) : 'var(--ink-faint)',
            textDecoration: p.id === profile ? 'underline' : 'none',
          }}
        >
          {p.name}
        </button>
      ))}
    </div>
  );
}

function Shell({
  ramp,
  today,
  profile,
  onProfile,
  onRampChange,
  onReplayTutorial,
}: {
  ramp: RampConfig | null;
  profile: Profile;
  onProfile: (p: Profile) => void;
  today: string;
  onRampChange: (r: RampConfig) => void;
  onReplayTutorial: () => void;
}) {
  const nav = useNav();

  // Rest days of the old training log pass at the day boundary, as before.
  useEffect(() => {
    void autoPassRestDays(today);
  }, [today]);

  // Live so a flag flipped in Settings hides/shows tabs immediately.
  const moduleFlags = useLiveQuery(getModuleFlags, [], DEFAULT_MODULE_FLAGS);
  const visibleTabs = TABS.filter((t) => !t.module || moduleFlags[t.module]);

  // A tab switched off from under the user lands them back on Today.
  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === nav.tab)) nav.setTab('today');
  }, [visibleTabs, nav]);

  const pushed = nav.top;

  return (
    <div className="mx-auto flex min-h-dvh max-w-[390px] flex-col px-5">
      <main className="pt-safe flex-1 pb-8">
        {!pushed && <ProfileSwitch profile={profile} onChange={onProfile} />}
        {pushed ? (
          pushed.name === 'sleep' && ramp ? (
            <div>
              <PushHeader title="sleep" />
              <SleepToday ramp={ramp} today={today} onRampChange={onRampChange} />
            </div>
          ) : pushed.name === 'training-log' ? (
            <TrainingLog today={today} />
          ) : pushed.name === 'training-history' ? (
            <TrainingHistory />
          ) : pushed.name === 'training-session' ? (
            <TrainingSession id={pushed.id} />
          ) : pushed.name === 'inbody-form' ? (
            <InBodyForm today={today} />
          ) : pushed.name === 'inbody-detail' ? (
            <InBodyDetail id={pushed.id} />
          ) : pushed.name === 'projection' ? (
            <Projection today={today} />
          ) : pushed.name === 'export' ? (
            <ExportScreen today={today} />
          ) : pushed.name === 'food-editor' ? (
            <FoodEditorScreen id={pushed.id} />
          ) : pushed.name === 'plate-editor' ? (
            <PlateEditorScreen id={pushed.id} />
          ) : pushed.name === 'body' ? (
            <div>
              <PushHeader title="body" />
              <BodyScreen today={today} moduleFlags={moduleFlags} embedded />
            </div>
          ) : pushed.name === 'add-person' ? (
            <Welcome mode="add" today={today} onDone={() => nav.pop()} onCancel={() => nav.pop()} />
          ) : (
            <Settings
              ramp={ramp}
              today={today}
              onRampChange={onRampChange}
              onReplayTutorial={onReplayTutorial}
            />
          )
        ) : nav.tab === 'today' ? (
          <TodayTab today={today} profile={profile} ramp={ramp} onRampReady={onRampChange} />
        ) : nav.tab === 'train' ? (
          <TrainScreen today={today} profile={profile} />
        ) : nav.tab === 'food' ? (
          <FoodScreen today={today} profile={profile} />
        ) : nav.tab === 'work' ? (
          <WorkScreen today={today} />
        ) : (
          <Progress ramp={ramp} today={today} moduleFlags={moduleFlags} profile={profile} />
        )}
      </main>

      {/* Bottom nav: active modules only — hidden ones stay off until
          switched back on in settings, never deleted. */}
      {!pushed && (
        <nav className="pb-safe sticky bottom-0 flex bg-[var(--board)] pt-2">
          {visibleTabs.map((t) => {
            const on = nav.tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => nav.setTab(t.id)}
                aria-current={on ? 'page' : undefined}
                aria-label={t.label}
                className="flex flex-1 flex-col items-center gap-0.5 py-1.5"
                style={{ color: on ? 'var(--ink)' : 'var(--ink-faint)' }}
              >
                <Icon name={t.icon} size={23} strokeWidth={on ? 2.7 : 2.2} />
                <span className="hand text-[15px] leading-none">{t.label}</span>
                <svg width="26" height="5" viewBox="0 0 26 5" aria-hidden="true">
                  {on && (
                    <path
                      d="M2 3.2 Q9 1 14 2.6 T24 2.4"
                      stroke="var(--accent)"
                      strokeWidth="2.2"
                      fill="none"
                      strokeLinecap="round"
                    />
                  )}
                </svg>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  const [ramp, setRamp] = useState<RampConfig | null>(null);
  const [tutorialDone, setTutorialDone] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(getStoredProfile);
  const today = useToday();
  const profiles = useProfiles();

  function chooseProfile(p: Profile) {
    storeProfile(p);
    setProfile(p);
    void ensureDuoSeed();
  }

  useEffect(() => {
    // cleanupEmptySessions runs before anything renders, so it can never
    // race a session the user is actually in the middle of logging.
    Promise.all([
      getRamp(),
      getTutorialSeen(),
      seedFoodDatabase().then(seedFoodLibrary),
      cleanupEmptySessions(),
      ensureDuoSeed(),
      ensureProfiles(getStoredProfile()),
    ])
      .then(([r, seen]) => {
        setRamp(r ?? null);
        setTutorialDone(seen);
      })
      .finally(() => {
        setLoaded(true);
        void startSyncIfLinked();
      });
  }, []);

  if (!loaded) return null;

  async function finishTutorial() {
    await setTutorialSeen(true);
    setTutorialDone(true);
  }

  // A phone with nobody on it meets the welcome flow; a returning phone goes
  // straight in. The old intro only replays on request (Settings).
  const known = profile !== null && (profiles.length === 0 || profiles.some((p) => p.id === profile));
  const screen = !profile || !known ? (
    <Welcome mode="first" today={today} onDone={chooseProfile} />
  ) : !tutorialDone && ramp ? (
    <Tutorial onDone={finishTutorial} />
  ) : null;

  return (
    <NavProvider>
      <SketchDefs />
      {screen ? (
        <div className="mx-auto flex min-h-dvh max-w-[390px] flex-col px-5">
          <main className="pt-safe flex-1 pb-8">{screen}</main>
        </div>
      ) : (
        <Shell
          ramp={ramp}
          profile={profile as Profile}
          onProfile={chooseProfile}
          today={today}
          onRampChange={setRamp}
          onReplayTutorial={() => setTutorialDone(false)}
        />
      )}
    </NavProvider>
  );
}
