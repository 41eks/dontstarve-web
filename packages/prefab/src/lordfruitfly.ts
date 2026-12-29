import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { WorldContentKey, type ReadonlySignal } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainEntity } from '../../behaviours/src/types';
import { FruitFlyBrain } from '../../brains/src/fruitflybrain';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { KnownLocations } from '../../componets/src/knownlocations';
import { Leader } from '../../componets/src/leader';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { SanityAura } from '../../componets/src/sanityaura';
import { FruitFlyStateGraph } from '../../stategraphs/src/SGfruitfly';
import { addComponent } from './components';
import { PLANT_DEFS, type FarmPlantDef, type FarmPlantId } from './farm_plants';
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
import { LORDFRUITFLY_CONFIG as CONFIG } from './generated/lordfruitfly.schema';
import type * as Lua from './generated/lordfruitfly.schema';
import type { EntityQuery, PrefabEntityDefinition, PrefabInstance } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { ReadonlyVector3 } from './transform';
import { weighted_random_choice } from './util';
import { SEED_WEIGHTS } from './veggies';

export const LORDFRUITFLY_ID = CONFIG.prefab;
export const FRUITFLY_ID = CONFIG.minionPrefab;

/** TheWorld as fn, minifn, SGfruitfly.lua and fruitflybrain.lua reach it. */
export type LordFruitFlyWorld = FruitFlyWorld &
  Required<Pick<FruitFlyWorld, 'spawnPrefab'>> & {
    /** The lord's loot depends on whether a friendlyfruitfly lives, from its constructor on. */
    TheSim: Pick<EntityQuery, 'FindFirstEntityWithTag'>;
  };

/** What OnLoad reads. No save has it: OnSave returns its table, which entityscript.lua takes for entity references. */
export interface FruitFlySaveData {
  hascausedhavoc?: boolean;
}

/** Lua 188-192 and 293-297, and frozen.zip for the frozen states' swap_frozen symbol. */
export const LORDFRUITFLY_ART = {
  animationArchive: CONFIG.lord.archives[0],
  buildArchives: [CONFIG.lord.archives[1], 'frozen.zip'],
  bank: CONFIG.bank,
};
export const FRUITFLY_ART = {
  animationArchive: CONFIG.minion.archives[0],
  buildArchives: [CONFIG.minion.archives[1], 'frozen.zip'],
  bank: CONFIG.bank,
};

/** fn's inst. */
export class LordFruitFlyInstance extends FruitFlyEntity {
  declare readonly components: FruitFlyEntity['components'] & {
    leader: Leader;
    knownlocations: KnownLocations;
    follower?: undefined;
  };
  declare brain: FruitFlyBrain | undefined;
  /** sounds, Lua 4-14. */
  readonly sounds: FruitFlySounds = CONFIG.lord.sounds;
  season!: ReadonlySignal<{ readonly season: string }>;
  TheWorld!: LordFruitFlyWorld;
  declare NumFruitFliesToSpawn: () => number;
  IsTargetedByOther!: (self: unknown, target: unknown) => boolean;
}

/** minifn's inst. */
export class FruitFlyInstance extends FruitFlyEntity {
  declare readonly components: FruitFlyEntity['components'] & {
    follower: Follower<PrefabInstance>;
    leader?: undefined;
    knownlocations?: undefined;
  };
  declare brain: FruitFlyBrain | undefined;
  /** minionsounds, Lua 16-26. */
  readonly sounds: FruitFlySounds = CONFIG.minion.sounds;
  CanTargetAndAttack!: () => boolean;
}

// Lua 39-49: TheWorld.state.season is the inst's here.
const pickseed = luaFunction('pickseed', (inst: LordFruitFlyInstance): string => {
  const { season } = inst.season.value;
  const weights: Record<string, number> = {};
  for (const [k, seed_weight] of Object.entries(SEED_WEIGHTS)) {
    const def = PLANT_DEFS[`farm_plant_${k}` as FarmPlantId] as FarmPlantDef | undefined;
    weights[k] =
      seed_weight * (def?.goodSeasons[season as keyof FarmPlantDef['goodSeasons']] ? CONFIG.seedSeasonMod : 1);
  }
  return `${weighted_random_choice(weights)}_seeds`;
});

// Lua 51-54
SetSharedLootTable(CONFIG.lord.lootTable.name, CONFIG.lord.lootTable.entries);

// Lua 97-101
const OnLoad: Lua.OnLoad = luaFunction('OnLoad', (inst, data): void => {
  if (data) {
    inst.hascausedhavoc = data.hascausedhavoc;
  }
});

