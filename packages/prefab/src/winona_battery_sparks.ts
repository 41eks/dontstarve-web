import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { animationLengths } from './animationTimings';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';

/** prefabs/winona_battery_sparks.lua: the sparks of a live wire that is hit or plugged in. */
export const WINONA_BATTERY_SPARKS_ID = 'winona_battery_sparks';
const ARCHIVE = 'sparks.zip';
const BANK = 'sparks';

/** Lua 7-38. SetBank / SetBuild (Lua 17-18) are the definition's assets. */
function fn(): PrefabInstance {
  // Lua 8-12
  const inst = new PrefabInstance(WINONA_BATTERY_SPARKS_ID, new SpriteState({ name: 'sparks_1', billboard: true }));
  const playback = new AnimPlayback(animationLengths(ARCHIVE), event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 14-15
  inst.addTag('FX');
  inst.addTag('NOCLICK');
  // Lua 19-21
  inst.AnimState.PlayAnimation('sparks_1');
  inst.AnimState.SetAddColour(1, 1, 0, 0);
  inst.sprite.setLightOverride(0.3);
  // Lua 29-32
  const rnd = Math.floor(Math.random() * 3) + 1;
  if (rnd > 1) {
    inst.AnimState.PlayAnimation(`sparks_${rnd}`);
  }
  // Lua 34-35
  inst.ListenForEvent('animover', inst => inst.remove());
  inst.persists = false;
  return inst;
}

/** inst.persists = false: no save holds them. */
export const winonaBatterySparksRegistration = {
  create: (): Record<typeof WINONA_BATTERY_SPARKS_ID, PrefabEntityDefinition<PrefabInstance>> => ({
    [WINONA_BATTERY_SPARKS_ID]: {
      fn,
      assets: { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: BANK },
      targetable: false,
      loadsWithDependents: true,
    },
  }),
  families: { winonaBatterySparks: definePrefabIds([], [WINONA_BATTERY_SPARKS_ID]) },
};
