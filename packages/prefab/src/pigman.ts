import { SpawnPrefab } from './SpawnPrefab';
import { Embarker } from '../../componets/src/embarker';
import { SanityAura } from '../../componets/src/sanityaura';
import { ItemEntity } from '@dontstarve-web/inventory';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { Vector3 } from 'three';
import { SpriteState } from '@dontstarve-web/display';
import {
  GetTime,
  createRenderEffect,
  untrack,
  WorldContentKey,
  type ReadonlySignal,
  type WorldPhase,
  type ClockState,
} from '@dontstarve-web/signals';
import type { BrainWorld } from '../../behaviours/src/types';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, SpringCombatMod } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import type { Propagator } from '../../componets/src/propagator';
import { Sleeper, DefaultSleepTest, DefaultWakeTest } from '../../componets/src/sleeper';
import { PigBrain } from '../../brains/src/pigbrain';
import { MoonBeastBrain } from '../../brains/src/moonbeastbrain';
import { PigStateGraph, type PigmanGraph } from '../../stategraphs/src/SGpig';
import { MoonpigStateGraph, type MoonpigGraph } from '../../stategraphs/src/SGmoonpig';
import { WerepigStateGraph, type WerepigGraph } from '../../stategraphs/src/SGwerepig';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { FindEntity } from '../../behaviours/src/simutil';
import { EntityTracker } from '../../componets/src/entitytracker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { luaFunction } from '../../componets/src/luaTrace';
import { SpawnFader } from '../../componets/src/spawnfader';
import { Inventory } from '../../componets/src/inventory';
import { Eater } from '../../componets/src/eater';
import type { SpriteResources } from '@dontstarve-web/display';
import { addComponent } from './components';
import type { GargoyleInstance } from './gargoyles';
import { PIGMAN_CONFIG as CONFIG } from './generated/pigman.schema';
import type * as Lua from './generated/pigman.schema';
import { MOONPIG_CONFIG } from './generated/moonpig.schema';
import type * as MoonLua from './generated/moonpig.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import {
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
  MakeCharacterPhysics,
  AddHauntableCustomReaction,
  MakeHauntablePanic,
  WORLD_SCALE,
} from './standardcomponents';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';
import type { FootstepWorld } from './worldtiledefs';
type PigmanWorld = Pick<PrefabWorldContext, 'physics'> &
  FootstepWorld & {
    isInLight?: (p: Vector3) => boolean;
    worldClock?: ReadonlySignal<ClockState>;
  };

import { WerePigBrain } from '../../brains/src/werepigbrain';
import { Named } from '../../componets/src/named';
import { Trader } from '../../componets/src/trader';
import { Follower } from '../../componets/src/follower';
import { WereBeast } from './components/werebeast';
import type { EaterFood } from '../../componets/src/eater';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]] as const),
);

export class PigmanInstance extends PrefabInstance {
  /** The creature as an equipped inst's onequip sees it: a slot of its AnimState for the item's art. */
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    named: Named;
    sanityaura: SanityAura;
    /** embarker, trader and werebeast are the pigman's, spawnfader and entitytracker the moonpig's. */
    embarker: Embarker;
    spawnfader: SpawnFader;
    entitytracker: EntityTracker<PrefabInstance>;
    trader: Trader;
    follower: Follower<PrefabInstance>;
    homeseeker?: import('../../componets/src/homeseeker').HomeSeeker<
      PrefabInstance & { components: { burnable?: Burnable } }
    >;
    werebeast?: WereBeast<PigmanInstance>;
    health: Health;
    combat: Combat;
    inventory: Inventory;
    locomotor: LocoMotor;
    knownlocations: KnownLocations;
    lootdropper: LootDropper;
    eater: Eater;
    sleeper: Sleeper;
    burnable: Burnable;
    propagator: Propagator;
    freezable: Freezable;
    hauntable: Hauntable;
  };
  declare sg: PigmanGraph | WerepigGraph | MoonpigGraph;

  declare brain: PigBrain | WerePigBrain | MoonBeastBrain | undefined;
  build: string = CONFIG.builds[0];
  _pigtokeninitialized?: boolean;
  _frankeninitialized?: boolean;
  franken?: boolean;
  declare SoundEmitter: SoundEmitter;
  nameoverride?: string;
  displaynamefn?: (inst: PigmanInstance) => string | undefined;
  erosion!: ErodeAway;
  cycle?: ReadonlySignal<WorldPhase>;
  brain_noveggie?: boolean;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  // conventions-allow instance-method: simulation clock for BrainInst.
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source.
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript death callback used by CommonStates.
  DropDeathLoot() {
    this.components.inventory.DropEverything();
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: default EntityScript death level.
  GetDeathLootLevel() {
    return 0;
  }
}
function CreateBrainWorld(cycle?: ReadonlySignal<WorldPhase>) {
  return {
    get isDay() {
      return cycle ? cycle.value === 'day' : true;
    },
  } satisfies BrainWorld;
}