// Lua 109-119
const LordLootSetupFunction: Lua.LordLootSetupFunction = luaFunction(
  'LordLootSetupFunction',
  (lootdropper: LootDropper): void => {
    const inst = lootdropper.inst as unknown as LordFruitFlyInstance;
    lootdropper.ClearChanceLoot();
    if (!inst.TheWorld.TheSim.FindFirstEntityWithTag('friendlyfruitfly')) {
      lootdropper.AddChanceLoot(...CONFIG.fruit);
    } else {
      for (const chance of CONFIG.seedChances) {
        lootdropper.AddChanceLoot(pickseed(inst), chance);
      }
    }
  },
);

// Lua 121-126
const KeepTargetFn: Lua.KeepTargetFn = luaFunction('KeepTargetFn', (inst, target): boolean => {
  const p1 = inst.components.knownlocations.GetLocation('home')!;
  const p2 = target.getPosition();
  const maxdist = dstUnitsToWorld(CONFIG.deaggroDistance.lord);
  return inst.components.combat.CanTarget(target) && (p1.x - p2.x) ** 2 + (p1.z - p2.z) ** 2 < maxdist * maxdist;
});

// Lua 128-129
const RETARGET_MUSTTAGS = ['player'];
const RETARGET_CANTTAGS = ['playerghost'];
/** FindEntity(inst, range, CanTarget, RETARGET_MUSTTAGS, RETARGET_CANTTAGS). */
const findPlayer = (inst: FruitFlyEntity, range: number) =>
  inst.world.findEntity(
    inst,
    dstUnitsToWorld(range),
    guy => inst.components.combat.CanTarget(guy as unknown as CombatInst),
    RETARGET_MUSTTAGS,
    RETARGET_CANTTAGS,
  ) as CombatInst | undefined;

// Lua 130-133
const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst): CombatInst | undefined =>
  !inst.planttarget && !inst.soiltarget ? findPlayer(inst, CONFIG.targetRange.lord) : undefined,
);

// Lua 135-143
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst, data): void => {
  const attacker = data?.attacker;
  if (attacker === undefined) {
    return;
  }
  inst.planttarget = undefined;
  inst.soiltarget = undefined;
  inst.components.combat.SetTarget(attacker);
});

// Lua 145-147: TheWorld is the inst's world here.
const OnDead = luaFunction('OnDead', (world: LordFruitFlyWorld): void => {
  world.worldEvents.emit('ms_lordfruitflykilled', undefined);
});

// Lua 149-152
const RememberKnownLocation: Lua.RememberKnownLocation = luaFunction('RememberKnownLocation', (inst): void => {
  const { x, z } = inst.getPosition();
  inst.components.knownlocations.RememberLocation('home', new Vector3(x, dstUnitsToWorld(CONFIG.homeHeight), z), true);
});

// Lua 154-160
const ShouldSleep = luaFunction('ShouldSleep', (): boolean => false);
const ShouldWake = luaFunction('ShouldWake', (): boolean => true);

// Lua 162-171
const NumFruitFliesToSpawn: Lua.NumFruitFliesToSpawn = luaFunction('NumFruitFliesToSpawn', (inst): number => {
  const numFruitFlies = CONFIG.fruitFlyAmount;
  const numFollowers = inst.components.leader.CountFollowers();

  let num = Math.min(numFollowers + numFruitFlies / 2, numFruitFlies); // only spawn half the fruit flies per buzz
  num = Math.log(num) / 0.4 + 1; // 0.4 is approx log(1.5)
  // RoundToNearest(num, 1)
  num = Math.floor(num + 0.5);

  return num - numFollowers;
});

// Lua 173-183
const IsTargetedByOther: Lua.IsTargetedByOther = luaFunction('IsTargetedByOther', (inst, self, target): boolean => {
  if ((inst as unknown) !== self && (target === inst.planttarget || target === inst.soiltarget)) {
    return true;
  }
  for (const follower of inst.components.leader.followers as Set<
    PrefabInstance & { planttarget?: BrainEntity; soiltarget?: BrainEntity }
  >) {
    if ((follower as unknown) !== self && (target === follower.planttarget || target === follower.soiltarget)) {
      return true;
    }
  }
  return false;
});

