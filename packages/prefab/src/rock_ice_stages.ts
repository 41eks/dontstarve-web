/** What rock_ice.lua, rock_ice_temperature.lua and sharkboi_ice_hazard.lua share: their stages and the ice's two effects. */
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import { ROCK_ICE_CONFIG as CONFIG } from './generated/rock_ice.schema';
import { createArchiveEntity, PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { SpawnPrefab } from './SpawnPrefab';

/** STAGES[i].name. */
export type RockIceStage = (typeof CONFIG.stageOrder)[number];
/** SetStage's source: how the ice changes. Without one it jumps to the stage. */
export type RockIceStageSource = 'melt' | 'work' | 'grow';

/** One entry of the STAGES table. */
export interface RockIceStageData {
  readonly name: RockIceStage;
  /** The clip of the boulder, the puddle and the splash. */
  readonly animation: string;
  readonly showrock: boolean;
  /** Negative: the stage cannot be mined. */
  readonly work: number;
  readonly isdriedup?: boolean;
  readonly icecount?: number;
}

export const STAGES: readonly RockIceStageData[] = CONFIG.stageOrder.map(name => ({ name, ...CONFIG.stages[name] }));

/** STAGES[index] with Lua's index from 1; undefined outside the table. */
export const stageAt = (index: number): RockIceStageData | undefined => STAGES[index - 1];

/** STAGE_INDICES: each stage's index from 1. */
export const STAGE_INDICES = Object.fromEntries(STAGES.map(({ name }, index) => [name, index + 1])) as Readonly<
  Record<RockIceStage, number>
>;

/** DRYUP_CANT_FLAGS. */
export const DRYUP_CANT_FLAGS: readonly string[] = ['locomotor', 'FX'];

const PUDDLE = CONFIG.puddle;
const SPLASH = CONFIG.splash;
const SHOWN = readonlySignal(createSignal(true));
/** LAYER_BACKGROUND, sort order 3. */
const BACKGROUND_MESH_ORDER = -0.5;

/** ice_puddle.lua fn, and `inst._puddle.entity:SetParent(inst.entity)`: it moves, sleeps and is removed with the ice. */
export function spawnIcePuddle(inst: PrefabInstance, sprites: SpriteResources): PrefabInstance {
  const { instance: puddle, display } = createArchiveEntity(
    PUDDLE.prefab,
    sprites.archive({ animationArchive: PUDDLE.archive, buildArchives: [PUDDLE.archive], bank: PUDDLE.bank }),
    { name: PUDDLE.clips[PUDDLE.initialClip].name, billboard: true },
    PUDDLE.prefab,
    fx => {
      for (const tag of PUDDLE.tags) {
        fx.addTag(tag);
      }
      fx.persists = PUDDLE.persists;
      fx.AnimState.PlayAnimation(PUDDLE.clips[PUDDLE.initialClip].name);
      fx.sprite.setLayer('background');
      fx.sprite.setMeshOrder(BACKGROUND_MESH_ORDER);
    },
    inst.status,
  );
  puddle.entityParent = inst;
  inst.AddChild(puddle);
  inst.sprite.attachFx(PUDDLE.prefab, {
    sprite: puddle.sprite,
    display,
    active: SHOWN,
    background: true,
    sortLayer: 0,
  });
  inst.onRemove(() => inst.sprite.detachFx(PUDDLE.prefab));
  return puddle;
}

/** SpawnPrefab("ice_splash") at the ice, playing a stage's clip in place of its own. */
export function spawnIceSplash(inst: PrefabInstance, animation: string): void {
  const fx = SpawnPrefab(SPLASH.prefab, inst.getPosition());
  // AnimState:PlayAnimation(animation); ice_splash.lua: animover removes it.
  fx?.sprite.playOnce(animation, () => fx.remove());
}

/** ice_splash.lua: a one-shot that removes itself; SetCanSleep(false) keeps it awake. */
export const iceSplashPrefab: PrefabEntityDefinition<PrefabInstance> = {
  fn: () => {
    const inst = new PrefabInstance(
      SPLASH.prefab,
      new SpriteState({ name: SPLASH.clips[SPLASH.initialClip].name, billboard: true }),
    );
    for (const tag of SPLASH.tags) {
      inst.addTag(tag);
    }
    inst.persists = SPLASH.persists;
    inst.sprite.playOnce(SPLASH.clips[SPLASH.initialClip].name, () => inst.remove());
    return inst;
  },
  assets: { animationArchive: SPLASH.archive, buildArchives: [SPLASH.archive], bank: SPLASH.bank },
  targetable: false,
  alwaysActive: true,
  loadsWithDependents: true,
};
