import { Thief } from '../../componets/src/thief';
import { ItemEntity } from '@dontstarve-web/inventory';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { Weapon } from '../../componets/src/weapon';
import { Equippable } from '../../componets/src/equippable';
import { Vector3 } from 'three';
import { SpriteState } from '@dontstarve-web/display';
import {
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type WorldPhase,
} from '@dontstarve-web/signals';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import { MonkeyBrain } from '../../brains/src/monkeybrain';
import { NightmareMonkeyBrain } from '../../brains/src/nightmaremonkeybrain';
import { MonkeyStateGraph, type MonkeyGraph } from '../../stategraphs/src/SGmonkey';
import { Inventory } from '../../componets/src/inventory';
import { AreaAware, type AreaAwareWorld } from '../../componets/src/areaaware';
import { PeriodicSpawner } from '../../componets/src/periodicspawner';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { Eater } from '../../componets/src/eater';
import type { WorldNightmarePhase } from '@dontstarve-web/signals';
import type { SpriteResources } from '@dontstarve-web/display';
import { addComponent } from './components';
import { MONKEY_CONFIG as CONFIG } from './generated/monkey.schema';
import type * as Lua from './generated/monkey.schema';
import { followNightmarePhase } from './nightmarePhase';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition, type EntityTask } from './prefabInstance';
import {
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
  MakeCharacterPhysics,
  MakeHauntablePanic,
  AddHauntableCustomReaction,
  WORLD_SCALE,
} from './standardcomponents';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';
import type { FootstepWorld } from './worldtiledefs';
type MonkeyWorld = Pick<PrefabWorldContext, 'scheduler' | 'physics' | 'pathfinder'> &
  FootstepWorld &
  AreaAwareWorld & {
    getWatchWorldContent: GetWatchWorldContent;
    componentUpdates?: ComponentUpdates;
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    restoreItem: PrefabWorldContext['restoreItem'];
    dropItem: ConstructorParameters<typeof Inventory>[2];
    spawnItem: NonNullable<ConstructorParameters<typeof Inventory>[3]>;
    getPoopPositions(): Iterable<ReadonlyVector3>;
  };
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
SetSharedLootTable(
  CONFIG.prefab,
  CONFIG.chanceLoot.map(([id, chance]) => [id, chance]),
);
export class MonkeyInstance extends PrefabInstance {
  /** The creature as an equipped inst's onequip sees it: a slot of its AnimState for the item's art. */
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    homeseeker?: { home?: PrefabInstance };
    thief: Thief;
    health: Health;
    combat: Combat;
    timer: Timer;
    areaaware: AreaAware;
    inventory: Inventory;
    locomotor: LocoMotor;
    knownlocations: KnownLocations;
    periodicspawner: PeriodicSpawner;
    acidinfusible: AcidInfusible;
    lootdropper: LootDropper;
    eater: Eater;
    sleeper: Sleeper;
    burnable: Burnable;
    propagator: Propagator;
    freezable: Freezable;
    hauntable: Hauntable;
  };
  declare sg: MonkeyGraph;
  declare brain: MonkeyBrain | NightmareMonkeyBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  soundtype: '' | '_nightmare' = '';
  curious = true;
  _curioustask?: EntityTask;
  _canlootcheststask?: EntityTask;
  canlootchests?: boolean;
  spawnItem!: MonkeyWorld['spawnItem'];
  harassplayer?: PrefabInstance;
  _harassovertask?: EntityTask;
  stopHarass?: () => void;
  weaponitems!: { hitter: ItemEntity; thrower: ItemEntity };
  HasAmmo = hasammo;
  task?: EntityTask;
  acidRain?: ReadonlySignal<boolean>;
  phase?: ReadonlySignal<WorldNightmarePhase>;
  stopTimerListener?: () => void;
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
  // conventions-allow instance-method: Transform.SetRotation projects the source six-faced transform onto the sprite.
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}
function SetHarassPlayer(inst: MonkeyInstance, player?: PrefabInstance) {
  if (inst.harassplayer !== player) {
    inst._harassovertask?.Cancel();
    inst._harassovertask = undefined;
    inst.stopHarass?.();
    inst.stopHarass = undefined;
    inst.harassplayer = player;
    if (player) {
      inst.stopHarass = player.ListenForEvent('onremove', () => SetHarassPlayer(inst));
      inst._harassovertask = inst.DoTaskInTime(120, entity => SetHarassPlayer(entity));
    }
  }
}
function IsBanana(item: PrefabInstance) {
  return item.prefab === 'cave_banana' || item.prefab === 'cave_banana_cooked';
}
function FindTargetOfInterest(inst: MonkeyInstance) {
  if (!inst.curious) {
    return;
  }
  if (!inst.harassplayer && !inst.components.combat.target) {
    const targets = inst.TheSim.FindEntities(
      inst.getPosition(),
      25 * WORLD_SCALE,
      ['player'],
      ['playerghost', 'INLIMBO'],
    );
    while (targets.length) {
      const [target] = targets.splice(Math.floor(Math.random() * targets.length), 1);
      const inventory = target.components.inventory;
      const banana =
        inventory &&
        'FindItem' in inventory &&
        typeof inventory.FindItem === 'function' &&
        inventory.FindItem(IsBanana);
      const chance = banana
        ? CONFIG.follow.MONKEY_FOLLOW_PLAYER_WITH_BANANA_CHANCE
        : CONFIG.follow.MONKEY_FOLLOW_PLAYER_CHANCE;
      // Not ported (Lua 160): TryLuckRoll modifiers for players with luck.
      if (Math.random() < chance) {
        SetHarassPlayer(inst, target);
        return;
      }
    }
  }
}
function onthrow(_weapon: ItemEntity, inst: MonkeyInstance) {
  inst.components.inventory.ConsumeByName(CONFIG.spawn.prefab);
}
function EquipWeapons(inst: MonkeyInstance, world: MonkeyWorld) {
  // Lua 77-107: CreateEntity, no registered prefab, world art or save record.
  const make = (name: string, index: 0 | 1) => {
    const item = new ItemEntity({ itemId: name, count: 1 }, undefined, prefab =>
      world.spawnItem({ itemId: prefab, count: 1 }),
    );
    const weapon = addComponent(item, 'weapon', Weapon<ItemEntity>);
    weapon.SetDamage(CONFIG.weapons[index].damage);
    weapon.SetRange(CONFIG.weapons[index].range * WORLD_SCALE);
    if (index === 0) {
      weapon.SetProjectile(CONFIG.projectile, () =>
        inst.worldServices?.spawnPrefab?.(CONFIG.projectile, inst.getPosition()),
      );
      weapon.SetOnProjectileLaunched(() => onthrow(item, inst));
    }
    item.persists = false;
    item.components.inventoryitem.SetOnDroppedFn(() => item.remove());
    addComponent(item, 'equippable', Equippable<ItemEntity>, 'hand');
    item.addTag('nosteal');
    inst.components.inventory.GiveItem(item);
    return item;
  };
  if (!inst.components.inventory.GetEquippedItem('hand')) {
    inst.weaponitems = { thrower: make('Thrower', 0), hitter: make('Hitter', 1) };
  }
}
function onpickup_delayed(inst: MonkeyInstance, item: ItemEntity) {
  if (item.isValid() && item.components.inventoryitem.owner === inst) {
    inst.components.inventory.Equip(item);
  }
}
function OnPickup(inst: MonkeyInstance, data: { item?: ItemEntity }) {
  const item = data.item;
  if (item?.components.equippable?.equipslot === 'head' && !inst.components.inventory.GetEquippedItem('head')) {
    inst.DoTaskInTime(0, entity => onpickup_delayed(entity, item));
  }
}
const IsPoop = luaFunction('IsPoop', (item: PrefabInstance) => item.prefab === CONFIG.spawn.prefab);
const hasammo: Lua.hasammo = luaFunction(
  'hasammo',
  (inst: PrefabInstance) => inst instanceof MonkeyInstance && inst.components.inventory.GetItems().some(IsPoop),
);
const _ForgetTarget = luaFunction('_ForgetTarget', (inst: MonkeyInstance) =>
  inst.components.combat.SetTarget(undefined),
);
function OnAttacked(inst: MonkeyInstance, data: import('../../componets/src/entityEvents').EventData<'attacked'>) {
  inst.components.combat.SetTarget(data.attacker);
  SetHarassPlayer(inst);
  inst.task?.Cancel();
  inst.task = inst.DoTaskInTime(55 + Math.floor(Math.random() * 11), _ForgetTarget);
  for (const monkey of inst.TheSim.FindEntities(inst.getPosition(), 30 * WORLD_SCALE, ['monkey'])) {
    if (monkey !== inst && monkey instanceof MonkeyInstance) {
      monkey.components.combat.SuggestTarget(data.attacker);
      SetHarassPlayer(monkey);
      monkey.task?.Cancel();
      monkey.task = monkey.DoTaskInTime(55 + Math.floor(Math.random() * 11), _ForgetTarget);
    }
  }
}
function retargetfn(inst: MonkeyInstance) {
  return inst.hasTag('nightmare')
    ? inst.TheSim.FindEntities(
        inst.getPosition(),
        20 * WORLD_SCALE,
        ['_combat'],
        ['playerghost'],
        ['character', 'monster'],
      ).find(guy => inst.components.combat.CanTarget(guy))
    : undefined;
}
function shouldKeepTarget() {
  return true;
}
function SetNormalMonkey(inst: MonkeyInstance) {
  for (const tag of CONFIG.nightmareTags) {
    inst.removeTag(tag);
  }
  inst.SetBrain(entity => new MonkeyBrain(entity));
  inst.AnimState.SetBuild(CONFIG.archives[0]);
  inst.AnimState.SetMultColour(1, 1, 1, 1);
  inst.curious = true;
  inst.soundtype = '';
  inst.components.lootdropper.SetLoot(CONFIG.loot);
  inst.components.lootdropper.SetChanceLootTable(undefined);
  inst.components.acidinfusible.SetMultipliers(CONFIG.acid);
  inst.components.combat.SetTarget(undefined);
}
function SetNightmareMonkey(inst: MonkeyInstance) {
  for (const tag of CONFIG.nightmareTags) {
    inst.addTag(tag);
  }
  inst.AnimState.SetMultColour(...CONFIG.colour);
  inst.SetBrain(entity => new NightmareMonkeyBrain(entity));
  inst.AnimState.SetBuild(CONFIG.archives[1]);
  inst.soundtype = '_nightmare';
  SetHarassPlayer(inst);
  inst.curious = false;
  if (inst.task) {
    inst.task.Cancel();
    inst.task = undefined;
  }
  inst.components.acidinfusible.SetMultipliers(CONFIG.berserker);
  inst.components.combat.SetTarget(undefined);
}
function SetNightmareMonkeyLoot(inst: MonkeyInstance, forced: boolean) {
  inst.components.lootdropper.SetLoot(forced ? CONFIG.forcedLoot : undefined);
  inst.components.lootdropper.SetChanceLootTable(CONFIG.prefab);
}
function IsForcedNightmare(inst: MonkeyInstance) {
  return inst.components.timer.TimerExists('forcenightmare');
}
const IsWorldNightmare: Lua.IsWorldNightmare = (_inst, phase) => phase === 'wild' || phase === 'dawn';
function OnTimerDone(inst: MonkeyInstance, data: { name: string }) {
  if (data.name === 'forcenightmare') {
    if (IsWorldNightmare(inst, inst.phase?.value ?? 'none') && inst.hasTag('nightmare')) {
      SetNightmareMonkeyLoot(inst, false);
    } else {
      if (inst.status.value === 'active' && inst.sg.hasStateTag('busy') && !inst.sg.hasStateTag('sleeping')) {
        inst.components.timer.StartTimer('forcenightmare', 1);
        return;
      }
      SetNormalMonkey(inst);
    }
    inst.stopTimerListener?.();
    inst.stopTimerListener = undefined;
  }
}
function OnForceNightmareState(inst: MonkeyInstance, data: { duration?: number }) {
  if (data?.duration !== undefined) {
    if (inst.components.health.IsDead()) {
      return;
    }
    const timer = inst.components.timer;
    const t = timer.GetTimeLeft('forcenightmare');
    if (t !== undefined) {
      if (t < data.duration) {
        timer.SetTimeLeft('forcenightmare', data.duration);
      }
      return;
    }
    timer.StartTimer('forcenightmare', data.duration);
    inst.stopTimerListener = inst.ListenForEvent('timerdone', OnTimerDone);
    if (!inst.hasTag('nightmare')) {
      SetNightmareMonkey(inst);
    }
    SetNightmareMonkeyLoot(inst, true);
  }
}
function TestNightmarePhase(inst: MonkeyInstance, phase: WorldNightmarePhase) {
  if (!IsForcedNightmare(inst)) {
    if (IsWorldNightmare(inst, phase)) {
      if (inst.components.areaaware.CurrentlyInTag('Nightmare') && !inst.hasTag('nightmare')) {
        SetNightmareMonkey(inst);
        SetNightmareMonkeyLoot(inst, false);
      }
    } else if (inst.hasTag('nightmare')) {
      SetNormalMonkey(inst);
    }
  }
}
function TestNightmareArea(inst: MonkeyInstance) {
  TestNightmarePhase(inst, inst.phase?.value ?? 'none');
}
function OnCustomHaunt(inst: MonkeyInstance) {
  inst.components.periodicspawner.TrySpawn();
  return true;
}
const OnSave: Lua.OnSave = (inst, data) => {
  if (inst.hasTag('nightmare')) {
    data.nightmare = true;
  }
};
const OnLoad: Lua.OnLoad = (inst, data) => {
  if (!(inst instanceof MonkeyInstance)) {
    return;
  }
  if (IsForcedNightmare(inst)) {
    inst.stopTimerListener = inst.ListenForEvent('timerdone', OnTimerDone);
    SetNightmareMonkey(inst);
    SetNightmareMonkeyLoot(inst, true);
  } else if (data?.nightmare) {
    SetNightmareMonkey(inst);
    SetNightmareMonkeyLoot(inst, false);
  }
};
function CreateBrainWorld(inst: MonkeyInstance, world: MonkeyWorld, cycle?: ReadonlySignal<WorldPhase>) {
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

function OnUpdate(inst: MonkeyInstance, dt: number): void {
  if (inst.status.value !== 'active' || inst.components.health.IsDead()) {
    return;
  }
  inst.components.areaaware.OnUpdate(dt);
  inst.brain?.tick(inst.GetTime());
  inst.components.locomotor.update(dt);
}
function fn(world: MonkeyWorld, position: ReadonlyVector3, sprites: SpriteResources) {
  const { scheduler } = world;
  if (!scheduler) {
    throw new Error('monkey needs the world scheduler');
  }
  const inst = new MonkeyInstance(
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
  inst.AnimState.DeclareAnimationAssets([CONFIG.archives[0]], sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.archives[0]);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(scheduler, LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.initialLoop);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.spawnItem = world.spawnItem;
  inst.acidRain = world.getWatchWorldContent?.(WorldContentKey.IsAcidRaining, stop => inst.onRemove(stop));
  inst.world = CreateBrainWorld(
    inst,
    world,
    world.getWatchWorldContent?.(WorldContentKey.Cycle, stop => inst.onRemove(stop)),
  );
  MakeMediumBurnableCharacter(inst);
  MakeMediumFreezableCharacter(inst);
  addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'thief', Thief);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
    pathfinder: world.pathfinder,
  });
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = CONFIG.walkspeed * WORLD_SCALE;
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetAttackPeriod(CONFIG.period);
  combat.SetRange(CONFIG.range * WORLD_SCALE);
  combat.SetRetargetFunction(CONFIG.retarget, () => retargetfn(inst));
  combat.SetKeepTargetFunction(shouldKeepTarget);
  combat.SetDefaultDamage(CONFIG.damage);
  addComponent(inst, 'health', Health, undefined, scheduler).SetMaxHealth(CONFIG.health);
  const spawner = addComponent(
    inst,
    'periodicspawner',
    PeriodicSpawner,
    scheduler,
    () => {
      const p = inst.getPosition();
      world.spawnItem({ itemId: CONFIG.spawn.prefab, count: 1 }).setPosition(p.x, 0, p.z);
      return { spawned: true };
    },
    Math.random,
    world.getPoopPositions,
  );
  spawner.SetRandomTimes(...CONFIG.spawn.times);
  spawner.SetDensityInRange(CONFIG.spawn.density[0] * WORLD_SCALE, CONFIG.spawn.density[1]);
  spawner.SetMinimumSpacing(CONFIG.spawn.spacing * WORLD_SCALE);
  spawner.Start();
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetLoot(CONFIG.loot);
  const eater = addComponent(inst, 'eater', Eater, () => inst.GetTime());
  eater.SetDiet(CONFIG.diet[0]);
  eater.SetOnEatFn(() => oneat(inst, world));
  addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, Math.random, WORLD_SCALE).SetNocturnal(true);
  addComponent(inst, 'areaaware', AreaAware, world);
  const acid = addComponent(inst, 'acidinfusible', AcidInfusible, scheduler, world.getWatchWorldContent);
  acid.SetFXLevel(1);
  acid.SetMultipliers(CONFIG.acid);
  inst.SetBrain(entity => new MonkeyBrain(entity));
  inst.SetStateGraph(entity => MonkeyStateGraph(entity, scheduler));
  inst.DoPeriodicTask(10, FindTargetOfInterest);
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'timer', Timer, scheduler);
  inst.ListenForEvent('onpickupitem', (inst, data) => OnPickup(inst, data as { item: ItemEntity }));
  inst.ListenForEvent('attacked', OnAttacked);
  inst.phase = followNightmarePhase(inst, world.getWatchWorldContent, TestNightmarePhase);
  inst.ListenForEvent('changearea', TestNightmareArea);
  inst.ListenForEvent('ms_forcenightmarestate', (inst, data) =>
    OnForceNightmareState(inst, data as { duration?: number }),
  );
  MakeHauntablePanic(inst);
  AddHauntableCustomReaction(inst, () => OnCustomHaunt(inst), true, false, true);
  EquipWeapons(inst, world);
  inst.onRemove(() => {
    inst.stopHarass?.();
  });
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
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
function oneat(inst: MonkeyInstance, world: MonkeyWorld) {
  const poopstack = inst.components.inventory.GetItems().find(IsPoop);
  if (!poopstack || (poopstack.components.stackable?.StackSize() ?? 1) < 3) {
    inst.components.inventory.GiveItem(world.spawnItem({ itemId: CONFIG.spawn.prefab, count: 1 }));
  }
}
export function monkeyPrefabs(world: MonkeyWorld): Record<'monkey', PrefabEntityDefinition<MonkeyInstance>> {
  return {
    monkey: {
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      assets: {
        animationArchive: CONFIG.archives[0],
        bank: CONFIG.bank,
        buildArchives: [CONFIG.archives[0], 'frozen.zip'],
      },
      fn: (position, sprites) => fn(world, position, sprites),
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.mass, radius),
        radius: CONFIG.capsule[0],
        followBody: true,
      },
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}
export const monkeyRegistration = {
  create: monkeyPrefabs,
  families: { monkeys: definePrefabIds([CONFIG.prefab], true) },
};
