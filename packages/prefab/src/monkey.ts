import { Thief } from '../../componets/src/thief';
import { ItemEntity } from '@dontstarve-web/inventory';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { Weapon } from '../../componets/src/weapon';
import { Equippable } from '../../componets/src/equippable';
import { SpriteState } from '@dontstarve-web/display';
import {
  createRenderEffect,
  untrack,
  WorldContentKey,
  type ReadonlySignal,
  type WorldPhase,
  GetTime,
} from '@dontstarve-web/signals';
import type { BrainWorld } from '../../behaviours/src/types';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { Drownable } from '../../componets/src/drownable';
import { ErodeAway } from '../../componets/src/erodeaway';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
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
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import { SpawnPrefab } from './SpawnPrefab';

type MonkeyWorld = Pick<PrefabWorldContext, 'physics'> & FootstepWorld & AreaAwareWorld & {};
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
    drownable: Drownable;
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
    const { x, y, z } = inst.getPosition();
    const targets = TheSim.FindEntities(x, y, z, 25 * WORLD_SCALE, ['player'], ['playerghost', 'INLIMBO']);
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
function EquipWeapons(inst: MonkeyInstance) {
  // Lua 77-107: CreateEntity, no registered prefab, world art or save record.
  const make = (name: string, index: 0 | 1) => {
    const item = new ItemEntity({ itemId: name, count: 1 }, undefined, prefab => SpawnPrefab(prefab) as ItemEntity);
    const weapon = addComponent(item, 'weapon', Weapon<ItemEntity>);
    weapon.SetDamage(CONFIG.weapons[index].damage);
    weapon.SetRange(CONFIG.weapons[index].range * WORLD_SCALE);
    if (index === 0) {
      weapon.SetProjectile(CONFIG.projectile, () => SpawnPrefab(CONFIG.projectile, inst.getPosition()));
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
  const { x, y, z } = inst.getPosition();
  for (const monkey of TheSim.FindEntities(x, y, z, 30 * WORLD_SCALE, ['monkey'])) {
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
    ? TheSim.FindEntities(
        ...inst.getPosition().toArray(),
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
/** Lua 221-235. */
function DoFx(inst: MonkeyInstance) {
  inst.SoundEmitter.PlaySound('dontstarve/common/ghost_spawn');

  SpawnPrefab('statue_transition_2', inst.getPosition())?.setScale(0.8, 0.8, 0.8);
  SpawnPrefab('statue_transition', inst.getPosition())?.setScale(0.8, 0.8, 0.8);
}
/** Lua 237-262: shadow_despawn has its own sound, and shadow_trap spawns it itself when it forces the nightmare state. */
function DoForceNightmareFx(inst: MonkeyInstance, isnightmare: boolean) {
  SpawnPrefab('statue_transition_2', inst.getPosition())?.setScale(0.8, 0.8, 0.8);

  if (!isnightmare) {
    const fx = SpawnPrefab('shadow_despawn', inst.getPosition());
    // Lua 250-257: entity:SetParent(platform) moves the fx with the platform, and it stays where it is once that is removed.
    if (fx) {
      inst.GetCurrentPlatform()?.AddPlatformFollower(fx);
    }
  }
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
      if (inst.status.value === 'active') {
        if (inst.sg.hasStateTag('busy') && !inst.sg.hasStateTag('sleeping')) {
          inst.components.timer.StartTimer('forcenightmare', 1);
          return;
        }
        DoForceNightmareFx(inst, false);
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
      DoForceNightmareFx(inst, true);
      SetNightmareMonkey(inst);
    }
    SetNightmareMonkeyLoot(inst, true);
  }
}
function TestNightmarePhase(inst: MonkeyInstance, phase: WorldNightmarePhase) {
  if (!IsForcedNightmare(inst)) {
    if (IsWorldNightmare(inst, phase)) {
      if (inst.components.areaaware.CurrentlyInTag('Nightmare') && !inst.hasTag('nightmare')) {
        DoFx(inst);
        SetNightmareMonkey(inst);
        SetNightmareMonkeyLoot(inst, false);
      }
    } else if (inst.hasTag('nightmare')) {
      DoFx(inst);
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
function CreateBrainWorld(cycle?: ReadonlySignal<WorldPhase>) {
  return {
    get isDay() {
      return cycle ? cycle.value === 'day' : true;
    },
  } satisfies BrainWorld;
}

function fn(world: MonkeyWorld, position: ReadonlyVector3, sprites: SpriteResources) {
  const inst = new MonkeyInstance(
    CONFIG.prefab,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    groundCreep: world.groundCreep,
  });
  inst.AddSoundEmitter();
  // Lua 416, 419
  inst.AddDynamicShadow().SetSize(2, 1.25);
  inst.SetSixFaced();
  inst.AnimState.DeclareAnimationAssets([CONFIG.archives[0]], sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.archives[0]);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.initialLoop);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.acidRain = TheWorld.state.watch(WorldContentKey.IsAcidRaining, stop => inst.onRemove(stop));
  inst.world = CreateBrainWorld(TheWorld.state.watch(WorldContentKey.Cycle, stop => inst.onRemove(stop)));
  MakeMediumBurnableCharacter(inst);
  MakeMediumFreezableCharacter(inst);
  addComponent(inst, 'inventory', Inventory, 15);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'thief', Thief);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
  });
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = CONFIG.walkspeed * WORLD_SCALE;
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetAttackPeriod(CONFIG.period);
  combat.SetRange(CONFIG.range * WORLD_SCALE);
  combat.SetRetargetFunction(CONFIG.retarget, () => retargetfn(inst));
  combat.SetKeepTargetFunction(shouldKeepTarget);
  combat.SetDefaultDamage(CONFIG.damage);
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(CONFIG.health);
  // health.lua SetVal: what leaves no corpse erodes away 2 s after its death.
  const erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
    inst,
  );
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    erosion.start(2);
  });
  inst.onRemove(() => erosion.dispose());
  const spawner = addComponent(
    inst,
    'periodicspawner',
    PeriodicSpawner,
    () => {
      const p = inst.getPosition();
      (SpawnPrefab(CONFIG.spawn.prefab) as ItemEntity).setPosition(p.x, 0, p.z);
      return { spawned: true };
    },
    Math.random,
  );
  spawner.prefab = CONFIG.spawn.prefab;
  spawner.SetRandomTimes(...CONFIG.spawn.times);
  spawner.SetDensityInRange(CONFIG.spawn.density[0] * WORLD_SCALE, CONFIG.spawn.density[1]);
  spawner.SetMinimumSpacing(CONFIG.spawn.spacing * WORLD_SCALE);
  spawner.Start();
  addComponent(inst, 'lootdropper', LootDropper).SetLoot(CONFIG.loot);
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(CONFIG.diet[0]);
  eater.SetOnEatFn(() => oneat(inst));
  addComponent(inst, 'sleeper', Sleeper, Math.random, WORLD_SCALE).SetNocturnal(true);
  addComponent(inst, 'areaaware', AreaAware, world);
  const acid = addComponent(inst, 'acidinfusible', AcidInfusible);
  acid.SetFXLevel(1);
  acid.SetMultipliers(CONFIG.acid);
  // Lua 490
  addComponent(inst, 'drownable', Drownable);
  inst.SetBrain(entity => new MonkeyBrain(entity));
  inst.SetStateGraph(entity => MonkeyStateGraph(entity));
  inst.DoPeriodicTask(10, FindTargetOfInterest);
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'timer', Timer);
  inst.ListenForEvent('onpickupitem', (inst, data) => OnPickup(inst, data as { item: ItemEntity }));
  inst.ListenForEvent('attacked', OnAttacked);
  inst.phase = followNightmarePhase(inst, TestNightmarePhase).phase;
  inst.ListenForEvent('changearea', TestNightmareArea);
  inst.ListenForEvent('ms_forcenightmarestate', (inst, data) =>
    OnForceNightmareState(inst, data as { duration?: number }),
  );
  MakeHauntablePanic(inst);
  AddHauntableCustomReaction(inst, () => OnCustomHaunt(inst), true, false, true);
  EquipWeapons(inst);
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
  return inst;
}
function oneat(inst: MonkeyInstance) {
  const poopstack = inst.components.inventory.GetItems().find(IsPoop);
  if (!poopstack || (poopstack.components.stackable?.StackSize() ?? 1) < 3) {
    inst.components.inventory.GiveItem(SpawnPrefab(CONFIG.spawn.prefab) as ItemEntity);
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
    },
  };
}
export const monkeyRegistration = {
  create: monkeyPrefabs,
  families: { monkeys: definePrefabIds([CONFIG.prefab], true) },
};
