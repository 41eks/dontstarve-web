// Scaffold from prefabs/icebox_coffin_bat_fx.lua.
import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { ICEBOX_CONFIG } from './generated/icebox.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { SpawnPrefab } from './SpawnPrefab';

const CONFIG = ICEBOX_CONFIG.openFx.icebox_coffin;
const VARIATIONS = [CONFIG.clips.bat1, CONFIG.clips.bat2, CONFIG.clips.bat3] as const;
export const ICEBOX_COFFIN_BAT_FX_ID = CONFIG.prefab;
/** The nameless entity PlayBatFX makes. */
export const ICEBOX_COFFIN_BAT_ID = 'icebox_coffin_bat';

class IceBoxCoffinBatInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
}

/** The networked proxy, which carries the variation to the entity that is drawn. */
class IceBoxCoffinBatFxInstance extends PrefabInstance {
  /** net_tinybyte "icebox_coffin_bat_fx.variation". */
  variation = 0;
}

/** easing.lua outQuad(t, b, c, d). */
const outQuad = (t: number, b: number, c: number, d: number) => -c * (t / d) * (t / d - 2) + b;

/** Lua 9-14: `local function DoFlutterSound`. */
function DoFlutterSound(inst: IceBoxCoffinBatInstance, intensity: number): void {
  // Lua 10
  inst.SoundEmitter.PlaySound(CONFIG.sound, undefined, outQuad(intensity, 0, 1, 1));
  // Lua 11-13
  if (intensity > 0.12) {
    inst.DoTaskInTime((5 + Math.floor(Math.random() * 2)) * FRAMES, () => DoFlutterSound(inst, intensity - 0.12));
  }
}

/** Lua 16-42: `local function PlayBatFX`; the CreateEntity() in it is batfn. */
function PlayBatFX(proxy: IceBoxCoffinBatFxInstance): void {
  // Lua 17
  if (proxy.variation > 0) {
    // Lua 18-28: CreateEntity and SetFromProxy
    const inst = SpawnPrefab(ICEBOX_COFFIN_BAT_ID, proxy.position) as IceBoxCoffinBatInstance | undefined;
    if (inst === undefined) {
      return;
    }
    // Lua 32
    inst.AnimState.PlayAnimation(VARIATIONS[proxy.variation - 1].name);
    // Lua 35
    DoFlutterSound(inst, 1);
  }
}

/** Lua 18-40: the entity PlayBatFX creates, up to what depends on its proxy. */
function batfn(): IceBoxCoffinBatInstance {
  const inst = new IceBoxCoffinBatInstance(
    ICEBOX_COFFIN_BAT_ID,
    new SpriteState({ name: VARIATIONS[0].name, billboard: true }),
  );
  const playback = new AnimPlayback(new Map(Object.entries(CONFIG.clipSeconds)), event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 21: SetCanSleep(false) is the definition's alwaysActive.
  // Lua 22
  inst.persists = false;
  // Lua 26
  inst.AddSoundEmitter();
  // Lua 30-31: the bank and build are iceBoxCoffinBatFxPrefabs' below.
  // Lua 33: SetFinalOffset(1)
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);
  // Lua 37-38
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 40
  inst.ListenForEvent('animover', () => inst.remove());
  return inst;
}

/** Lua 44-70: `local function fn`. */
function fn(): IceBoxCoffinBatFxInstance {
  // Lua 45-48
  const inst = new IceBoxCoffinBatFxInstance(
    ICEBOX_COFFIN_BAT_FX_ID,
    new SpriteState({ name: VARIATIONS[0].name, none: true, billboard: true }),
  );
  // Lua 50, 52
  inst.addTag('FX');
  // Lua 54-57
  inst.DoTaskInTime(0, () => PlayBatFX(inst));
  // Not ported (Lua 59-63): single simulation.

  // Lua 65-67
  inst.variation = 1 + Math.floor(Math.random() * VARIATIONS.length);
  inst.DoTaskInTime(1, () => inst.remove());
  inst.persists = false;
  // Lua 69
  return inst;
}

/** Lua 72: Prefab("icebox_coffin_bat_fx", fn, assets), and the entity it creates. */
export function iceBoxCoffinBatFxPrefabs(): Record<string, PrefabEntityDefinition<PrefabInstance>> {
  // The proxy draws nothing; its assets load the bats' art with the ice box.
  const assets = { animationArchive: CONFIG.archive, buildArchives: [CONFIG.buildArchive], bank: CONFIG.bank };
  return {
    [ICEBOX_COFFIN_BAT_FX_ID]: { fn, assets, targetable: false, alwaysActive: true, loadsWithDependents: true },
    [ICEBOX_COFFIN_BAT_ID]: { fn: batfn, assets, targetable: false, alwaysActive: true },
  };
}
