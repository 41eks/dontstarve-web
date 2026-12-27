import { ItemEntity } from '@dontstarve-web/inventory';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import {
  GetTime,
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type WorldPhase,
} from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { BunnymanBrain } from '../../brains/src/bunnymanbrain';
import { BunnymanStateGraph, type BunnymanGraph } from '../../stategraphs/src/SGbunnyman';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { HasMeatInInventoryFor } from '../../componets/src/componentutil';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { Embarker } from '../../componets/src/embarker';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { Named } from '../../componets/src/named';
import { LocoMotor } from '../../componets/src/locomotor';
import { SanityAura } from '../../componets/src/sanityaura';
import { Sleeper } from '../../componets/src/sleeper';
import { SpawnFader } from '../../componets/src/spawnfader';
import { Talker } from '../../componets/src/talker';
import { Timer } from '../../componets/src/timer';
import { Trader } from '../../componets/src/trader';
import type { Burnable } from '../../componets/src/burnable';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import type { Propagator } from '../../componets/src/propagator';
import type { HomeSeeker } from '../../componets/src/homeseeker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { addComponent } from './components';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { BUNNYMAN_CONFIG as CONFIG } from './generated/bunnyman.schema';
import type * as Lua from './generated/bunnyman.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import {
  MakeCharacterPhysics,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
  MakeHauntablePanic,
  WORLD_SCALE,
} from './standardcomponents';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';
import type { FootstepWorld } from './worldtiledefs';

type BunnymanWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder'> &
  FootstepWorld & {
    getWatchWorldContent: GetWatchWorldContent;
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    restoreItem: PrefabWorldContext['restoreItem'];
    dropItem: ConstructorParameters<typeof Inventory>[2];
    spawnItem: NonNullable<ConstructorParameters<typeof Inventory>[3]>;
  };
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const normalArchive = `${CONFIG.build}.zip`;
const beardArchive = `${CONFIG.override[2]}.zip`;
export class BunnymanInstance extends PrefabInstance {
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
    homeseeker?: HomeSeeker<PrefabInstance & { components: { burnable?: Burnable } }>;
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
    timer: Timer;
    talker: Talker;
    acidinfusible: AcidInfusible;
  };
  declare sg: BunnymanGraph;
  declare brain: BunnymanBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  acidRain?: ReadonlySignal<boolean>;
  beardlord?: boolean;
  clearbeardlordtask?: EntityTask;
  stopNightmareTimer?: () => void;
  causeofdeath?: PrefabInstance;
  has_nightmare_state = true;
  _vampireinitialized?: boolean;
  vampire?: boolean;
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
  // conventions-allow instance-method: Transform.SetRotation projects the source four-faced transform onto the sprite.
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}
function CreateBrainWorld(inst: BunnymanInstance, world: BunnymanWorld, cycle: ReadonlySignal<WorldPhase>): BrainWorld {
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return cycle.value === 'day';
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
  };
}
// Lua 38-59
function DoShadowFx(inst: BunnymanInstance, isnightmare: boolean) {
  inst.worldServices?.fx?.spawn('statue_transition_2', inst.getPosition(), [1.2, 1.2, 1.2]);
  if (!isnightmare) {
    // Not ported (Lua 47-55): platform local-space attachment, platform lifecycle.
    inst.worldServices?.spawnPrefab?.('shadow_despawn', inst.getPosition());
  }
}
// Lua 61-68
function IsCrazyGuy(guy?: PrefabInstance): boolean {
  const sanity = guy?.components.sanity;
  return (
    !!sanity &&
    sanity.IsInsanityMode() &&
    sanity.GetPercent() <=
      (guy?.hasTag('dappereffects') ? CONFIG.tuning.DAPPER_BEARDLING_SANITY : CONFIG.tuning.BEARDLING_SANITY)
  );
}
function IsForcedNightmare(inst: BunnymanInstance): boolean {
  return inst.components.timer.TimerExists('forcenightmare');
}
// Lua 70-72
function ontalk(inst: BunnymanInstance) {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/bunnyman/idle_med');
}
// Lua 74-87
function ClearObservedBeardlord(inst: BunnymanInstance) {
  inst.clearbeardlordtask = undefined;
  if (!IsForcedNightmare(inst)) {
    inst.beardlord = undefined;
  }
}
function SetObserverdBeardLord(inst: BunnymanInstance) {
  inst.beardlord = true;
  inst.clearbeardlordtask?.Cancel();
  inst.clearbeardlordtask = inst.DoTaskInTime(5, ClearObservedBeardlord);
}
// Lua 89-104
const OnTimerDone: Lua.OnTimerDone = (inst, data) => {
  if (inst instanceof BunnymanInstance && data?.name === 'forcenightmare') {
    if (!(inst.inlimbo || inst.IsAsleep())) {
      if (inst.sg.hasStateTag('busy') && !inst.sg.hasStateTag('sleeping')) {
        inst.components.timer.StartTimer('forcenightmare', 1);
        return;
      }
      DoShadowFx(inst, false);
    }
    inst.stopNightmareTimer?.();
    inst.stopNightmareTimer = undefined;
    inst.AnimState.SetBuild(normalArchive);
    if (inst.clearbeardlordtask === undefined) {
      inst.beardlord = undefined;
    }
  }
};
// Lua 106-124
function SetForcedBeardLord(inst: BunnymanInstance, duration?: number) {
  if (duration !== undefined) {
    if (inst.components.health.IsDead()) {
      return;
    }
    const t = inst.components.timer.GetTimeLeft('forcenightmare');
    if (t !== undefined) {
      if (t < duration) {
        inst.components.timer.SetTimeLeft('forcenightmare', duration);
      }
      return;
    }
    inst.components.timer.StartTimer('forcenightmare', duration);
  }
  inst.beardlord = true;
  inst.AnimState.SetBuild(beardArchive);
  inst.stopNightmareTimer ??= inst.ListenForEvent('timerdone', OnTimerDone);
}
const OnForceNightmareState: Lua.OnForceNightmareState = (inst, data) => {
  // Lua 126-131
  if (
    inst instanceof BunnymanInstance &&
    data &&
    typeof data === 'object' &&
    'duration' in data &&
    typeof data.duration === 'number'
  ) {
    DoShadowFx(inst, true);
    SetForcedBeardLord(inst, data.duration);
  }
};
// Lua 133-144
function CalcSanityAura(inst: BunnymanInstance, observer: unknown): number {
  if (observer instanceof PrefabInstance && IsCrazyGuy(observer)) {
    SetObserverdBeardLord(inst);
    return -CONFIG.tuning.SANITYAURA_MED;
  } else if (IsForcedNightmare(inst)) {
    return -CONFIG.tuning.SANITYAURA_MED;
  }
  return inst.components.follower.GetLeader() === observer && observer !== undefined
    ? CONFIG.tuning.SANITYAURA_SMALL
    : 0;
}
// Lua 146-159
function ShouldAcceptItem(inst: BunnymanInstance, item: ItemEntity): boolean {
  return (
    item.components.equippable?.equipslot === 'head' ||
    (inst.components.eater.CanEat(item) &&
      // conventions-allow prefab-id-branch: Lua accepts carrots according to follower loyalty.
      ((item.prefab !== 'carrot' && item.prefab !== 'carrot_cooked') ||
        !inst.components.follower.GetLeader() ||
        inst.components.follower.GetLoyaltyPercent() <= CONFIG.tuning.PIG_FULL_LOYALTY_PERCENT))
  );
}
// Lua 161-206
function OnGetItemFromPlayer(inst: BunnymanInstance, giver: unknown, item: ItemEntity) {
  const { inventory, combat, sleeper } = inst.components;
  if (item.components.edible) {
    // conventions-allow prefab-id-branch: carrot is the source loyalty food.
    if (
      (item.prefab === 'carrot' || item.prefab === 'carrot_cooked') &&
      (inventory.GetItems().includes(item) ||
        (item.isRemoved &&
          inventory.GetItems().some(obj => obj.prefab === item.prefab && obj.components.stackable.stacksize > 1)))
    ) {
      if (giver instanceof PrefabInstance && combat.TargetIs(giver)) {
        combat.SetTarget(undefined);
      }
      // Not ported (Lua 183-194): leader:AddFollower, minigame_participator and timed loyalty.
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
// Lua 208-213
function OnRefuseItem(inst: BunnymanInstance) {
  inst.sg.goToState('refuse');
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
}
function IsHost(dude: CombatInst): boolean {
  return dude.hasTag('shadowthrall_parasite_hosted');
}
// Lua 219-234
const OnAttacked: Lua.OnAttacked = (inst, data) => {
  if (inst instanceof BunnymanInstance) {
    const attacker = data.attacker instanceof PrefabInstance ? data.attacker : undefined;
    inst.components.combat.SetTarget(attacker);
    inst.components.combat.ShareTarget(
      attacker,
      30 * WORLD_SCALE,
      IsHost(inst) ? IsHost : dude => dude.prefab === inst.prefab,
      5,
    );
  }
};
const OnNewTarget: Lua.OnNewTarget = (inst, data) => {
  if (inst instanceof BunnymanInstance) {
    inst.components.combat.ShareTarget(
      data.target,
      30 * WORLD_SCALE,
      IsHost(inst) ? IsHost : dude => dude.prefab === inst.prefab,
      5,
    );
  }
};
// Lua 238-258
function NormalRetargetFn(inst: BunnymanInstance) {
  if (!inst.inlimbo) {
    return inst.TheSim.FindEntities(
      inst.getPosition(),
      CONFIG.tuning.PIG_TARGET_DIST * WORLD_SCALE,
      ['_combat', '_health'],
      undefined,
      ['monster', 'player', 'pirate'],
    ).find(guy => {
      const inventory = guy.components.inventory;
      return (
        inst.components.combat.CanTarget(guy) &&
        !inventory?.EquipHasTag('manrabbitscarer') &&
        (guy.hasTag('monster') ||
          guy.hasTag('wonkey') ||
          guy.hasTag('pirate') ||
          (!!inventory &&
            guy.IsNear(inst, CONFIG.tuning.BUNNYMAN_SEE_MEAT_DIST * WORLD_SCALE) &&
            HasMeatInInventoryFor(guy)))
      );
    });
  }
  return undefined;
}
function NormalKeepTargetFn(inst: BunnymanInstance, target: CombatInst) {
  return !target.sg?.hasStateTag('hiding') && inst.components.combat.CanTarget(target);
}
// Not ported (Lua 264-275): giveupstring and battlecry, Combat speech tables.
function GetStatus(inst: BunnymanInstance) {
  return inst.components.follower.GetLeader() ? 'FOLLOWER' : undefined;
}
// Lua 281-296
function LootSetupFunction(lootdropper: LootDropper) {
  const inst = lootdropper.inst;
  if (inst instanceof BunnymanInstance) {
    const guy = inst.causeofdeath;
    const leader = guy?.components.follower?.GetLeader();
    if (IsForcedNightmare(inst)) {
      lootdropper.SetLoot(CONFIG.forcedLoot);
    } else if (IsCrazyGuy(leader instanceof PrefabInstance ? leader : guy)) {
      lootdropper.SetLoot(CONFIG.beardlordLoot);
    } else {
      lootdropper.ClearRandomLoot();
      for (const [prefab, weight] of CONFIG.loot) {
        lootdropper.AddRandomLoot(prefab, weight);
      }
      lootdropper.numrandomloot = CONFIG.randomLootCount;
    }
  }
}
const OnLoad: NonNullable<PrefabInstance['OnLoad']> = (inst, data) => {
  if (inst instanceof BunnymanInstance) {
    inst._vampireinitialized = data?._vampireinitialized;
    inst.vampire = data?.vampire;
    if (IsForcedNightmare(inst)) {
      SetForcedBeardLord(inst);
    }
  }
};
const OnSave: NonNullable<PrefabInstance['OnSave']> = (inst, data) => {
  if (inst instanceof BunnymanInstance) {
    if (inst._vampireinitialized !== undefined) {
      data._vampireinitialized = inst._vampireinitialized;
    }
    if (inst.vampire !== undefined) {
      data.vampire = inst.vampire;
    }
  }
};
// Not ported (Lua 304-330): rabbit king membership/loyalty and chasing its target.
function ShouldAggro(_inst: BunnymanInstance, target: CombatInst) {
  return !(target.hasTag('rabbitking_manrabbit') || target.hasTag('rabbitking'));
}
// Lua 346-519. The manager supplies position, world and archive cache to the Lua constructor.
function fn(world: BunnymanWorld, position: ReadonlyVector3, sprites: SpriteResources) {
  const inst = new BunnymanInstance(
    CONFIG.prefab,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.setPosition(position.x, position.y, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    restoreItem: world.restoreItem,
    groundMap: world.groundMap,
    groundCreep: world.groundCreep,
  });
  inst.AddSoundEmitter();
  // Lua 352, 359
  inst.AddDynamicShadow().SetSize(1.5, 0.75);
  inst.AnimState.DeclareAnimationAssets(CONFIG.animationArchives, sprites.archives);
  inst.AnimState.SetBuild(normalArchive);
  inst.setRotation(0);
  inst.setScale(...CONFIG.scale);
  for (const tag of CONFIG.tags.slice(0, 6)) {
    inst.addTag(tag);
  }
  inst.AnimState.SetBank(CONFIG.bank);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.initialLoop);
  for (const layer of CONFIG.hidden) {
    inst.sprite.hideLayer(layer);
  }
  // Not ported (Lua 376): observer-specific client build override, requires a viewer-bound display declaration.
  for (const tag of CONFIG.tags.slice(6)) {
    inst.addTag(tag);
  }
  const talker = addComponent(inst, 'talker', Talker);
  talker.fontsize = CONFIG.talkerFontsize;
  talker.offset = [CONFIG.talkerOffset.x, CONFIG.talkerOffset.y, CONFIG.talkerOffset.z];
  // Not ported (Lua 387-389): font selection, MakeChatter.
  addComponent(inst, 'spawnfader', SpawnFader);
  inst.removeTag('_named');
  inst.ListenForEvent('ontalk', () => ontalk(inst));
  const cycle = world.getWatchWorldContent(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst.acidRain = world.getWatchWorldContent(WorldContentKey.IsAcidRaining, stop => inst.onRemove(stop));
  inst.world = CreateBrainWorld(inst, world, cycle);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
    pathfinder: world.pathfinder,
  });
  locomotor.runspeed = CONFIG.startingRun * WORLD_SCALE;
  locomotor.walkspeed = CONFIG.startingWalk * WORLD_SCALE;
  locomotor.SetAllowPlatformHopping(true);
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
  // Not ported (Lua 412-414): drownable, bloomer.
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(...CONFIG.diet);
  eater.SetCanEatRaw();
  const combat = addComponent(inst, 'combat', Combat);
  combat.hiteffectsymbol = CONFIG.hitEffectSymbol;
  // Not ported (Lua 424-427): combat replica panic_thresh and speech string callbacks.
  combat.SetShouldAggroFn((_, target) => ShouldAggro(inst, target));
  MakeMediumBurnableCharacter(inst, CONFIG.hitEffectSymbol);
  const named = addComponent(inst, 'named', Named);
  named.possiblenames = CONFIG.names;
  named.PickNewName();
  addComponent(inst, 'follower', Follower<PrefabInstance>).maxfollowtime = CONFIG.maxfollowtime;
  const health = addComponent(inst, 'health', Health, undefined);
  health.StartRegen(...CONFIG.regen);
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
    inst,
  );
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });
  inst.onRemove(() => inst.erosion.dispose());
  addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetLootSetupFn(LootSetupFunction);
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'timer', Timer, ['forcenightmare']);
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
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, Math.random, WORLD_SCALE);
  sleeper.watchlight = true;
  MakeMediumFreezableCharacter(inst, 'pig_torso');
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);
  const acid = addComponent(inst, 'acidinfusible', AcidInfusible, world.getWatchWorldContent);
  acid.SetFXLevel(CONFIG.acidLevel);
  acid.SetMultipliers(CONFIG.acidMultipliers);
  acid.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites));
  inst.ListenForEvent('attacked', OnAttacked);
  inst.ListenForEvent('newcombattarget', OnNewTarget);
  sleeper.SetResistance(CONFIG.resistance);
  sleeper.SetNocturnal(true);
  combat.SetDefaultDamage(CONFIG.damage);
  combat.SetAttackPeriod(CONFIG.period);
  combat.SetKeepTargetFunction((_, target) => NormalKeepTargetFn(inst, target));
  combat.SetRetargetFunction(CONFIG.retarget, () => NormalRetargetFn(inst));
  locomotor.runspeed = CONFIG.run * WORLD_SCALE;
  locomotor.walkspeed = CONFIG.walk * WORLD_SCALE;
  health.SetMaxHealth(CONFIG.health);
  MakeHauntablePanic(inst);
  inst.SetBrain(entity => new BunnymanBrain(entity));
  inst.SetStateGraph(entity => BunnymanStateGraph(entity));
  inst.ListenForEvent('ms_forcenightmarestate', OnForceNightmareState);
  inst.OnLoad = OnLoad;
  inst.OnSave = OnSave;
  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status !== shownStatus) {
        shownStatus = status;
        untrack(() => {
          if (status === 'asleep') {
            inst.animstate.pause();
          } else if (status === 'active') {
            inst.animstate.resume();
          }
        });
      }
    }),
  );
  return inst;
}
export function bunnymanPrefabs(world: BunnymanWorld): Record<'bunnyman', PrefabEntityDefinition<BunnymanInstance>> {
  return {
    bunnyman: {
      assets: {
        animationArchive: CONFIG.animations[0],
        bank: CONFIG.bank,
        buildArchives: [normalArchive, beardArchive, 'frozen.zip'],
      },
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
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
export const bunnymanRegistration = {
  create: bunnymanPrefabs,
  families: { bunnymen: definePrefabIds([CONFIG.prefab], true) },
};
