import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Combat } from '../../componets/src/combat';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import type { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LocoMotor } from '../../componets/src/locomotor';
import type { LootDropper, LootSpawn } from '../../componets/src/lootdropper';
import type { SanityAura } from '../../componets/src/sanityaura';
import { Sleeper } from '../../componets/src/sleeper';
import type { FruitFlyGraph } from '../../stategraphs/src/SGfruitfly';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { FRIENDLYFRUITFLY_CONFIG as CONFIG } from './generated/friendlyfruitfly.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEventPath } from './sound';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeGhostPhysics,
  MakeHauntablePanic,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import { weighted_seed_table } from './weed_defs';
import type { PrefabWorldContext } from './worldContext';

/** TheWorld as fruitfly.lua's flies, SGfruitfly.lua and their brains reach it. */
export type FruitFlyWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'fire' | 'isCave' | 'spawnPrefab'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player' | 'worldEvents'>> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    /** Map:IsPassableAtPoint(x, 0, z, allow_water): the fly crosses the ocean. */
    isPassableAtPoint(position: Vector3, allowWater?: boolean): boolean;
    spawnLoot: LootSpawn;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** A fly's `sounds` table. friendlysounds has no attack, spin or plant_attack: that fly never enters their states. */
export interface FruitFlySounds {
  readonly flap: SoundEventPath;
  readonly hurt: SoundEventPath;
  readonly die: SoundEventPath;
  readonly die_ground: SoundEventPath;
  readonly sleep: SoundEventPath;
  readonly buzz: SoundEventPath;
  readonly attack?: SoundEventPath;
  readonly spin?: SoundEventPath;
  readonly plant_attack?: SoundEventPath;
  /** commonstates.lua looks for a `hit` that none of them has. */
  readonly hit?: undefined;
}

/** What common() makes: the fields fruitfly.lua's flies keep, and the engine's AnimState clock their stategraph waits on. */
export abstract class FruitFlyEntity extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    sleeper: Sleeper;
    locomotor: LocoMotor;
    freezable: Freezable;
    hauntable: Hauntable;
    health: Health;
    combat: Combat;
    lootdropper: LootDropper;
    sanityaura: SanityAura;
  };
  declare sg: FruitFlyGraph;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  erosion!: ErodeAway;
  abstract readonly sounds: FruitFlySounds;
  /** findfarmplant.lua: the farm plant it is heading to. */
  planttarget?: BrainEntity;
  /** fruitflybrain.lua: the tilled soil it is heading to. */
  soiltarget?: BrainEntity;
  /** SGfruitfly.lua: it has ruined a plant or sown a weed. */
  hascausedhavoc?: boolean;
  /** Only the lordfruitfly has it. */
  NumFruitFliesToSpawn?: () => number;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot, called by commonstates.lua's death state.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with four facings (Lua 64).
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/** Lua 56-76: common. The physics (Lua 66) and the bank (Lua 68) are the definition's. */
export function common<Inst extends FruitFlyEntity>(
  create: (sprite: SpriteState) => Inst,
  world: FruitFlyWorld,
  position: ReadonlyVector3,
): Inst {
  const inst = create(new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
    isCave: world.isCave,
    spawnPrefab: world.spawnPrefab,
  });
  inst.world = {
    ...CreateBrainWorld(inst, { isPassableAtPoint: world.isPassableAtPoint }),
    weighted_seed_table,
    SpawnPrefab: (prefab, { x, y, z }) => world.spawnPrefab?.(prefab, inst.getPosition().clone().set(x, y, z)),
  };
  inst.AddSoundEmitter();
  // Lua 62: each fly sets its size.
  inst.AddDynamicShadow();
  inst.setRotation(0);

  // Lua 70-73
  inst.addTag('flying');
  inst.addTag('ignorewalkableplatformdrowning');
  inst.addTag('insect');
  inst.addTag('small');

  return inst;
}

/** AnimState:PlayAnimation(initialClip) of a fly's constructor. Its bank and build are the definition's. */
export function PlayInitialAnimation(inst: FruitFlyEntity, sprites: { readonly archives: unknown }): void {
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.initialClip);
}

/** Lua 78-95: common_server. */
export function common_server(inst: FruitFlyEntity, world: FruitFlyWorld): FruitFlyEntity {
  addComponent(inst, 'inspectable', Inspectable);

  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeper.resistance);

  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: CONFIG.pathcaps,
  });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);

  MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);
  const [burnable] = MakeMediumBurnableCharacter(inst, CONFIG.freezable.shatterSymbol);
  burnable.SetBurnTime(CONFIG.burnTime);

  MakeHauntablePanic(inst);

  return inst;
}

/** The engine's part of a fly: a dead one erodes away, and the clip clock stops while it sleeps with its tile. */
export function BindFruitFlyLifecycle(inst: FruitFlyEntity): void {
  // health.lua SetVal: a dead fly erodes away after two seconds.
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  inst.components.health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });
  inst.onRemove(() => inst.erosion.dispose());

  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
}

/** The body and the facing every fly's definition shares: Lua 64 and 66. */
export const FRUITFLY_DEFINITION = {
  physics: {
    make: (inst, radius) => MakeGhostPhysics(inst, CONFIG.physics.mass, radius),
    radius: CONFIG.physics.radius,
    followBody: true,
  },
  // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
  onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
} satisfies Pick<PrefabEntityDefinition<FruitFlyEntity>, 'physics' | 'onSpawned'>;
