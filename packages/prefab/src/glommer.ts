import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { createRenderEffect, GetTime, untrack, WorldContentKey, type WorldPhase } from '@dontstarve-web/signals';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { GlommerBrain } from '../../brains/src/glommerbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Floater } from '../../componets/src/floater';
import { Follower } from '../../componets/src/follower';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { PeriodicSpawner } from '../../componets/src/periodicspawner';
import { SanityAura } from '../../componets/src/sanityaura';
import { DefaultSleepTest, DefaultWakeTest, Sleeper } from '../../componets/src/sleeper';
import { GlommerStateGraph, type GlommerGraph } from '../../stategraphs/src/SGglommer';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { GLOMMER_CONFIG as CONFIG } from './generated/glommer.schema';
import type * as Lua from './generated/glommer.schema';
import type { GlommerSaveData } from './generated/saveData';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { instLootSpawner } from './groundPrefab';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { EntityPersistData } from './saveRecord';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeGhostPhysics,
  MakeHauntablePanic,
  MakeInventoryFloatable,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/** prefabs/glommer.lua. glommercorpse (Lua 12) is not ported. */
export const GLOMMER_ID = CONFIG.prefab;

/** TheWorld as glommer.lua, SGglommer.lua and glommerbrain.lua reach it. */
export type GlommerWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'isCave'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'spawnGroundItem'>> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter'>;
    /** Map:IsPassableAtPoint(x, 0, z, allow_water): pathcaps.allowocean lets it cross the ocean. */
    isPassableAtPoint(position: Vector3, allowWater?: boolean): boolean;
  };

/** Lua 1-5, and frozen.zip for the frozen states' swap_frozen symbol (SGglommer.lua:146). */
export const GLOMMER_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.build, 'frozen.zip'],
  bank: CONFIG.bank,
};

/** Lua 142-143: the longest periodicspawner delay to the next glommerfuel, which bounds a saved one. */
export const GLOMMER_FUEL_MAX_SECONDS = CONFIG.periodicspawner.basetime + CONFIG.periodicspawner.randtime;

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** fn's inst. */
export class GlommerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    floater: Floater;
    inspectable: Inspectable;
    follower: Follower<PrefabInstance>;
    health: Health;
    combat: Combat;
    knownlocations: KnownLocations;
    lootdropper: LootDropper;
    sleeper: Sleeper;
    sanityaura: SanityAura;
    locomotor: LocoMotor;
    periodicspawner: PeriodicSpawner<ItemEntity>;
    freezable: Freezable;
    hauntable: Hauntable;
  };
  declare sg: GlommerGraph;
  declare brain: GlommerBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: import('./dynamicShadow').DynamicShadow;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** health.lua's ErodeAway, which AddCorpseStates' corpse state also starts. */
  erosion!: ErodeAway;
  /** Lua 44, 50 and 55: set when its flower is gone, so it leaves the world. */
  ShouldLeaveWorld?: boolean;
  /** SGglommer.lua:24: the flap sound's periodic task. */
  FlapTask?: EntityTask;
  /** TheWorld.state's moon, for TheWorld.state.isfullmoon. */
  moon!: { readonly value: { readonly phase: string } };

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
    // Not ported (entityscript.lua 2157-2162): SetDeathLootLevel and the deathloothandler that stores a corpsing
    // creature's loot; neither is ported, so the loot always drops.
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with four facings (Lua 84).
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

type SleepTestArgs = [inst: GlommerInstance, cycle: WorldPhase];

// Lua 19-27
SetSharedLootTable(
  GLOMMER_ID,
  CONFIG.loot.map(({ prefab, chance }) => [prefab, chance] as const),
);

// Lua 29-30
const WAKE_TO_FOLLOW_DISTANCE = dstUnitsToWorld(CONFIG.sleeper.wakeToFollowDistance);
const SLEEP_NEAR_LEADER_DISTANCE = dstUnitsToWorld(CONFIG.sleeper.sleepNearLeaderDistance);