// Lua 38-41
function GetPigToken(inst: PigmanInstance) {
  return inst.components.inventory.GetItems().find(item => item.prefab === CONFIG.token);
}
function CalcSanityAura(inst: PigmanInstance, observer: unknown) {
  return inst.components.werebeast!.IsInWereState()
    ? -CONFIG.tuning.SANITYAURA_LARGE
    : observer && inst.components.follower.GetLeader() === observer
      ? CONFIG.tuning.SANITYAURA_SMALL
      : 0;
}
function ShouldAcceptItem(inst: PigmanInstance, item: ItemEntity) {
  if (item.components.equippable?.equipslot === 'head') {
    return true;
  }
  if (inst.components.eater.CanEat(item)) {
    const foodtype = item.components.edible?.foodtype;
    if (foodtype === 'MEAT' || foodtype === 'HORRIBLE') {
      return (
        inst.components.follower.GetLeader() === undefined ||
        inst.components.follower.GetLoyaltyPercent() <= CONFIG.tuning.PIG_FULL_LOYALTY_PERCENT
      );
    }
    if (foodtype === 'VEGGIE' || foodtype === 'RAW') {
      const last_eat_time = inst.components.eater.TimeSinceLastEating();
      return (
        (last_eat_time === undefined || last_eat_time >= CONFIG.tuning.PIG_MIN_POOP_PERIOD) &&
        !inst.components.inventory.GetItems().some(i => i.prefab === item.prefab)
      );
    }
    return true;
  }
  return false;
}
// Lua 80-127
function OnGetItemFromPlayer(inst: PigmanInstance, giver: PrefabInstance, item: ItemEntity) {
  const { inventory, combat, follower, sleeper } = inst.components;
  if (item.components.edible) {
    const foodtype = item.components.edible.foodtype;
    if (
      (foodtype === 'MEAT' || foodtype === 'HORRIBLE') &&
      (inventory.GetItems().includes(item) ||
        (item.isRemoved &&
          inventory.GetItems().some(i => i.prefab === item.prefab && i.components.stackable.stacksize > 1)))
    ) {
      if (combat.TargetIs(giver)) {
        combat.SetTarget(undefined);
      } else if (
        giver.components.leader !== undefined &&
        !(inst.hasTag('guard') || giver.hasTag('monster') || giver.hasTag('merm'))
      ) {
        // Not ported (Lua 102): giver.components.minigame_participator; there are no minigames.
        giver.PushEvent('makefriend');
        giver.components.leader.AddFollower(inst);
        follower.AddLoyaltyTime(item.components.edible.GetHunger() * CONFIG.tuning.PIG_LOYALTY_PER_HUNGER);
        follower.maxfollowtime = giver.hasTag('polite')
          ? CONFIG.tuning.PIG_LOYALTY_MAXTIME + CONFIG.tuning.PIG_LOYALTY_POLITENESS_MAXTIME_BONUS
          : CONFIG.tuning.PIG_LOYALTY_MAXTIME;
      }
    }
    if (sleeper.IsAsleep()) {
      sleeper.WakeUp();
    }
  }
  if (item.components.equippable?.equipslot === 'head') {
    const current = inventory.GetEquippedItem('head');
    if (current) {
      inventory.DropItem(current);
    }
    inventory.Equip(item);
    inst.sprite.showLayer('hat');
  }
}
function OnRefuseItem(inst: PigmanInstance) {
  (inst.sg as PigmanGraph).goToState('refuse');
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
}
function GetStatus(inst: PigmanInstance) {
  return inst.hasTag('werepig')
    ? 'WEREPIG'
    : inst.hasTag('guard')
      ? 'GUARD'
      : inst.components.follower.GetLeader()
        ? 'FOLLOWER'
        : undefined;
}
function OnEat(inst: PigmanInstance, food: EaterFood) {
  const edible = food.components?.edible;
  if (edible) {
    if (edible.foodtype === 'VEGGIE') {
      const pos = inst.getPosition();
      (SpawnPrefab('poop') as ItemEntity).setPosition(pos.x, 0, pos.z);
    } else if (
      edible.foodtype === 'MEAT' &&
      inst.components.werebeast !== undefined &&
      !inst.components.werebeast.IsInWereState() &&
      edible.GetHealth(inst) < 0
    ) {
      inst.components.werebeast.TriggerDelta(1);
    }
  }
}
type Helper = import('../../componets/src/combat').CombatInst;
function IsWerePig(dude: Helper) {
  return dude.hasTag('werepig');
}
function IsNonWerePig(dude: Helper) {
  return dude.hasTag('pig') && !dude.hasTag('werepig');
}
function IsHost(dude: Helper) {
  return dude.hasTag('shadowthrall_parasite_hosted');
}
const OnNewTarget: MoonLua.OnNewTarget = luaFunction('OnNewTarget', (inst: PigmanInstance, data): void => {
  if (inst.hasTag('werepig')) {
    inst.components.combat.ShareTarget(data.target, 30 * WORLD_SCALE, IsHost(inst) ? IsHost : IsWerePig, 5);
  }
});
const OnAttacked: MoonLua.OnAttacked = luaFunction('OnAttacked', (inst: PigmanInstance, data): void => {
  const attacker = data.attacker;
  inst.ClearBufferedAction();
  if (attacker instanceof PrefabInstance && attacker.prefab !== 'deciduous_root' && !attacker.hasTag('pigelite')) {
    inst.components.combat.SetTarget(attacker);
    if (IsHost(inst)) {
      inst.components.combat.ShareTarget(attacker, 30 * WORLD_SCALE, IsHost, 5);
    } else if (IsWerePig(inst)) {
      inst.components.combat.ShareTarget(attacker, 30 * WORLD_SCALE, IsWerePig, 5);
    } else if (!(attacker.hasTag('pig') && attacker.hasTag('guard'))) {
      inst.components.combat.ShareTarget(attacker, 30 * WORLD_SCALE, IsNonWerePig, 5);
    }
  }
  // Not ported (Lua 184-199): deciduous_root owner and guard/parasite target sharing.
});
// Lua 271-283
function OnItemGet(inst: PigmanInstance, data: EventData<'itemget'>) {
  // Lua 272: data.item ~= nil and data.item.prefab == PIG_TOKEN_PREFAB
  if (data.item.prefab === CONFIG.token) {
    inst.AnimState.OverrideSymbol('pig_belt', CONFIG.token, 'pig_belt');
  }
}
function OnItemLose(inst: PigmanInstance) {
  if (!inst.components.inventory.GetItems().some(item => item.prefab === CONFIG.token)) {
    inst.AnimState.ClearOverrideSymbol('pig_belt');
  }
}
function SetupPigToken(inst: PigmanInstance) {
  if (!inst._pigtokeninitialized) {
    inst._pigtokeninitialized = true;
    if (Math.random() <= CONFIG.tuning.PIG_TOKEN_CHANCE) {
      inst.components.inventory.GiveItem(SpawnPrefab(CONFIG.token) as ItemEntity);
    }
  }
}
function ReplacePigToken(inst: PigmanInstance) {
  if (inst._pigtokeninitialized) {
    const item = GetPigToken(inst);
    const should_get_item = inst.random() <= CONFIG.tuning.PIG_TOKEN_CHANCE;
    if (item && !should_get_item) {
      inst.components.inventory.RemoveItem(item);
      item.destroy();
    } else if (!item && should_get_item) {
      inst.components.inventory.GiveItem(SpawnPrefab(CONFIG.token) as ItemEntity);
    }
  }
}
function setBuild(inst: PigmanInstance) {
  inst.AnimState.SetBuild(CONFIG.buildArchives[inst.build === CONFIG.builds[1] ? 1 : 0]);
}
// Lua 217-260
function NormalRetargetFn(inst: PigmanInstance, world: PigmanWorld) {
  if (inst.hasTag('NPC_contestant') || inst.inlimbo) {
    return;
  }
  const exclude_tags = ['playerghost', 'INLIMBO', 'NPC_contestant'];
  if (inst.components.follower.GetLeader()) {
    exclude_tags.push('abigail');
  }
  const oneof_tags = ['monster', 'wonkey', 'pirate'];
  if (!inst.hasTag('merm')) {
    oneof_tags.push('merm');
  }
  const { x, y, z } = inst.getPosition();
  return TheSim.FindEntities(
    x,
    y,
    z,
    CONFIG.tuning.PIG_TARGET_DIST * WORLD_SCALE,
    ['_combat'],
    exclude_tags,
    oneof_tags,
  ).find(guy => world.isInLight?.(guy.getPosition()) && inst.components.combat.CanTarget(guy));
}
function NormalKeepTargetFn(inst: PigmanInstance, target: Helper, world: PigmanWorld) {
  return (
    inst.components.combat.CanTarget(target) &&
    world.isInLight?.(target.getPosition()) === true &&
    !target.sg?.hasStateTag('transform')
  );
}
function NormalShouldSleep(inst: PigmanInstance, cycle: WorldPhase, world: PigmanWorld) {
  return (
    DefaultSleepTest(inst, cycle) &&
    (!inst.components.follower.GetLeader() ||
      (TheSim.FindEntities(...inst.getPosition().toArray(), 6 * WORLD_SCALE, ['campfire', 'fire']).length > 0 &&
        world.isInLight?.(inst.getPosition()) === true))
  );
}
const RETARGET_MUST_TAGS = ['_combat'];
/** `guy.franken`, which only a pig has. */
const isFranken = (guy: PrefabInstance): boolean => guy instanceof PigmanInstance && guy.franken === true;
// Lua 498-510
const WerepigRetargetFn = luaFunction(
  'WerepigRetargetFn',
  (inst: PigmanInstance) =>
    FindEntity(
      inst,
      SpringCombatMod(CONFIG.tuning.PIG_TARGET_DIST) * WORLD_SCALE,
      luaFunction('function@502', guy => {
        const target = guy as PrefabInstance;
        return !isFranken(target) && inst.components.combat.CanTarget(target) && !target.sg?.hasStateTag('transform');
      }),
      RETARGET_MUST_TAGS,
      CONFIG.noAggro,
    ) as PrefabInstance | undefined,
);
// Lua 512-516
const WerepigKeepTargetFn: MoonLua.WerepigKeepTargetFn = luaFunction(
  'WerepigKeepTargetFn',
  (inst: PigmanInstance, target) =>
    inst.components.combat.CanTarget(target) &&
    !target.hasTag('werepig') &&
    !target.hasTag('wereplayer') &&
    !target.sg?.hasStateTag('transform'),
);
// Lua 518-521. `dist` is in world units.
const IsNearMoonBase: MoonLua.IsNearMoonBase = luaFunction('IsNearMoonBase', (inst: PigmanInstance, dist): boolean => {
  const moonbase = inst.components.entitytracker.GetEntity('moonbase');
  return moonbase === undefined || inst.IsNear(moonbase, dist);
});
// Lua 524-538
const MoonpigRetargetFn: MoonLua.MoonpigRetargetFn = luaFunction('MoonpigRetargetFn', (inst: PigmanInstance) =>
  IsNearMoonBase(inst, MOONPIG_CONFIG.tuning.MOONPIG_AGGRO_DIST * WORLD_SCALE)
    ? (FindEntity(
        inst,
        MOONPIG_CONFIG.tuning.PIG_TARGET_DIST * WORLD_SCALE,
        luaFunction('function@529', guy => {
          const target = guy as PrefabInstance;
          return !isFranken(target) && inst.components.combat.CanTarget(target) && !target.sg?.hasStateTag('transform');
        }),
        RETARGET_MUST_TAGS,
        MOONPIG_CONFIG.combat.noAggroTags,
      ) as PrefabInstance | undefined)
    : undefined,
);
// Lua 540-544
const MoonpigKeepTargetFn: MoonLua.MoonpigKeepTargetFn = luaFunction(
  'MoonpigKeepTargetFn',
  (inst: PigmanInstance, target) =>
    IsNearMoonBase(inst, MOONPIG_CONFIG.tuning.MOONPIG_RETURN_DIST * WORLD_SCALE) &&
    !target.hasTag('moonbeast') &&
    WerepigKeepTargetFn(inst, target),
);
// Lua 546-552
const WerepigSleepTest: MoonLua.WerepigSleepTest = luaFunction('WerepigSleepTest', () => false);
const WerepigWakeTest: MoonLua.WerepigWakeTest = luaFunction('WerepigWakeTest', () => true);
const SetNormalPig = luaFunction('SetNormalPig', (inst: PigmanInstance, world: PigmanWorld): void => {
  // Lua 308-338
  inst.removeTag('werepig');
  inst.removeTag('guard');
  inst.SetBrain(entity => new PigBrain(entity));
  inst.SetStateGraph(entity => PigStateGraph(entity));
  setBuild(inst);
  const c = inst.components;
  c.sleeper.SetResistance(CONFIG.normal.resistance);
  c.combat.SetDefaultDamage(CONFIG.normal.damage);
  c.combat.SetAttackPeriod(CONFIG.normal.period);
  c.locomotor.runspeed = CONFIG.normal.run * WORLD_SCALE;
  c.locomotor.walkspeed = CONFIG.normal.walk * WORLD_SCALE;
  c.combat.SetNoAggroTags(undefined);
  c.combat.SetKeepTargetFunction((_, target) => NormalKeepTargetFn(inst, target, world));
  c.sleeper.SetSleepTest((_, cycle) => NormalShouldSleep(inst, cycle, world));
  c.sleeper.SetWakeTest(DefaultWakeTest);
  c.lootdropper.SetLoot([]);
  for (const [item, weight] of CONFIG.loot) {
    c.lootdropper.AddRandomLoot(item, weight);
  }
  c.lootdropper.numrandomloot = 1;
  c.health.SetMaxHealth(CONFIG.normal.health);
  c.combat.SetRetargetFunction(CONFIG.retarget, () => NormalRetargetFn(inst, world));
  c.combat.SetTarget(undefined);
  c.trader.Enable();
});
// Lua 557-588
export const SetWerePig = luaFunction('SetWerePig', (inst: PigmanInstance): void => {
  inst.addTag('werepig');
  inst.removeTag('guard');
  inst.SetBrain(entity => new WerePigBrain(entity));
  inst.SetStateGraph(entity => WerepigStateGraph(entity));
  inst.AnimState.SetBuild(CONFIG.wereArchive);
  const c = inst.components;
  c.sleeper.SetResistance(CONFIG.were.resistance);
  c.combat.SetDefaultDamage(CONFIG.were.damage);
  c.combat.SetAttackPeriod(CONFIG.were.period);
  c.locomotor.runspeed = CONFIG.were.run * WORLD_SCALE;
  c.locomotor.walkspeed = CONFIG.were.walk * WORLD_SCALE;
  c.sleeper.SetSleepTest(WerepigSleepTest);
  c.sleeper.SetWakeTest(WerepigWakeTest);
  c.lootdropper.SetLoot(CONFIG.wereLoot);
  c.lootdropper.numrandomloot = 0;
  c.health.SetMaxHealth(CONFIG.were.health);
  c.combat.SetTarget(undefined);
  c.combat.SetNoAggroTags([...CONFIG.noAggro]);
  c.combat.SetRetargetFunction(CONFIG.retarget, () => WerepigRetargetFn(inst));
  c.combat.SetKeepTargetFunction((_, target) => WerepigKeepTargetFn(inst, target));
  // Not ported (Lua 583): inst:RemoveEventCallback("suggest_tree_target", SuggestTreeTarget). Only OnAttackedByDecidRoot
  // pushes it, and deciduous_root is not ported.
  c.trader.Disable();
  c.follower.SetLeader();
  // Not ported (Lua 587): inst.components.talker:IgnoreAll("becamewerepig"). The pigman has no talker here.
});
const OnSave: Lua.OnSave = (inst, data) => {
  if (inst instanceof PigmanInstance) {
    data.build = inst.build;
    data._pigtokeninitialized = inst._pigtokeninitialized;
    if (inst._frankeninitialized !== undefined) {
      data._frankeninitialized = inst._frankeninitialized;
    }
    if (inst.franken !== undefined) {
      data.franken = inst.franken;
    }
  }
};
const OnLoad: Lua.OnLoad = (inst, data) => {
  if (inst instanceof PigmanInstance && data) {
    inst.build = data.build ?? CONFIG.builds[0];
    if (!inst.components.werebeast!.IsInWereState()) {
      setBuild(inst);
    }
    inst._pigtokeninitialized = data._pigtokeninitialized;
    inst._frankeninitialized = data._frankeninitialized;
    inst.franken = data.franken;
  }
};
// Lua 566-573
function CustomOnHaunt(inst: PigmanInstance, remainingtime: number) {
  if (!inst.hasTag('werepig') && inst.random() <= CONFIG.tuning.HAUNT_CHANCE_OCCASIONAL) {
    inst.components.werebeast!.SetWere(
      Math.max(CONFIG.tuning.SEG_TIME, remainingtime) + inst.random() * CONFIG.tuning.SEG_TIME,
    );
    inst.components.hauntable.SetHauntValueForHaunt(CONFIG.tuning.HAUNT_LARGE);
  }
}
// Lua 698-700
const displaynamefn = (inst: PigmanInstance): string | undefined => inst.components.named.name;