/** Lua 197-270: fn on the master sim, in its order. */
function fn(
  world: LordFruitFlyWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): LordFruitFlyInstance {
  const { lord } = CONFIG;
  const inst = common(sprite => new LordFruitFlyInstance(LORDFRUITFLY_ID, sprite), world, position);
  // Lua 200
  inst.AddDynamicShadow().SetSize(1 * 2, 0.375 * 2);
  inst.TheWorld = world;
  inst.season = world.getWatchWorldContent(WorldContentKey.Season, stop => inst.onRemove(stop));

  // Lua 200. Not ported: DynamicShadow:SetSize(1 * 2, 0.375 * 2).
  // Lua 202-205: the sounds are the class's; SetBuild is the definition's.
  PlayInitialAnimation(inst, sprites);

  // Lua 207
  inst.setScale(lord.scale);

  // Lua 74, by common(inst)
  inst.addTag('plantcreature');

  // Lua 209-213
  inst.addTag('lordfruitfly');
  inst.addTag('fruitfly');
  inst.addTag('hostile');
  inst.addTag('epic');
  inst.addTag('smallepic');

  // Not ported (Lua 221): override_combat_fx_size, which sizes the electrocute FX.

  // Lua 227. The graph and the brain (Lua 223-225) follow the components they read, which Lua looks up later.
  common_server(inst, world);

  // Lua 229
  addComponent(inst, 'leader', Leader);

  // Lua 231-237
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.hitSymbol;
  combat.SetAttackPeriod(lord.combat.attackPeriod);
  combat.SetDefaultDamage(lord.combat.damage);
  combat.SetRange(dstUnitsToWorld(lord.combat.range));
  combat.SetRetargetFunction(lord.combat.retargetPeriod, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => KeepTargetFn(inst, target));

  // Lua 239-241
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(lord.health);
  health.fire_damage_scale = CONFIG.fireDamageScale;

  // Lua 243-244
  addComponent(inst, 'knownlocations', KnownLocations);
  inst.DoTaskInTime(0, RememberKnownLocation);

  // Lua 246-249
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetChanceLootTable(lord.lootTable.name);
  lootdropper.SetLootSetupFn(LordLootSetupFunction);
  LordLootSetupFunction(lootdropper);

  // Lua 251-252
  inst.components.sleeper.SetSleepTest(() => ShouldSleep());
  inst.components.sleeper.SetWakeTest(() => ShouldWake());

  // Lua 254-255
  addComponent(inst, 'sanityaura', SanityAura).aura = lord.sanityAura;

  // Lua 257-258: divide by scale for accurate walkspeed
  inst.components.locomotor.walkspeed = dstUnitsToWorld(lord.walkspeed);

  // Lua 260-261
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data as Parameters<Lua.OnAttacked>[1]));
  inst.ListenForEvent('death', () => OnDead(world));

  // Lua 263-264
  inst.NumFruitFliesToSpawn = () => NumFruitFliesToSpawn(inst);
  inst.IsTargetedByOther = (self, target) => IsTargetedByOther(inst, self, target);

  // Lua 266. Not ported (Lua 267): OnSave, whose returned table never reaches the save (see FruitFlySaveData).
  inst.OnLoad = data => OnLoad(inst, data as FruitFlySaveData | undefined);

  // Lua 223-225
  inst.SetStateGraph(entity => FruitFlyStateGraph(entity));
  inst.sg.mem.burn_on_electrocute = true;
  inst.SetBrain(entity => new FruitFlyBrain(entity));

  BindFruitFlyLifecycle(inst);
  return inst;
}

// Lua 272-274
const CanTargetAndAttack: Lua.CanTargetAndAttack = luaFunction(
  'CanTargetAndAttack',
  (inst): boolean => inst.components.follower.GetLeader() === undefined && inst.hascausedhavoc === true,
);

// Lua 276-278
const ShouldKeepTarget: Lua.ShouldKeepTarget = luaFunction(
  'ShouldKeepTarget',
  (inst, target): boolean =>
    inst.CanTargetAndAttack() &&
    inst.IsNear(target as unknown as BrainEntity, dstUnitsToWorld(CONFIG.deaggroDistance.minion)),
);

// Lua 280-282
const MiniRetargetFn: Lua.MiniRetargetFn = luaFunction('MiniRetargetFn', (inst): CombatInst | undefined =>
  inst.CanTargetAndAttack() ? findPlayer(inst, CONFIG.targetRange.minion) : undefined,
);

// Lua 284-288
const MiniOnAttacked: Lua.MiniOnAttacked = luaFunction('MiniOnAttacked', (inst, data): void => {
  if (inst.CanTargetAndAttack()) {
    OnAttacked(inst, data);
  }
});

