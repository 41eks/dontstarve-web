import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack, WorldContentKey, type ReadonlySignal } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { LavaeBrain } from '../../brains/src/lavaebrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { EntityTracker } from '../../componets/src/entitytracker';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import type { GroupTargeter } from '../../componets/src/grouptargeter';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { Inspectable } from '../../componets/src/inspectable';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { COLLISION } from '../../componets/src/physicsState';
import { Timer } from '../../componets/src/timer';
import { LavaeStateGraph, type LavaeStateGraph as LavaeGraph } from '../../stategraphs/src/SGlavae';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { LAVAE_CONFIG as CONFIG } from './generated/lavae.schema';
import type * as Lua from './generated/lavae.schema';
import { LAVAE_MOVE_FX_ID, lavaeMoveFxPrefabs, type LavaeMoveFx } from './lavae_move_fx';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import { GetClosest } from './simutil';
import type { SoundEmitter } from './soundEmitter';
import { MakeHauntablePanic, MakeLargeFreezableCharacter } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/** prefabs/lavae.lua. lavae_pet (prefabs/lavae_pet.lua) shares only SGlavae and its art. */
export const LAVAE_ID = CONFIG.prefab;

/** TheWorld and SpawnPrefab as lavae.lua, SGlavae.lua and lavaebrain.lua reach them. */
export type LavaeWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'fire'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player' | 'worldEvents'>> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    /** Map:IsPassableAtPoint, for the brain. */
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    /** SpawnPrefab, for the trail. */
    spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 3-7, and frozen.zip for the frozen states' swap_frozen symbol. */
export const LAVAE_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.archive, 'frozen.zip'],
  bank: CONFIG.bank,
};

// Lua 14-30
SetSharedLootTable('lavae_lava', CONFIG.lootTables.lavae_lava);
SetSharedLootTable('lavae_frozen', CONFIG.lootTables.lavae_frozen);

/** The entitytracker's "mother": the dragonfly, whose grouptargeter chooses the lavae's targets. */
type Mother = PrefabInstance & {
  readonly components: PrefabInstance['components'] & { grouptargeter?: GroupTargeter<PrefabInstance> };
};

/** lavae.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class LavaeInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    health: Health;
    combat: Combat;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    locomotor: LocoMotor;
    homeseeker: HomeSeeker<PrefabInstance>;
    entitytracker: EntityTracker<PrefabInstance>;
    timer: Timer;
    hauntable: Hauntable;
    freezable: Freezable;
  };
  declare sg: LavaeGraph;
  declare brain: LavaeBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** TheWorld.state.snowlevel and wetness. */
  snowlevel!: ReadonlySignal<number>;
  wetness!: ReadonlySignal<number>;
  erosion!: ErodeAway;
  /** Without a mother it goes to a lava pond and leaves the world. */
  reset?: boolean;
  _ontargetdeath!: () => void;
  LockTargetFn!: Lua.LockTarget;
  /** SpawnPrefab("lavae_move_fx") at the point SGlavae.lua then sets. */
  SpawnMoveFx!: (position: ReadonlyVector3) => LavaeMoveFx;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; SGlavae's own death states drop the loot instead.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with six facings (Lua 96).
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 32-39
const OnCollide: Lua.OnCollide = luaFunction('OnCollide', (inst: LavaeInstance, other): void => {
  if (
    other !== undefined &&
    other.isValid() &&
    other.components.burnable !== undefined &&
    other.components.fueled === undefined
  ) {
    other.components.burnable.Ignite(true, inst);
  }
});

const GetMother = (inst: LavaeInstance) => inst.components.entitytracker.GetEntity('mother') as Mother | undefined;

// Lua 41-53
const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst: LavaeInstance): CombatInst | undefined => {
  const mother = GetMother(inst);
  if (mother === undefined) {
    //Shouldn't be in the world. Leave.
    inst.reset = true;
  } else if (!inst.components.combat.HasTarget() && mother.components.grouptargeter !== undefined) {
    return GetClosest(mother, mother.components.grouptargeter.GetTargets().keys());
  }
  return undefined;
});

// Lua 55-58
const KEEP_TARGET_DIST = dstUnitsToWorld(75);
const KeepTargetFn: Lua.KeepTargetFn = luaFunction('KeepTargetFn', (inst: LavaeInstance, target): boolean => {
  const mother = GetMother(inst);
  return mother !== undefined && mother.IsNear(target as PrefabInstance, KEEP_TARGET_DIST);
});

// Lua 60-62, called by dragonfly.lua OnLavaeSpawn.
const LockTarget: Lua.LockTarget = luaFunction('LockTarget', (inst: LavaeInstance, target): void => {
  inst.components.combat.SetTarget(target);
});

// Lua 64-71
const OnNewTarget: Lua.OnNewTarget = luaFunction('OnNewTarget', (inst: LavaeInstance, data): void => {
  if (data.oldtarget !== undefined) {
    inst.RemoveEventCallback('death', inst._ontargetdeath, data.oldtarget as PrefabInstance);
  }
  if (data.target !== undefined && data.target.hasTag('player')) {
    inst.ListenForEvent('death', inst._ontargetdeath, data.target as PrefabInstance);
  }
});

