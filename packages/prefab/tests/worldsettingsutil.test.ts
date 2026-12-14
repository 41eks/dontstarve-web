import { expect, it } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { ChildSpawner, type ChildSpawnerChild, type ChildSpawnerTimerName } from '../../componets/src/childspawner';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { addComponent } from '../src/components';
import { PrefabInstance } from '../src/prefabInstance';
import {
  WorldSettings_ChildSpawner_PreLoad,
  WorldSettings_ChildSpawner_RegenPeriod,
  WorldSettings_ChildSpawner_SpawnPeriod,
} from '../src/worldsettingsutil';

class Den extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    childspawner: ChildSpawner<Den, ChildSpawnerChild<Den>>;
    worldsettingstimer?: WorldSettingsTimer<ChildSpawnerTimerName>;
  };
}

function den() {
  const scheduler = new GameTimeScheduler();
  const inst = new Den('den', new SpriteState({ name: 'idle' }));
  inst.BindScheduler(scheduler);
  const spawner = addComponent(inst, 'childspawner', ChildSpawner<Den, ChildSpawnerChild<Den>>, scheduler);
  spawner.SetRegenPeriod(10, 0);
  spawner.SetSpawnPeriod(5, 0);
  spawner.SetMaxChildren(2);
  WorldSettings_ChildSpawner_SpawnPeriod(inst, 5, true);
  WorldSettings_ChildSpawner_RegenPeriod(inst, 10, true);
  return { scheduler, inst, spawner, timers: inst.components.worldsettingstimer! };
}

it('runs a full spawner on its world settings timers: no regen, and spawning paused until StartSpawning', () => {
  const { spawner, timers } = den();
  expect(spawner.useexternaltimer).toBe(true);
  expect(timers.ActiveTimerExists('ChildSpawner_SpawnPeriod')).toBe(true);
  expect(timers.ActiveTimerExists('ChildSpawner_RegenPeriod')).toBe(true);
  // Full, and not spawning: both timers wait paused.
  expect(timers.OnSave()?.timers).toMatchObject({
    ChildSpawner_SpawnPeriod: { paused: true },
    ChildSpawner_RegenPeriod: { paused: true },
  });

  // StartSpawning resumes the spawn timer and sets it due now (spawntimerset(inst, 0)).
  spawner.StartSpawning();
  expect(timers.OnSave()?.timers.ChildSpawner_SpawnPeriod).toMatchObject({ paused: false, timeleft: 0 });
  spawner.StopSpawning();
  expect(timers.OnSave()?.timers.ChildSpawner_SpawnPeriod).toMatchObject({ paused: true });
});

it('regenerates a child each regen period while short of the maximum, then pauses', () => {
  const { scheduler, spawner, timers } = den();
  spawner.childreninside = 0;
  spawner.StartRegen();
  expect(timers.OnSave()?.timers.ChildSpawner_RegenPeriod).toMatchObject({ paused: false });

  scheduler.advance(10);
  expect(spawner.childreninside).toBe(1);
  scheduler.advance(10);
  expect(spawner.childreninside).toBe(2);
  expect(timers.OnSave()?.timers.ChildSpawner_RegenPeriod).toMatchObject({ paused: true });
});

it('PreLoad turns an older record’s childspawner delays into fractions of the period maxima', () => {
  const data: Parameters<typeof WorldSettings_ChildSpawner_PreLoad>[1] = {
    childspawner: {
      childreninside: 1,
      childrenoutside: [],
      spawning: true,
      regening: false,
      timetonextspawn: 30,
      timetonextregen: 5,
    },
  };
  WorldSettings_ChildSpawner_PreLoad({}, data, 20, 10);
  expect(data.worldsettingstimer).toEqual({
    timers: {
      ChildSpawner_SpawnPeriod: { timeleft: 1, paused: true, initial_time: 0 },
      ChildSpawner_RegenPeriod: { timeleft: 0.5, paused: false, initial_time: 0 },
    },
  });
});