// Lua 290-293
const LootSetupFunction: Lua.LootSetupFunction = luaFunction('LootSetupFunction', (lootdropper): void => {
  lootdropper.ClearChanceLoot();
  lootdropper.AddChanceLoot(...CONFIG.minion.loot);
});

/** Lua 301-367: minifn on the master sim, in its order. */
function minifn(
  world: LordFruitFlyWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): FruitFlyInstance {
  const { minion } = CONFIG;
  const inst = common(sprite => new FruitFlyInstance(FRUITFLY_ID, sprite), world, position);
  // Lua 304
  inst.AddDynamicShadow().SetSize(1 * 0.5, 0.375 * 0.5);

  // Lua 304. Not ported: DynamicShadow:SetSize(1 * 0.5, 0.375 * 0.5).
  // Lua 306-309: the sounds are the class's; SetBuild is the definition's.
  PlayInitialAnimation(inst, sprites);

  // Lua 311
  inst.setScale(minion.scale);

  // Lua 74, by common(inst)
  inst.addTag('plantcreature');

  // Lua 313-314
  inst.addTag('fruitfly');
  inst.addTag('hostile');

  // Not ported (Lua 322-323): override_combat_fx_size and override_combat_fx_height, which size the electrocute FX.

  // Lua 325-327
  common_server(inst, world);
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));

  // Lua 329-336
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.hitSymbol;
  combat.battlecryenabled = minion.battlecry;
  combat.SetAttackPeriod(minion.combat.attackPeriod);
  combat.SetDefaultDamage(minion.combat.damage);
  combat.SetRange(dstUnitsToWorld(minion.combat.range));
  combat.SetRetargetFunction(minion.combat.retargetPeriod, () => MiniRetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => ShouldKeepTarget(inst, target));

  // Lua 338-340
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(minion.health);
  health.fire_damage_scale = CONFIG.fireDamageScale;

  // Lua 342-343
  inst.components.sleeper.SetSleepTest(() => ShouldSleep());
  inst.components.sleeper.SetWakeTest(() => ShouldWake());

  // Lua 345-347
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetLootSetupFn(LootSetupFunction);
  LootSetupFunction(lootdropper);

  // Lua 349-350
  addComponent(inst, 'sanityaura', SanityAura).aura = minion.sanityAura;

  // Lua 352-353: divide by scale for accurate walkspeed
  inst.components.locomotor.walkspeed = dstUnitsToWorld(minion.walkspeed);

  // Lua 361, before the brain that calls it.
  inst.CanTargetAndAttack = () => CanTargetAndAttack(inst);

  // Lua 355-357
  inst.SetBrain(entity => new FruitFlyBrain(entity));
  inst.SetStateGraph(entity => FruitFlyStateGraph(entity));
  inst.sg.mem.burn_on_electrocute = true;

  // Lua 359
  inst.ListenForEvent('attacked', (_, data) => MiniOnAttacked(inst, data as Parameters<Lua.MiniOnAttacked>[1]));

  // Lua 363. Not ported (Lua 364): OnSave, as for the lord.
  inst.OnLoad = data => OnLoad(inst, data as FruitFlySaveData | undefined);

  BindFruitFlyLifecycle(inst);
  return inst;
}

const DEFINITION = {
  ...FRUITFLY_DEFINITION,
  // It lands from 20 units up.
  physics: { ...FRUITFLY_DEFINITION.physics, followHeight: true },
};

/** Prefab("lordfruitfly", fn, assets, prefabs) and Prefab("fruitfly", minifn, miniassets), Lua 567-568. */
export function lordFruitFlyPrefabs(
  world: LordFruitFlyWorld,
): Record<typeof LORDFRUITFLY_ID, PrefabEntityDefinition<LordFruitFlyInstance>> &
  Record<typeof FRUITFLY_ID, PrefabEntityDefinition<FruitFlyInstance>> {
  return {
    [LORDFRUITFLY_ID]: {
      ...DEFINITION,
      fn: (position, sprites) => fn(world, position, sprites),
      assets: LORDFRUITFLY_ART,
    },
    [FRUITFLY_ID]: {
      ...DEFINITION,
      fn: (position, sprites) => minifn(world, position, sprites),
      assets: FRUITFLY_ART,
    },
  };
}

export const lordFruitFlyRegistration = {
  create: lordFruitFlyPrefabs,
  families: { lordFruitFlies: definePrefabIds([LORDFRUITFLY_ID, FRUITFLY_ID], true) },
};