// Lua 73-77
const OnEntitySleep: Lua.OnEntitySleep = luaFunction('OnEntitySleep', (inst: LavaeInstance): void => {
  if (inst.reset) {
    inst.remove();
  }
});

// Lua 79-83
const OnTimerDone: Lua.OnTimerDone = luaFunction('OnTimerDone', (inst: LavaeInstance, data): void => {
  if (data.name === CONFIG.selfdestruct.name) {
    inst.components.health.Kill();
  }
});

/** Lua 85-181: fn on the master sim, in its order. */
function fn(world: LavaeWorld, position: ReadonlyVector3, sprites: { readonly archives: unknown }): LavaeInstance {
  const inst = new LavaeInstance(LAVAE_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
  });
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });
  inst.snowlevel = world.getWatchWorldContent(WorldContentKey.SnowLevel, stop => inst.onRemove(stop));
  inst.wetness = world.getWatchWorldContent(WorldContentKey.Wetness, stop => inst.onRemove(stop));
  inst.SpawnMoveFx = at => world.spawnPrefab(LAVAE_MOVE_FX_ID, at) as LavaeMoveFx;

  // Lua 88-96, 115-116. The physics (Lua 98-112) and the bank are the definition's.
  inst.AddSoundEmitter();
  // Lua 91, 95
  inst.AddDynamicShadow().SetSize(2, 1);
  inst.setRotation(0);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());

  // Lua 117
  inst.AnimState.PlayAnimation(CONFIG.initialClip);

  // Lua 119-122
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 124-128
  inst.light.set({ ...CONFIG.light, radius: dstUnitsToWorld(CONFIG.light.radius) });

  // Lua 136
  inst.physics.SetCollisionCallback(other => OnCollide(inst, other as PrefabInstance | undefined));

  // Lua 138-144
  const health = addComponent(inst, 'health', Health, undefined);
  const combat = addComponent(inst, 'combat', Combat);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  addComponent(inst, 'inspectable', Inspectable);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  addComponent(inst, 'homeseeker', HomeSeeker<PrefabInstance>);
  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);
  // Lua 145-146
  inst.SetStateGraph(entity => LavaeStateGraph(entity));
  inst.SetBrain(entity => new LavaeBrain(entity));

  // Lua 148-154
  inst._ontargetdeath = luaFunction('_ontargetdeath', (): void => {
    const new_target = GetMother(inst)?.components.grouptargeter?.SelectTarget();
    if (new_target !== undefined) {
      inst.components.combat.SetTarget(new_target);
    }
  });

  // Lua 156-157
  health.SetMaxHealth(CONFIG.health);
  health.fire_damage_scale = CONFIG.fireDamageScale;

  // Lua 159-163
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.attackRange), dstUnitsToWorld(CONFIG.combat.hitRange));
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetKeepTargetFunction((_, target) => target !== undefined && KeepTargetFn(inst, target));
  combat.SetRetargetFunction(CONFIG.combat.retargetPeriod, () => RetargetFn(inst));

  // Lua 165
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);

  // Lua 167-169
  addComponent(inst, 'timer', Timer).StartTimer(CONFIG.selfdestruct.name, CONFIG.selfdestruct.time);
  inst.ListenForEvent('timerdone', (_, data) => OnTimerDone(inst, data));

  // Lua 171
  inst.LockTargetFn = LockTarget;

  // Lua 173-174
  inst.ListenForEvent('newcombattarget', (_, data) => OnNewTarget(inst, data));
  inst.ListenForEvent('entitysleep', () => OnEntitySleep(inst));

  // Lua 176-178
  MakeHauntablePanic(inst);
  MakeLargeFreezableCharacter(inst);

  // health.lua SetVal: a dead lavae erodes away after two seconds.
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  health.SetDeathFade(() => {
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
  return inst;
}

/** Prefab("lavae", fn, assets, prefabs), Lua 183, and the trail it lists. */
export function lavaePrefabs(
  world: LavaeWorld,
): Record<typeof LAVAE_ID, PrefabEntityDefinition<LavaeInstance>> & ReturnType<typeof lavaeMoveFxPrefabs> {
  const { physics } = CONFIG;
  return {
    [LAVAE_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: LAVAE_ART,
      physics: {
        // Lua 98-112: MakeCharacterPhysics without COLLISION.GIANTS.
        make: ({ physics: phys }, radius, height) => {
          phys.SetMass(physics.mass);
          phys.SetFriction(physics.friction);
          phys.SetDamping(physics.damping);
          phys.SetCollisionGroup(COLLISION.CHARACTERS);
          phys.SetCollisionMask(
            COLLISION.WORLD,
            COLLISION.OBSTACLES,
            COLLISION.SMALLOBSTACLES,
            COLLISION.CHARACTERS,
            // COLLISION.GIANTS
          );
          phys.SetCapsule(radius, height!);
        },
        radius: physics.radius,
        height: physics.height,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
    ...lavaeMoveFxPrefabs(),
  };
}

export const lavaeRegistration = {
  create: lavaePrefabs,
  families: { lavaes: definePrefabIds([LAVAE_ID], true) },
};