/** health.lua SetVal's erosion of a dead pig that leaves no corpse, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: PigmanInstance): void {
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

// Lua 827-834, with werebeast.lua's watch of the full moon.
function AddWereBeast(inst: PigmanInstance, world: PigmanWorld): void {
  const were = addComponent(inst, 'werebeast', WereBeast<PigmanInstance>, CONFIG.tuning.SEG_TIME * 4);
  were.SetOnWereFn(SetWerePig);
  were.SetTriggerLimit(CONFIG.trigger);
  const moon = TheWorld.state.watch(WorldContentKey.Moon, stop => inst.onRemove(stop));
  const remaining = () => CONFIG.tuning.TOTAL_DAY_TIME * (1 - (world.worldClock?.value.time ?? 0));
  AddHauntableCustomReaction(
    inst,
    () => {
      CustomOnHaunt(inst, remaining());
      return false;
    },
    true,
    undefined,
    true,
  );
  let full = moon.value.phase === 'full';
  inst.onRemove(
    createRenderEffect(() => {
      const current = moon.get().phase === 'full';
      if (current !== full) {
        full = current;
        untrack(() => were.OnIsFullmoon(current, remaining));
      }
    }),
  );
  inst.ListenForEvent('exitlimbo', () =>
    inst.DoTaskInTime(0.2, () => {
      if (!inst.inlimbo) {
        were.OnIsFullmoon(full, remaining);
      }
    }),
  );
}

// Lua 748-914
function common(world: PigmanWorld, position: ReadonlyVector3, sprites: SpriteResources, moonbeast: boolean) {
  const { tags } = moonbeast ? MOONPIG_CONFIG : CONFIG;
  const inst = new PigmanInstance(
    moonbeast ? MOONPIG_CONFIG.prefab : CONFIG.prefab,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    groundCreep: world.groundCreep,
  });
  inst.AddSoundEmitter();
  // Lua 583, 588
  inst.AddDynamicShadow().SetSize(1.5, 0.75);
  inst.SetFourFaced();

  inst.AnimState.DeclareAnimationAssets(CONFIG.animations, sprites.archives);
  for (const tag of tags.slice(0, 4)) {
    inst.addTag(tag);
  }
  inst.AnimState.SetBank(CONFIG.bank);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.initialLoop);

  for (const layer of CONFIG.hidden) {
    inst.sprite.hideLayer(layer);
  }
  for (const tag of tags.slice(4)) {
    inst.addTag(tag);
  }
  if (moonbeast) {
    inst.AnimState.SetBuild(MOONPIG_CONFIG.buildArchive);
    // inst:SetPrefabNameOverride("pigman"); displaynamefn gives the pig's own name back.
    inst.nameoverride = MOONPIG_CONFIG.nameOverride;
    inst.displaynamefn = displaynamefn;

    addComponent(inst, 'spawnfader', SpawnFader);
  }
  inst.removeTag('_named');
  if (!moonbeast) {
    inst.ListenForEvent('onvacatehome', () => ReplacePigToken(inst));
    inst.ListenForEvent('itemget', OnItemGet);
    inst.ListenForEvent('itemlose', () => OnItemLose(inst));
  }
  inst.cycle = TheWorld.state.watch(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst.world = CreateBrainWorld(inst.cycle);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
  });

  locomotor.runspeed = CONFIG.normal.run * WORLD_SCALE;
  locomotor.walkspeed = CONFIG.normal.walk * WORLD_SCALE;
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(CONFIG.diet[0].map(group => (typeof group === 'string' ? group : group.name)));
  eater.SetOnEatFn((_, food) => OnEat(inst, food));
  addComponent(inst, 'health', Health, undefined);
  addComponent(inst, 'combat', Combat);
  MakeMediumBurnableCharacter(inst);
  const named = addComponent(inst, 'named', Named);
  named.possiblenames = CONFIG.names;
  named.PickNewName();
  MakeHauntablePanic(inst);
  if (!moonbeast) {
    AddWereBeast(inst, world);
  }
  addComponent(inst, 'follower', Follower<PrefabInstance>).maxfollowtime = CONFIG.tuning.PIG_LOYALTY_MAXTIME;
  addComponent(inst, 'inventory', Inventory, 15);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);
  addComponent(inst, 'lootdropper', LootDropper);
  addComponent(inst, 'knownlocations', KnownLocations);
  if (!moonbeast) {
    const trader = addComponent(inst, 'trader', Trader);
    trader.SetAcceptTest((_, item) => item instanceof ItemEntity && ShouldAcceptItem(inst, item));
    trader.SetOnAccept((_, giver, item) => {
      if (item instanceof ItemEntity) {
        OnGetItemFromPlayer(inst, giver as PrefabInstance, item);
      }
    });
    trader.SetOnRefuse(() => OnRefuseItem(inst));
    trader.deleteitemonaccept = false;
  }
  const sanityaura = addComponent(inst, 'sanityaura', SanityAura);
  if (!moonbeast) {
    sanityaura.aurafn = (_, observer) => CalcSanityAura(inst, observer);
  }
  addComponent(inst, 'sleeper', Sleeper, Math.random, WORLD_SCALE);
  MakeMediumFreezableCharacter(inst);
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);
  if (!moonbeast) {
    inst.OnSave = OnSave;
    inst.OnLoad = OnLoad;
  }
  BindDeathFadeAndClock(inst);
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
  inst.ListenForEvent('newcombattarget', (_, data) => {
    if (data.target) {
      OnNewTarget(inst, data);
    }
  });
  return inst;
}
function normal(world: PigmanWorld, position: ReadonlyVector3, sprites: SpriteResources) {
  // Lua 743-761
  const inst = common(world, position, sprites, false);
  inst.components.locomotor.SetAllowPlatformHopping(true);
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
  inst.build = CONFIG.builds[Math.floor(Math.random() * CONFIG.builds.length)];
  setBuild(inst);
  inst.components.werebeast!.SetOnNormalFn(entity => SetNormalPig(entity, world));
  SetNormalPig(inst, world);
  inst.DoTaskInTime(0, () => SetupPigToken(inst));
  return inst;
}
// Lua 986-999
const OnMoonPetrify: MoonLua.OnMoonPetrify = luaFunction('OnMoonPetrify', (inst: PigmanInstance): void => {
  if (!inst.components.health.IsDead() && (!inst.sg.hasStateTag('busy') || inst.IsAsleep())) {
    const pos = inst.getPosition();
    const rot = inst.rotation;
    const name = inst.components.named.name;
    inst.components.inventory.DropEverything();
    inst.remove();
    const { gargoyles } = MOONPIG_CONFIG;
    const gargoyle = SpawnPrefab(gargoyles[Math.floor(Math.random() * gargoyles.length)], pos) as GargoyleInstance;
    gargoyle.components.named!.SetName(name);
    gargoyle.setRotation(rot);
    gargoyle.Petrify();
  }
});

// Lua 1001-1005
const OnMoonTransformed: MoonLua.OnMoonTransformed = luaFunction(
  'OnMoonTransformed',
  (inst: PigmanInstance, data): void => {
    inst.components.named.SetName(data.old.components.named.name);
    data.old.components.inventory.TransferInventory(inst);
    (inst.sg as MoonpigGraph).goToState('howl');
  },
);

// Lua 1007-1045
function moon(world: PigmanWorld, position: ReadonlyVector3, sprites: SpriteResources): PigmanInstance {
  const inst = common(world, position, sprites, true);
  const { tuning, combat } = MOONPIG_CONFIG;

  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);

  inst.SetBrain(entity => new MoonBeastBrain(entity));
  inst.SetStateGraph(entity => MoonpigStateGraph(entity));

  const c = inst.components;
  c.sleeper.SetResistance(MOONPIG_CONFIG.sleeperResistance);
  c.freezable.SetDefaultWearOffTime(tuning.MOONPIG_FREEZE_WEAR_OFF_TIME);

  c.combat.SetDefaultDamage(tuning.WEREPIG_DAMAGE);
  c.combat.SetAttackPeriod(tuning.WEREPIG_ATTACK_PERIOD);
  c.locomotor.runspeed = tuning.WEREPIG_RUN_SPEED * WORLD_SCALE;
  c.locomotor.walkspeed = tuning.WEREPIG_WALK_SPEED * WORLD_SCALE;

  c.sleeper.SetSleepTest(() => WerepigSleepTest(inst));
  c.sleeper.SetWakeTest(() => WerepigWakeTest(inst));

  c.lootdropper.SetLoot(MOONPIG_CONFIG.loot);
  c.lootdropper.numrandomloot = 0;

  c.sanityaura.aura = MOONPIG_CONFIG.sanityAura;

  c.health.SetMaxHealth(tuning.WEREPIG_HEALTH);
  c.combat.SetTarget(undefined);
  c.combat.SetNoAggroTags([...combat.noAggroTags]);
  c.combat.SetRetargetFunction(combat.retargetPeriod, () => MoonpigRetargetFn(inst));
  c.combat.SetKeepTargetFunction((_, target) => MoonpigKeepTargetFn(inst, target));

  inst.ListenForEvent('moonpetrify', () => OnMoonPetrify(inst));
  inst.ListenForEvent('moontransformed', (_, data) =>
    OnMoonTransformed(inst, data as Parameters<MoonLua.OnMoonTransformed>[1]),
  );
  return inst;
}

export function pigmanPrefabs(
  world: PigmanWorld,
): Record<'pigman' | 'moonpig', PrefabEntityDefinition<PigmanInstance>> {
  // spawnfader OverrideMultColour: each pig draws with its own colour and opacity.
  const assetOptions = { colour: [1, 1, 1], opacity: 1 } as const;
  return {
    pigman: {
      assetOptions,
      assets: {
        animationArchive: CONFIG.animations[0],
        bank: CONFIG.bank,
        buildArchives: [...CONFIG.buildArchives, CONFIG.wereArchive, 'frozen.zip'],
      },
      fn: (position, sprites) => normal(world, position, sprites),
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.mass, radius),
        radius: CONFIG.capsule[0],
        followBody: true,
      },
    },
    moonpig: {
      assetOptions,
      assets: {
        animationArchive: MOONPIG_CONFIG.animations[0],
        bank: MOONPIG_CONFIG.bank,
        buildArchives: [MOONPIG_CONFIG.buildArchive, 'frozen.zip'],
      },
      fn: (position, sprites) => moon(world, position, sprites),
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, MOONPIG_CONFIG.mass, radius),
        radius: MOONPIG_CONFIG.capsule[0],
        followBody: true,
      },
    },
  };
}
export const pigmanRegistration = {
  create: pigmanPrefabs,
  families: {
    pigmen: definePrefabIds([CONFIG.prefab], true),
    moonpigs: definePrefabIds([MOONPIG_CONFIG.prefab], true),
  },
};
