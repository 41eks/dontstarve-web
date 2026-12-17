import { Embarker } from '../../componets/src/embarker';
import { SanityAura } from '../../componets/src/sanityaura';
import { ItemEntity } from '@dontstarve-web/inventory';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { Vector3 } from 'three';
import { SpriteState } from '@dontstarve-web/display';
import {
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type WorldPhase,
  type ClockState,
} from '@dontstarve-web/signals';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, SpringCombatMod } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import type { Propagator } from '../../componets/src/propagator';
import { Sleeper, DefaultSleepTest, DefaultWakeTest } from '../../componets/src/sleeper';
import { PigBrain } from '../../brains/src/pigbrain';
import { PigStateGraph, type PigmanGraph } from '../../stategraphs/src/SGpig';
import { Inventory } from '../../componets/src/inventory';
import { Eater } from '../../componets/src/eater';
import type { SpriteResources } from '@dontstarve-web/display';
import { addComponent } from './components';
import { PIGMAN_CONFIG as CONFIG } from './generated/pigman.schema';
import type * as Lua from './generated/pigman.schema';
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
type PigmanWorld = Pick<PrefabWorldContext, 'scheduler' | 'physics' | 'pathfinder'> &
  FootstepWorld & {
    getWatchWorldContent: GetWatchWorldContent;
    isInLight?: (p: Vector3) => boolean;
    worldClock?: ReadonlySignal<ClockState>;
    componentUpdates?: ComponentUpdates;
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    restoreItem: PrefabWorldContext['restoreItem'];
    dropItem: ConstructorParameters<typeof Inventory>[2];
    spawnItem: NonNullable<ConstructorParameters<typeof Inventory>[3]>;
  };

import { WerePigBrain } from '../../brains/src/werepigbrain';
import { Named } from '../../componets/src/named';
import { Trader } from '../../componets/src/trader';
import { Follower } from '../../componets/src/follower';
import { WereBeast } from './components/werebeast';
import type { EaterFood } from '../../componets/src/eater';
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
export class PigmanInstance extends PrefabInstance {
  /** The creature as an equipped inst's onequip sees it: a slot of its AnimState for the item's art. */
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    named: Named;
    sanityaura: SanityAura;
    embarker: Embarker;
    trader: Trader;
    follower: Follower<PrefabInstance>;
    homeseeker?: import('../../componets/src/homeseeker').HomeSeeker<
      PrefabInstance & { components: { burnable?: Burnable } }
    >;
    werebeast: WereBeast<PigmanInstance>;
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
  declare sg: PigmanGraph;

  declare brain: PigBrain | WerePigBrain | undefined;
  build: string = CONFIG.builds[0];
  _pigtokeninitialized?: boolean;
  _frankeninitialized?: boolean;
  franken?: boolean;
  declare SoundEmitter: SoundEmitter;
  cycle?: ReadonlySignal<WorldPhase>;
  brain_noveggie?: boolean;
  clock!: NonNullable<PigmanWorld['scheduler']>;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  // conventions-allow instance-method: simulation clock for BrainInst.
  getTime() {
    return this.GetTime();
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
  // conventions-allow instance-method: Transform.SetRotation projects the source four-faced transform onto the sprite.
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}
function CreateBrainWorld(inst: PigmanInstance, world: PigmanWorld, cycle?: ReadonlySignal<WorldPhase>) {
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return cycle ? cycle.value === 'day' : true;
    },
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) => {
      const [first, second] = inst.TheSim.FindEntities(at(from), radius, tags);
      return first !== from ? first : second;
    },
    isAboveGroundAtPoint: (x, y, z) => world.isWalkable(new Vector3(x, y, z)),
  } satisfies BrainWorld;
}

function OnUpdate(inst: PigmanInstance, dt: number): void {
  if (inst.status.value !== 'active' || inst.components.health.IsDead()) {
    return;
  }

  inst.brain?.tick(inst.GetTime());
  inst.components.locomotor.update(dt);
}

