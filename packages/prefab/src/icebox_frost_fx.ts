// Scaffold from prefabs/icebox_crystal_fx.lua. icebox_advent_fx.lua, icebox_kitchen_fx.lua, icebox_porcelain_fx.lua and
// icebox_victorian_frost_fx.lua are the same file with their own skin's bank and archive.
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { ICEBOX_CONFIG } from './generated/icebox.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';

type FrostFxConfig = (typeof ICEBOX_CONFIG.frostFx)[keyof typeof ICEBOX_CONFIG.frostFx];

/** The inst an ice box skin's frost_fx makes. */
export class IceBoxFrostFxInstance extends PrefabInstance {
  _killtask?: EntityTask;
  /** Lua 43: inst.Kill, set in fn. */
  declare Kill: () => void;
  readonly config: FrostFxConfig;

  constructor(config: FrostFxConfig) {
    super(config.prefab, new SpriteState({ name: config.clips.pre.name, billboard: true }));
    this.config = config;
  }
}

/** Lua 8-11: `local function OnKillTask`. */
function OnKillTask(inst: IceBoxFrostFxInstance): void {
  // Lua 9-10
  inst.AnimState.PlayAnimation(inst.config.clips.pst.name);
  inst._killtask = inst.DoTaskInTime(inst.AnimState.GetCurrentAnimationLength() + 2 * FRAMES, () => inst.remove());
}

/** Lua 13-17: `local function Kill`. */
function Kill(inst: IceBoxFrostFxInstance): void {
  // Lua 14-16
  if (inst._killtask === undefined) {
    inst._killtask = inst.DoTaskInTime(
      inst.AnimState.GetCurrentAnimationLength() - inst.AnimState.GetCurrentAnimationTime(),
      () => OnKillTask(inst),
    );
  }
}

/** Lua 19-46: `local function fn`. */
function fn(config: FrostFxConfig, sprites: SpriteResources): IceBoxFrostFxInstance {
  // Lua 20-24
  const inst = new IceBoxFrostFxInstance(config);
  const playback = new AnimPlayback(new Map(Object.entries(config.clipSeconds)), event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());

  // Lua 26-27: the bank and build are iceBoxFrostFxPrefabs' below; the spawner overrides symbols of the build.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  // Lua 28
  inst.AnimState.PlayAnimation(config.clips.pre.name);
  // Lua 29: SetFinalOffset(1)
  inst.sprite.setDepthOffset(config.finalOffset > 0);

  // Lua 31
  for (const tag of config.tags) {
    inst.addTag(tag);
  }
  // Not ported (Lua 33-37): single simulation.

  // Lua 39: PushAnimation("loop") leaves out the loop argument; the clip plays until Kill, so it loops.
  inst.AnimState.PushAnimation(config.clips.loop.name, true);

  // Lua 41
  inst.persists = false;

  // Lua 43
  inst.Kill = () => Kill(inst);

  // Lua 45
  return inst;
}

/** Lua 48: Prefab("icebox_crystal_fx", fn, assets), and the other skins'. */
export function iceBoxFrostFxPrefabs(): Record<string, PrefabEntityDefinition<PrefabInstance>> {
  return Object.fromEntries(
    Object.values(ICEBOX_CONFIG.frostFx).map(config => [
      config.prefab,
      {
        fn: (_position, sprites) => fn(config, sprites),
        assets: { animationArchive: config.archive, buildArchives: [ICEBOX_CONFIG.archive], bank: config.bank },
        targetable: false,
        loadsWithDependents: true,
      } satisfies PrefabEntityDefinition<IceBoxFrostFxInstance>,
    ]),
  );
}