/** Lua 32-35. `cycle` is TheWorld.state's phase, which the sleeper passes its tests. */
export const ShouldWakeUp = luaFunction(
  'ShouldWakeUp',
  (...[inst, cycle]: SleepTestArgs): boolean =>
    DefaultWakeTest(inst, cycle) || !inst.components.follower.IsNearLeader(WAKE_TO_FOLLOW_DISTANCE),
);

/** Lua 37-41. */
export const ShouldSleep = luaFunction(
  'ShouldSleep',
  (...[inst, cycle]: SleepTestArgs): boolean =>
    DefaultSleepTest(inst, cycle) &&
    inst.components.follower.IsNearLeader(SLEEP_NEAR_LEADER_DISTANCE) &&
    inst.moon.value.phase !== 'full',
);

/** Lua 43-47. */
export const OnEntitySleep: Lua.OnEntitySleep = luaFunction('OnEntitySleep', inst => {
  if (inst.ShouldLeaveWorld) {
    inst.remove();
  }
});

/** Lua 49-51. */
export const OnSave = luaFunction('OnSave', (inst: GlommerInstance, data: EntityPersistData & GlommerSaveData) => {
  data.ShouldLeaveWorld = inst.ShouldLeaveWorld;
}) satisfies Lua.OnSave;

/** Lua 53-57. */
export const OnLoad = luaFunction('OnLoad', (inst: GlommerInstance, data: EntityPersistData & GlommerSaveData) => {
  if (data !== undefined) {
    inst.ShouldLeaveWorld = data.ShouldLeaveWorld;
  }
}) satisfies Lua.OnLoad;

/** Lua 59-61: periodicspawner's onspawn. */
export const OnSpawnFuel: Lua.OnSpawnFuel = luaFunction('OnSpawnFuel', (inst, fuel) => {
  inst.sg.goToState('goo', fuel);
});

/** Lua 63-65. */
export const OnStopFollowing: Lua.OnStopFollowing = luaFunction('OnStopFollowing', inst => {
  inst.removeTag('companion');
});

/** Lua 67-71. */
export const OnStartFollowing: Lua.OnStartFollowing = luaFunction('OnStartFollowing', inst => {
  if (inst.components.follower.leader!.hasTag('glommerflower')) {
    inst.addTag('companion');
  }
});

/**
 * periodicspawner.lua TrySpawn's SpawnPrefab(prefab) and Transform:SetPosition at the spawner (Lua 182-186), for the
 * ground item glommerfuel is.
 */
function SpawnFuel(inst: GlommerInstance, world: GlommerWorld, prefab: string | undefined): ItemEntity | undefined {
  if (prefab === undefined) {
    return undefined;
  }
  return world.spawnGroundItem({ ...GROUND_ITEM_DEFINITIONS[prefab], itemId: prefab, count: 1 }, inst.getPosition());
}

