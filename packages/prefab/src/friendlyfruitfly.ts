import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FriendlyFruitFlyBrain } from '../../brains/src/friendlyfruitflybrain';
import { Combat } from '../../componets/src/combat';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { LootDropper } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { SanityAura } from '../../componets/src/sanityaura';
import { DefaultSleepTest, DefaultWakeTest } from '../../componets/src/sleeper';
import { FruitFlyStateGraph } from '../../stategraphs/src/SGfruitfly';
import { addComponent } from './components';
import {
  BindFruitFlyLifecycle,
  common,
  common_server,
  FRUITFLY_DEFINITION,
  FruitFlyEntity,
  PlayInitialAnimation,
  type FruitFlySounds,
  type FruitFlyWorld,
} from './fruitfly_common';
import { FRIENDLYFRUITFLY_CONFIG as CONFIG } from './generated/friendlyfruitfly.schema';
import type * as Lua from './generated/friendlyfruitfly.schema';
import type { PrefabInstance, PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeInventoryFloatable } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';

/** prefabs/fruitfly.lua friendlyfruitfly. lordfruitfly.ts has its lordfruitfly and fruitfly, fruitflyfruit.ts its leader. */
export const FRIENDLYFRUITFLY_ID = CONFIG.prefab;

/** TheWorld as friendlyfn, SGfruitfly.lua and friendlyfruitflybrain.lua reach it. */
export type FriendlyFruitFlyWorld = FruitFlyWorld;

/** Lua 396-400, and frozen.zip for the frozen states' swap_frozen symbol. */
export const FRIENDLYFRUITFLY_ART = {
  animationArchive: CONFIG.archives[0],
  buildArchives: [CONFIG.archives[1], 'frozen.zip'],
  bank: CONFIG.bank,
};

/** friendlyfn's inst. */
export class FriendlyFruitFlyInstance extends FruitFlyEntity {
  declare readonly components: FruitFlyEntity['components'] & { follower: Follower<PrefabInstance> };
  declare brain: FriendlyFruitFlyBrain | undefined;
  /** friendlysounds, Lua 26-35. */
  readonly sounds: FruitFlySounds = CONFIG.sounds;
}

type SleepTestArgs = [inst: FriendlyFruitFlyInstance, cycle: Parameters<typeof DefaultSleepTest>[1]];

// Lua 369-370
const WAKE_TO_FOLLOW_DISTANCE = dstUnitsToWorld(CONFIG.sleeper.wakeToFollowDistance);
const SLEEP_NEAR_LEADER_DISTANCE = dstUnitsToWorld(CONFIG.sleeper.sleepNearLeaderDistance);

// Lua 372-375. `cycle` is TheWorld.state's phase, which the sleeper passes its tests.
const FriendlyShouldWakeUp = luaFunction(
  'FriendlyShouldWakeUp',
  (...[inst, cycle]: SleepTestArgs): boolean =>
    DefaultWakeTest(inst, cycle) || !inst.components.follower.IsNearLeader(WAKE_TO_FOLLOW_DISTANCE),
);

// Lua 377-380
const FriendlyShouldSleep = luaFunction(
  'FriendlyShouldSleep',
  (...[inst, cycle]: SleepTestArgs): boolean =>
    DefaultSleepTest(inst, cycle) && inst.components.follower.IsNearLeader(SLEEP_NEAR_LEADER_DISTANCE),
);

// Lua 382-384
const FriendlyShouldKeepTarget: Lua.FriendlyShouldKeepTarget = luaFunction(
  'FriendlyShouldKeepTarget',
  (): boolean => false,
);

// Lua 386-388
const OnStopFollowing: Lua.OnStopFollowing = luaFunction('OnStopFollowing', (inst): void => {
  inst.removeTag('companion');
});

// Lua 390-394
const OnStartFollowing: Lua.OnStartFollowing = luaFunction('OnStartFollowing', (inst): void => {
  // Getting leader directly special case.
  if (inst.components.follower.leader!.hasTag('fruitflyfruit')) {
    inst.addTag('companion');
  }
});

/** Lua 402-463: friendlyfn on the master sim, in its order. */
function friendlyfn(
  world: FriendlyFruitFlyWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): FriendlyFruitFlyInstance {
  const inst = common(sprite => new FriendlyFruitFlyInstance(FRIENDLYFRUITFLY_ID, sprite), world, position);
  // Lua 405
  inst.AddDynamicShadow().SetSize(1 * 0.75, 0.375 * 0.75);

  // Lua 405. Not ported: DynamicShadow:SetSize(1 * 0.75, 0.375 * 0.75).

  // Lua 407-410: the sounds are the class's; SetBuild is the definition's.
  PlayInitialAnimation(inst, sprites);

  // Lua 412
  inst.setScale(CONFIG.scale);

  // Lua 414-416: the icon is the definition's.
  inst.minimap.SetPriority(CONFIG.minimap.priority);

  // Lua 74, by common(inst)
  inst.addTag('plantcreature');

  // Lua 418-419
  inst.addTag('friendlyfruitfly');
  inst.addTag('cattoyairborne');

  // Lua 421
  MakeInventoryFloatable(inst, CONFIG.floaterSize);

  // Not ported (Lua 429-430): override_combat_fx_size and override_combat_fx_height, which size the electrocute FX.

  // Lua 432
  common_server(inst, world);

  // Lua 434-436
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));
  inst.ListenForEvent('stopfollowing', () => OnStopFollowing(inst));
  inst.ListenForEvent('startfollowing', () => OnStartFollowing(inst));

  // Lua 438-442
  const health = addComponent(inst, 'health', Health);
  health.fire_damage_scale = CONFIG.fireDamageScale;
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.hitSymbol;
  combat.SetKeepTargetFunction(() => FriendlyShouldKeepTarget());

  // Lua 444-446
  const { sleeper } = inst.components;
  const { base, variance } = CONFIG.sleeper.testPeriod;
  sleeper.testperiod = base + (inst.random() * 2 - 1) * variance;
  sleeper.SetSleepTest((_, cycle) => FriendlyShouldSleep(inst, cycle));
  sleeper.SetWakeTest((_, cycle) => FriendlyShouldWakeUp(inst, cycle));

  // Lua 448
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);

  // Lua 450-451
  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  // Lua 453-455
  inst.SetBrain(entity => new FriendlyFruitFlyBrain(entity));
  inst.SetStateGraph(entity => FruitFlyStateGraph(entity));
  inst.sg.mem.burn_on_electrocute = true;

  BindFruitFlyLifecycle(inst);
  return inst;
}

/** Prefab("friendlyfruitfly", friendlyfn, friendlyassets). */
export function friendlyFruitFlyPrefabs(
  world: FriendlyFruitFlyWorld,
): Record<typeof FRIENDLYFRUITFLY_ID, PrefabEntityDefinition<FriendlyFruitFlyInstance>> {
  return {
    [FRIENDLYFRUITFLY_ID]: {
      fn: (position, sprites) => friendlyfn(world, position, sprites),
      assets: FRIENDLYFRUITFLY_ART,
      minimapIcon: CONFIG.minimap.icon,
      ...FRUITFLY_DEFINITION,
    },
  };
}

export const friendlyFruitFlyRegistration = {
  create: friendlyFruitFlyPrefabs,
  families: { friendlyFruitFlies: definePrefabIds([FRIENDLYFRUITFLY_ID], true) },
};