// Lua 38-41
function GetPigToken(inst: PigmanInstance) {
  return inst.components.inventory.GetItems().find(item => item.prefab === CONFIG.token);
}
function CalcSanityAura(inst: PigmanInstance, observer: unknown) {
  return inst.components.werebeast.IsInWereState()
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
      // Not ported (Lua 60): loyalty percentage for an existing leader.
      return !inst.components.follower.GetLeader();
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
function OnGetItemFromPlayer(inst: PigmanInstance, giver: unknown, item: ItemEntity) {
  const { inventory, combat, sleeper } = inst.components;
  if (item.components.edible) {
    const foodtype = item.components.edible.foodtype;
    if (
      (foodtype === 'MEAT' || foodtype === 'HORRIBLE') &&
      (inventory.GetItems().includes(item) ||
        (item.isRemoved &&
          inventory.GetItems().some(i => i.prefab === item.prefab && i.components.stackable.stacksize > 1)))
    ) {
      if (giver instanceof PrefabInstance && combat.TargetIs(giver)) {
        combat.SetTarget(undefined);
      }
      // Not ported (Lua 92-103): leader.AddFollower and loyalty bonuses.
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
  inst.sg.goToState('refuse');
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
function OnEat(inst: PigmanInstance, food: EaterFood, world: PigmanWorld) {
  const edible = food.components?.edible;
  if (edible) {
    if (edible.foodtype === 'VEGGIE') {
      const pos = inst.getPosition();
      world.spawnItem({ itemId: 'poop', count: 1 }).setPosition(pos.x, 0, pos.z);
    } else if (edible.foodtype === 'MEAT' && !inst.components.werebeast.IsInWereState() && edible.GetHealth(inst) < 0) {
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
function OnNewTarget(inst: PigmanInstance, target: Helper) {
  if (inst.hasTag('werepig')) {
    inst.components.combat.ShareTarget(target, 30 * WORLD_SCALE, IsHost(inst) ? IsHost : IsWerePig, 5);
  }
}
function OnAttacked(inst: PigmanInstance, data: import('../../componets/src/entityEvents').EventData<'attacked'>) {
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
}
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
function SetupPigToken(inst: PigmanInstance, world: PigmanWorld) {
  if (!inst._pigtokeninitialized) {
    inst._pigtokeninitialized = true;
    if (Math.random() <= CONFIG.tuning.PIG_TOKEN_CHANCE) {
      inst.components.inventory.GiveItem(world.spawnItem({ itemId: CONFIG.token, count: 1 }));
    }
  }
}
function ReplacePigToken(inst: PigmanInstance, world: PigmanWorld) {
  if (inst._pigtokeninitialized) {
    const item = GetPigToken(inst);
    const should_get_item = inst.random() <= CONFIG.tuning.PIG_TOKEN_CHANCE;
    if (item && !should_get_item) {
      inst.components.inventory.RemoveItem(item);
      item.destroy();
    } else if (!item && should_get_item) {
      inst.components.inventory.GiveItem(world.spawnItem({ itemId: CONFIG.token, count: 1 }));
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
  return inst.TheSim.FindEntities(
    inst.getPosition(),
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
      (inst.TheSim.FindEntities(inst.getPosition(), 6 * WORLD_SCALE, ['campfire', 'fire']).length > 0 &&
        world.isInLight?.(inst.getPosition()) === true))
  );
}
// Lua 452-470
function WerepigRetargetFn(inst: PigmanInstance) {
  return inst.TheSim.FindEntities(
    inst.getPosition(),
    SpringCombatMod(CONFIG.tuning.PIG_TARGET_DIST) * WORLD_SCALE,
    ['_combat'],
    CONFIG.noAggro,
  ).find(guy => inst.components.combat.CanTarget(guy) && !guy.sg?.hasStateTag('transform'));
}
function WerepigKeepTargetFn(inst: PigmanInstance, target: Helper) {
  return (
    inst.components.combat.CanTarget(target) &&
    !target.hasTag('werepig') &&
    !target.hasTag('wereplayer') &&
    !target.sg?.hasStateTag('transform')
  );
}
function WerepigSleepTest() {
  return false;
}
function WerepigWakeTest() {
  return true;
}
function SetNormalPig(inst: PigmanInstance, world: PigmanWorld) {
  // Lua 308-338
  inst.removeTag('werepig');
  inst.removeTag('guard');
  inst.SetBrain(entity => new PigBrain(entity));
  inst.SetStateGraph(entity => PigStateGraph(entity, inst.clock));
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
}
export function SetWerePig(inst: PigmanInstance) {
  // Lua 510-537
  inst.addTag('werepig');
  inst.removeTag('guard');
  inst.SetBrain(entity => new WerePigBrain(entity));
  inst.SetStateGraph(entity => PigStateGraph(entity, inst.clock, true));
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
  c.health.SetMaxHealth(CONFIG.were.health);
  c.combat.SetTarget(undefined);
  c.combat.SetNoAggroTags([...CONFIG.noAggro]);
  c.combat.SetRetargetFunction(CONFIG.retarget, () => WerepigRetargetFn(inst));
  c.combat.SetKeepTargetFunction((_, target) => WerepigKeepTargetFn(inst, target));
  c.trader.Disable();
  c.follower.SetLeader();
}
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
    if (!inst.components.werebeast.IsInWereState()) {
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
    inst.components.werebeast.SetWere(
      Math.max(CONFIG.tuning.SEG_TIME, remainingtime) + inst.random() * CONFIG.tuning.SEG_TIME,
    );
    inst.components.hauntable.SetHauntValueForHaunt(CONFIG.tuning.HAUNT_LARGE);
  }
}
function common(world: PigmanWorld, position: ReadonlyVector3, sprites: SpriteResources) {
  const { scheduler } = world;
  if (!scheduler) {
    throw new Error('pigman needs the world scheduler');
  }
  const inst = new PigmanInstance(
    CONFIG.prefab,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    scheduler,
    getWatchWorldContent: world.getWatchWorldContent,
    restoreItem: world.restoreItem,
    groundMap: world.groundMap,
    groundCreep: world.groundCreep,
  });
  inst.AddSoundEmitter();
  inst.setRotation(0);

  inst.clock = scheduler;
  inst.AnimState.DeclareAnimationAssets(CONFIG.animations, sprites.archives);
  for (const tag of CONFIG.tags.slice(0, 3)) {
    inst.addTag(tag);
  }
  inst.AnimState.SetBank(CONFIG.bank);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(scheduler, LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.initialLoop);

  for (const layer of CONFIG.hidden) {
    inst.sprite.hideLayer(layer);
  }
  for (const tag of CONFIG.tags.slice(3)) {
    inst.addTag(tag);
  }
  inst.removeTag('_named');
  inst.ListenForEvent('onvacatehome', () => ReplacePigToken(inst, world));
  inst.ListenForEvent('itemget', OnItemGet);
  inst.ListenForEvent('itemlose', () => OnItemLose(inst));
  inst.cycle = world.getWatchWorldContent(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst.world = CreateBrainWorld(inst, world, inst.cycle);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
    pathfinder: world.pathfinder,
  });

  locomotor.runspeed = CONFIG.normal.run * WORLD_SCALE;
  locomotor.walkspeed = CONFIG.normal.walk * WORLD_SCALE;
  const eater = addComponent(inst, 'eater', Eater, () => inst.GetTime());
  eater.SetDiet(CONFIG.diet[0].map(group => group.name));
  eater.SetOnEatFn((_, food) => OnEat(inst, food, world));
  addComponent(inst, 'health', Health, undefined, scheduler);
  addComponent(inst, 'combat', Combat);
  MakeMediumBurnableCharacter(inst);
  addComponent(inst, 'named', Named, CONFIG.names).PickNewName();
  MakeHauntablePanic(inst);
  const were = addComponent(inst, 'werebeast', WereBeast<PigmanInstance>, CONFIG.tuning.SEG_TIME * 4);
  were.SetOnWereFn(SetWerePig);
  were.SetTriggerLimit(CONFIG.trigger);
  const moon = world.getWatchWorldContent(WorldContentKey.Moon, stop => inst.onRemove(stop));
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
  addComponent(inst, 'follower', Follower<PrefabInstance>);
  addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  addComponent(inst, 'knownlocations', KnownLocations);
  const trader = addComponent(inst, 'trader', Trader);
  trader.SetAcceptTest((_, item) => item instanceof ItemEntity && ShouldAcceptItem(inst, item));
  trader.SetOnAccept((_, giver, item) => {
    if (item instanceof ItemEntity) {
      OnGetItemFromPlayer(inst, giver, item);
    }
  });
  trader.SetOnRefuse(() => OnRefuseItem(inst));
  trader.deleteitemonaccept = false;
  addComponent(inst, 'sanityaura', SanityAura).aurafn = (_, observer) => CalcSanityAura(inst, observer);
  addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, Math.random, WORLD_SCALE);
  MakeMediumFreezableCharacter(inst);
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
  inst.ListenForEvent('newcombattarget', (_, data) => {
    if (data.target) {
      OnNewTarget(inst, data.target);
    }
  });
  return inst;
}
function normal(world: PigmanWorld, position: ReadonlyVector3, sprites: SpriteResources) {
  // Lua 743-761
  const inst = common(world, position, sprites);
  inst.components.locomotor.SetAllowPlatformHopping(true);
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE, world.componentUpdates);
  inst.build = CONFIG.builds[Math.floor(Math.random() * CONFIG.builds.length)];
  setBuild(inst);
  inst.components.werebeast.SetOnNormalFn(entity => SetNormalPig(entity, world));
  SetNormalPig(inst, world);
  inst.DoTaskInTime(0, () => SetupPigToken(inst, world));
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
  if (world.componentUpdates) {
    inst.onRemove(world.componentUpdates.register({ OnUpdate: dt => OnUpdate(inst, dt) }));
  }
  return inst;
}
export function pigmanPrefabs(world: PigmanWorld): Record<'pigman', PrefabEntityDefinition<PigmanInstance>> {
  return {
    pigman: {
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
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
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}
export const pigmanRegistration = {
  create: pigmanPrefabs,
  families: { pigmen: definePrefabIds([CONFIG.prefab], true) },
};