/** Lua 73-158: fn on the master sim, in its order. */
export const fn = luaFunction(
  'fn',
  (world: GlommerWorld, position: ReadonlyVector3, sprites: { readonly archives: unknown }): GlommerInstance => {
    // Lua 74-81: the transform is the instance's, the AnimState is made on first use.
    const inst = new GlommerInstance(GLOMMER_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
    inst.setPosition(position.x, 0, position.z);
    inst.BindWorld({
      getWatchWorldContent: world.getWatchWorldContent,
      fx: world.fx,
      isCave: world.isCave,
      spawnGroundItem: world.spawnGroundItem,
    });
    inst.moon = world.getWatchWorldContent(WorldContentKey.Moon, stop => inst.onRemove(stop));
    inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isPassableAtPoint });
    inst.AddSoundEmitter();
    // Lua 79, 83
    inst.AddDynamicShadow().SetSize(2, 0.75);
    // Lua 84: SetFourFaced is the class's setRotation.
    inst.setRotation(0);

    // Lua 86: MakeGhostPhysics is the definition's physics.

    // Lua 88-90: the icon is the definition's.
    inst.minimap.SetPriority(CONFIG.minimap.priority);
    inst.minimap.SetCanUseCache(CONFIG.minimap.canUseCache);

    // Lua 92-94: the bank and build are the definition's.
    inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
    inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
    inst.AnimState.BindPlayback(inst.animstate);
    inst.onRemove(() => inst.animstate.dispose());
    inst.AnimState.PlayAnimation(CONFIG.initialClip);

    // Lua 96-100
    inst.addTag('glommer');
    inst.addTag('flying');
    inst.addTag('lunar_aligned');
    inst.addTag('ignorewalkableplatformdrowning');
    inst.addTag('cattoyairborne');

    // Lua 102
    MakeInventoryFloatable(inst, CONFIG.floaterSize);

    // Not ported (Lua 110-111): maprevealable:SetIconPrefab("globalmapiconunderfog"); no maprevealable is ported.

    // Lua 113
    addComponent(inst, 'inspectable', Inspectable);

    // Lua 115-117
    addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));
    inst.ListenForEvent('stopfollowing', () => OnStopFollowing(inst));
    inst.ListenForEvent('startfollowing', () => OnStartFollowing(inst));

    // Lua 119-123. health.lua's default max health is 100: glommer never sets it.
    addComponent(inst, 'health', Health);
    addComponent(inst, 'combat', Combat);
    addComponent(inst, 'knownlocations', KnownLocations);
    addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst));
    inst.components.lootdropper.SetChanceLootTable(GLOMMER_ID);

    // Lua 125-130
    const sleeper = addComponent(
      inst,
      'sleeper',
      Sleeper,
      world.getWatchWorldContent,
      () => inst.random(),
      WORLD_SCALE,
    );
    sleeper.watchlight = CONFIG.sleeper.watchlight;
    sleeper.SetResistance(CONFIG.sleeper.resistance);
    const { base, variance } = CONFIG.sleeper.testPeriod;
    sleeper.testperiod = base + (inst.random() * 2 - 1) * variance;
    sleeper.SetSleepTest((_, cycle) => ShouldSleep(inst, cycle));
    sleeper.SetWakeTest((_, cycle) => ShouldWakeUp(inst, cycle));

    // Lua 132-133
    addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

    // Lua 135-137
    const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
      pathfinder: world.pathfinder,
      pathcaps: CONFIG.pathcaps,
    });
    locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);

    // Lua 139-144
    const periodicspawner = addComponent(inst, 'periodicspawner', PeriodicSpawner<ItemEntity>, prefab => {
      const ent = SpawnFuel(inst, world, prefab);
      return { spawned: true, ent };
    });
    periodicspawner.SetOnSpawnFn((_, fuel) => OnSpawnFuel(inst, fuel!));
    periodicspawner.prefab = CONFIG.periodicspawner.prefab;
    periodicspawner.basetime = CONFIG.periodicspawner.basetime;
    periodicspawner.randtime = CONFIG.periodicspawner.randtime;
    periodicspawner.Start();

    // Lua 146-147
    inst.SetBrain(entity => new GlommerBrain(entity));
    inst.SetStateGraph(entity => GlommerStateGraph(entity));

    // Lua 149
    MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);

    // Lua 151-153
    inst.OnSave = OnSave;
    inst.OnLoad = OnLoad;
    inst.OnEntitySleep = OnEntitySleep;

    // Lua 155
    MakeHauntablePanic(inst);

    BindGlommerLifecycle(inst);
    return inst;
  },
);

/** The engine's part: a dead glommer erodes away, and the clip clock stops while it sleeps with its tile. */
function BindGlommerLifecycle(inst: GlommerInstance): void {
  // health.lua SetVal: a dead creature that is not corpsing erodes away after two seconds.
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

/** Prefab("glommer", fn, assets, prefabs), Lua 160. */
export function glommerPrefabs(
  world: GlommerWorld,
): Record<typeof GLOMMER_ID, PrefabEntityDefinition<GlommerInstance>> {
  return {
    [GLOMMER_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: GLOMMER_ART,
      skins: CONFIG.skins,
      minimapIcon: CONFIG.minimap.icon,
      physics: {
        make: (inst, radius) => MakeGhostPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const glommerRegistration = {
  create: glommerPrefabs,
  families: { glommers: definePrefabIds([GLOMMER_ID], true) },
};
