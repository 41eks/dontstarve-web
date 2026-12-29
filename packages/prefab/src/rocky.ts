import { ItemEntity } from '@dontstarve-web/inventory';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import {
  GetTime,
  WorldContentKey,
  createRenderEffect,
  untrack,
  type GetWatchWorldContent,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { RockyBrain } from '../../brains/src/rockybrain';
import { RockyStateGraph, type RockyGraph } from '../../stategraphs/src/SGrocky';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, isValidInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { HerdMember } from '../../componets/src/herdmember';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { Scaler } from '../../componets/src/scaler';
import { Sleeper, StandardSleepChecks, StandardWakeChecks } from '../../componets/src/sleeper';
import { SpawnFader } from '../../componets/src/spawnfader';
import { Timer } from '../../componets/src/timer';
import { Trader } from '../../componets/src/trader';
import { EfficientUser } from '../../componets/src/efficientuser';
import { COLLISION } from '../../componets/src/physicsState';
import { Workable, type Worker } from '../../componets/src/workable';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import { addComponent, removeComponent } from './components';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { ROCKY_CONFIG as CONFIG } from './generated/rocky.schema';
import type * as Lua from './generated/rocky.schema';
import { herdSpawn, type HerdInstance } from './herds';
import { POPULATING, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  AddHauntableCustomReaction,
  CHARACTER_COLLISION_MASK,
  MakeCharacterPhysics,
  MakeHauntablePanic,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

export const ROCKY_ID = CONFIG.prefab;
const { tuning, colours } = CONFIG;
// Lua 27-31
const SHADOW_SIZE = CONFIG.shadow;
const GROWTH_PERIOD = 60;
const { mass: MASS, radius: RADIUS } = CONFIG.physics;
const BOULDER_RADIUS = 1.2;

export type RockyWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'groundMap'> &
  Required<Pick<PrefabWorldContext, 'player'>> & {
    spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
    getWatchWorldContent: GetWatchWorldContent;
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
    restoreItem: PrefabWorldContext['restoreItem'];
    dropItem: ConstructorParameters<typeof Inventory>[2];
    spawnItem: NonNullable<ConstructorParameters<typeof Inventory>[3]>;
  };

const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]] as const),
);
export const ROCKY_ART = {
  animationArchive: CONFIG.animationArchives[0],
  buildArchives: [CONFIG.buildArchive, 'frozen.zip'],
  bank: CONFIG.bank,
};

/** prefabs/rocky.lua: the rock lobster. */
export class RockyInstance extends PrefabInstance {
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    spawnfader: SpawnFader;
    acidinfusible: AcidInfusible;
    combat: Combat;
    eater: Eater;
    follower: Follower<PrefabInstance>;
    health: Health;
    herdmember: HerdMember<HerdInstance>;
    inspectable: Inspectable;
    inventory: Inventory;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    scaler: Scaler<RockyInstance>;
    sleeper: Sleeper;
    timer: Timer;
    trader: Trader;
    /** Only while it is a boulder. */
    workable?: Workable<RockyInstance>;
    hauntable: Hauntable;
  };
  declare sg: RockyGraph;
  declare brain: RockyBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  world!: BrainWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  /** TheWorld.state.isacidraining. */
  isacidraining!: ReadonlySignal<boolean>;
  colour_idx!: number;
  sizeupdatetask?: EntityTask;
  /** sizeupdatetask.taskdt: the task's period. */
  sizeupdatetaskdt!: number;
  /** Whether its shell is closed and can be mined. */
  isboulder?: boolean;
  displaynamefn!: Lua.DisplayNameFn;
  SetBoulderState!: Lua.SetBoulderState;
  /** Transform:SetNoFaced() or SetFourFaced(), whichever came last. */
  private nofaced = false;
  // conventions-allow instance-method: simulation clock for BrainInst.
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source.
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript death callback; inventory.lua drops everything on "death".
  DropDeathLoot() {
    this.components.inventory.DropEverything();
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: default EntityScript death level.
  GetDeathLootLevel() {
    return 0;
  }
  // conventions-allow instance-method: Transform.SetFourFaced projects the rotation onto the sprite.
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    if (!this.nofaced) {
      this.sprite.setFacingRotation(degrees, CONFIG.facings);
    }
  }
  // conventions-allow instance-method: Transform:SetNoFaced; its clips draw every facing alike.
  SetNoFaced() {
    this.nofaced = true;
    this.sprite.setFacing(0);
  }
  // conventions-allow instance-method: Transform:SetFourFaced.
  SetFourFaced() {
    this.nofaced = false;
    this.sprite.setFacingRotation(this.transform.rotation, CONFIG.facings);
  }
  // conventions-allow instance-method: inst.IsTargetFightingBoss, which the brain and the graph ask.
  IsTargetFightingBoss(): boolean {
    return IsTargetFightingBoss(this) === true;
  }
}

// Lua 36-38: StandardSleepChecks instead of DefaultSleepTest so we can skip phase checks
const ShouldSleep: Lua.ShouldSleep = luaFunction(
  'ShouldSleep',
  (inst: RockyInstance) =>
    StandardSleepChecks(inst) && inst.components.sleeper.GetTimeAwake() > tuning.TOTAL_DAY_TIME * 2,
);

// Lua 40-42
const ShouldWake: Lua.ShouldWake = luaFunction(
  'ShouldWake',
  (inst: RockyInstance) =>
    StandardWakeChecks(inst) && inst.components.sleeper.GetTimeAsleep() > tuning.TOTAL_DAY_TIME * 0.5,
);

// Lua 44-45
const PARASITE_SHARE_TAGS = ['_combat', 'shadowthrall_parasite_hosted'];
const ROCKY_SHARE_TAGS = ['_combat', 'rocky'];
// Lua 46-54
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: RockyInstance, data): void => {
  inst.components.combat.SetTarget(data.attacker);

  if (inst.hasTag('shadowthrall_parasite_hosted')) {
    inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(20), undefined, 10, PARASITE_SHARE_TAGS);
  } else {
    inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(20), undefined, 2, ROCKY_SHARE_TAGS);
  }
});

// Lua 56-68
const grow: Lua.grow = luaFunction('grow', (inst: RockyInstance, dt: number): boolean => {
  if (inst.components.scaler.scale < tuning.ROCKY_MAX_SCALE) {
    const new_scale = Math.min(inst.components.scaler.scale + tuning.ROCKY_GROW_RATE * dt, tuning.ROCKY_MAX_SCALE);
    inst.components.scaler.SetScale(new_scale);

    return true;
  } else {
    return false;
  }
});

// Lua 70-82. Not ported (Lua 73-80): the acid rain immune biomes of Map:CanPointHaveAcidRain and acidlevel's ticks; acid
// rain falls everywhere, so the smoke's level stays what the constructor sets.

// Lua 84-128. The dt of OnLongUpdate is not ported (Lua 89-99, 122-126): there is no LongUpdate, so each run is one step.
const on_size_update: Lua.on_size_update = luaFunction('on_size_update', (inst: RockyInstance): void => {
  if (inst.sizeupdatetask) {
    const taskdt = inst.sizeupdatetaskdt;
    if (!inst.components.rainimmunity && inst.isacidraining.value) {
      if (inst.components.scaler.scale > tuning.ROCKY_MIN_SCALE) {
        const new_scale = Math.max(
          inst.components.scaler.scale - tuning.ROCKY_ACIDRAIN_SHRINK_RATE * taskdt,
          tuning.ROCKY_MIN_SCALE,
        );
        inst.components.scaler.SetScale(new_scale);
      } else {
        inst.sizeupdatetask.Cancel();
        inst.sizeupdatetask = undefined;
      }
    } else if (!grow(inst, GROWTH_PERIOD)) {
      inst.sizeupdatetask.Cancel();
      inst.sizeupdatetask = undefined;
    }
  }
});

// Lua 130-141
const applyscale: Lua.applyscale = luaFunction('applyscale', (inst: RockyInstance, scale: number): void => {
  inst.components.combat.SetDefaultDamage(tuning.ROCKY_DAMAGE * scale);
  inst.components.combat.SetRange(
    dstUnitsToWorld(tuning.ROCKY_ATTACK_RANGE * scale),
    dstUnitsToWorld(tuning.ROCKY_HIT_RANGE * scale),
  );

  const percent = inst.components.health.GetPercent();
  inst.components.health.SetMaxHealth(tuning.ROCKY_HEALTH * scale);
  inst.components.health.SetPercent(percent);

  inst.DynamicShadow!.SetSize(SHADOW_SIZE[0] * scale, SHADOW_SIZE[1] * scale);

  inst.physics.SetCapsule((inst.isboulder ? BOULDER_RADIUS : RADIUS) * scale, 1);
});

// Lua 143-151
const OnGrowthStateDirty: Lua.OnGrowthStateDirty = luaFunction('OnGrowthStateDirty', (inst: RockyInstance): void => {
  if (!inst.sizeupdatetask) {
    // If acid rain starts or stops, queue up a check for whether
    // we should start growing or shrinking again.
    const dt = GROWTH_PERIOD + Math.random() * 10;
    inst.sizeupdatetask = inst.DoPeriodicTask(dt, () => on_size_update(inst, dt));
    inst.sizeupdatetaskdt = dt;
  }
});

// Lua 153-161. Their UpdateAcidComponents is not ported, as above.
const OnInfuse: Lua.OnInfuse = luaFunction('OnInfuse', inst => OnGrowthStateDirty(inst));
const OnUninfuse: Lua.OnUninfuse = luaFunction('OnUninfuse', inst => OnGrowthStateDirty(inst));

// Not ported (Lua 163-212): SetNitre, ClearNitre, OnAcidLevelDelta, OnStopIsAcidRaining and OnOverrideAcidRainTick, the
// nitre it grows as its acidlevel rises; acidlevel's rain ticks are not ported, so the level never changes.

// Lua 214-216
const ShouldAcceptItem: Lua.ShouldAcceptItem = luaFunction(
  'ShouldAcceptItem',
  (_inst: RockyInstance, item: ItemEntity) =>
    item.components.edible !== undefined && item.components.edible.foodtype === 'ELEMENTAL',
);

// Lua 218-251
const OnGetItemFromPlayer: Lua.OnGetItemFromPlayer = luaFunction(
  'OnGetItemFromPlayer',
  (inst: RockyInstance, giver: PrefabInstance, item: ItemEntity): void => {
    const { combat, follower, inventory, sleeper } = inst.components;
    if (
      item.components.edible !== undefined &&
      item.components.edible.foodtype === 'ELEMENTAL' &&
      item.components.inventoryitem !== undefined &&
      //make sure it didn't drop due to pockets full
      ((item.components.inventoryitem.GetGrandOwner() as unknown) === inst ||
        //could be merged into a stack
        (!item.isValid() &&
          inventory
            .GetItems()
            .some(obj => obj.prefab === item.prefab && (obj.components.stackable?.stacksize ?? 1) > 1)))
    ) {
      if (combat.TargetIs(giver)) {
        combat.SetTarget(undefined);
      } else if (giver.components.leader !== undefined) {
        // Not ported (Lua 126): giver.components.minigame_participator; there are no minigames.
        giver.PushEvent('makefriend');
        giver.components.leader.AddFollower(inst);
        follower.AddLoyaltyTime(
          giver.hasTag('polite') ? tuning.ROCKY_LOYALTY + tuning.ROCKY_POLITENESS_LOYALTY_BONUS : tuning.ROCKY_LOYALTY,
        );
        inst.sg.goToState('rocklick');
      }
    }

    if (sleeper.IsAsleep()) {
      sleeper.WakeUp();
    }
  },
);

// Lua 253-258
const OnRefuseItem: Lua.OnRefuseItem = luaFunction('OnRefuseItem', (inst: RockyInstance): void => {
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
  inst.PushEvent('refuseitem');
});

// AnimState:SetMultColour(unpack(colours[colour_idx])), for Lua 164 and 224.
const SetColour = (inst: RockyInstance): void => inst.sprite.setMultColour([...colours[inst.colour_idx - 1]]);

// Lua 260-262
const onsave: Lua.onsave = luaFunction('onsave', (inst: RockyInstance, data): void => {
  data.colour = inst.colour_idx;
});

// Lua 264-274
const onload: Lua.onload = luaFunction('onload', (inst: RockyInstance, data): void => {
  if (!data) {
    return;
  }

  if (data.colour !== undefined) {
    if (colours[data.colour - 1] !== undefined) {
      inst.colour_idx = data.colour;
      SetColour(inst);
    }
  }
});

// Lua 276-290
const CustomOnHaunt: Lua.CustomOnHaunt = luaFunction('CustomOnHaunt', (inst: RockyInstance): boolean => {
  if (Math.random() <= tuning.HAUNT_CHANCE_OCCASIONAL) {
    grow(inst, GROWTH_PERIOD);
    inst.components.hauntable.SetHauntValueForHaunt(tuning.HAUNT_MEDIUM);
    if (inst.sizeupdatetask) {
      inst.sizeupdatetask.Cancel();
      inst.sizeupdatetask = undefined;
      OnGrowthStateDirty(inst);
    }
    return true;
  } else {
    return false;
  }
});

// Lua 292-325
const OnWork: Lua.OnWork = luaFunction(
  'OnWork',
  (inst: RockyInstance, _worker: Worker, _workleft: number, numworks: number): void => {
    const worker = _worker as PrefabInstance;
    if (
      numworks > 0 &&
      worker?.components.combat !== undefined &&
      !('explosive' in worker.components) //explosives will do work + combat already
    ) {
      //convert work to attack damage; guard against double depletion on tool.
      const tool = worker.components.inventory?.GetEquippedItem('hand') ?? undefined;
      let efficientuser: EfficientUser | undefined;
      if (tool) {
        efficientuser = worker.components.efficientuser;
        if (efficientuser === undefined) {
          addComponent(worker, 'efficientuser', EfficientUser);
        }
        worker.components.efficientuser!.AddMultiplier('ATTACK', 0, inst, 'rockyshieldmining');
      }

      inst.components.health.SetAbsorptionAmount(0);
      worker.components.combat.DoAttack(inst, tool);
      if (inst.isboulder) {
        inst.components.health.SetAbsorptionAmount(tuning.ROCKY_ABSORB);
      }
      if (inst.sg.stateName === 'shield') {
        inst.components.health.StartRegen(tuning.ROCKY_REGEN_AMOUNT, tuning.ROCKY_REGEN_PERIOD, true);
      }

      if (tool) {
        if (efficientuser) {
          efficientuser.RemoveMultiplier('ATTACK', inst, 'rockyshieldmining');
        } else {
          removeComponent(worker, 'efficientuser');
        }
      }
    }
  },
);

// Lua 327-334. Not ported (Lua 329-333): the nitre of an acid-grown one, as above.
const OnWorkFinished: Lua.OnWorkFinished = luaFunction('OnWorkFinished', (inst: RockyInstance): void => {
  inst.PushEventImmediate('breakshield');
});

// Lua 336-378
const SetBoulderState: Lua.SetBoulderState = luaFunction(
  'SetBoulderState',
  (inst: RockyInstance, enable: boolean): void => {
    if (enable) {
      if (!inst.isboulder) {
        inst.addTag('nogelblob');
        inst.isboulder = true;

        inst.components.trader.Disable();
        inst.components.health.SetAbsorptionAmount(tuning.ROCKY_ABSORB);

        const workable = addComponent(inst, 'workable', Workable<RockyInstance>);
        workable.SetWorkAction('MINE');
        workable.SetWorkLeft(4);
        workable.SetOnWorkCallback(OnWork);
        workable.SetOnFinishCallback(OnWorkFinished);

        inst.physics.SetMass(0);
        inst.physics.SetCollisionMask(COLLISION.CHARACTERS, COLLISION.GIANTS);
        inst.physics.SetCapsule(BOULDER_RADIUS * inst.components.scaler.scale, 1);
      }
    } else if (inst.isboulder) {
      inst.removeTag('nogelblob');
      inst.isboulder = false;

      inst.components.trader.Enable();
      inst.components.health.SetAbsorptionAmount(0);

      removeComponent(inst, 'workable');

      inst.physics.SetMass(MASS);
      inst.physics.SetCollisionMask(...CHARACTER_COLLISION_MASK);
      inst.physics.SetCapsule(RADIUS * inst.components.scaler.scale, 1);
    }
  },
);

// Lua 380-403
const KEEP_TARGET_FIGHTING_BOSS_TIME = 6;
const IsTargetFightingBoss: Lua.IsTargetFightingBoss = luaFunction(
  'IsTargetFightingBoss',
  (inst: RockyInstance): boolean | undefined => {
    const target = inst.components.combat.target;
    const combat = target?.components.combat;
    if (combat) {
      const targettarget = combat.target;
      if (targettarget) {
        return targettarget.prefab === 'rocky_boss';
      }
      const targetlasttarget = combat.lasttargetGUID;
      if (
        targetlasttarget !== undefined &&
        isValidInst(targetlasttarget) &&
        targetlasttarget.prefab === 'rocky_boss' &&
        !targetlasttarget.components.health?.IsDead()
      ) {
        if (GetTime() - (combat.laststartattacktime ?? 0) < KEEP_TARGET_FIGHTING_BOSS_TIME) {
          return true;
        }
        if (targetlasttarget.components.combat?.target === target) {
          return true;
        }
      }
    }
    return undefined;
  },
);

// Lua 407-411. Not ported: "ACID" of the nitre growth, as above.
const GetStatus: Lua.GetStatus = luaFunction('GetStatus', (inst: RockyInstance) =>
  inst.components.workable !== undefined ? 'BOULDER' : undefined,
);

// Lua 413-415
const OnNewCombatTarget: Lua.OnNewCombatTarget = luaFunction(
  'OnNewCombatTarget',
  (inst: RockyInstance, _data): void => {
    inst.components.timer.PauseTimer('bouldercd');
  },
);

// Lua 417-422. Lua's SetTimeLeft here lacks the timer's name, so it finds no timer and does nothing.
const OnDroppedTarget: Lua.OnDroppedTarget = luaFunction('OnDroppedTarget', (inst: RockyInstance): void => {
  if (!inst.IsAsleep()) {
    inst.components.timer.ResumeTimer('bouldercd');
  }
});

// Lua 424-426
const OnEntityWake: Lua.OnEntityWake = luaFunction('OnEntityWake', (inst: RockyInstance): void => {
  inst.components.timer.ResumeTimer('bouldercd');
});

// Lua 428-430
const OnEntitySleep: Lua.OnEntitySleep = luaFunction('OnEntitySleep', (inst: RockyInstance): void => {
  inst.components.timer.PauseTimer('bouldercd');
});

// Lua 432-434: STRINGS.NAMES.ROCKY_BOULDER.
const DisplayNameFn: Lua.DisplayNameFn = luaFunction('DisplayNameFn', (inst: RockyInstance) =>
  inst.hasTag('MINE_workable') ? 'ROCKY_BOULDER' : undefined,
);

/** health.lua SetVal's erosion of a dead rocky that leaves no corpse, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: RockyInstance): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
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

// Lua 186-320
function fn(world: RockyWorld, position: ReadonlyVector3, sprites: SpriteResources): RockyInstance {
  const clip = CONFIG.clips[CONFIG.initialClip].name;
  const inst = new RockyInstance(CONFIG.prefab, new SpriteState({ name: clip, billboard: true }));
  inst.setPosition(position.x, position.y, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    restoreItem: world.restoreItem,
    groundMap: world.groundMap,
    player: world.player,
    spawnPrefab: world.spawnPrefab,
  });

  // Lua 189-197. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 192, 214
  inst.AddDynamicShadow().SetSize(...SHADOW_SIZE);
  inst.setRotation(0);

  // Lua 199-208
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 210-212
  inst.AnimState.DeclareAnimationAssets(CONFIG.animationArchives.slice(0, 1), sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.buildArchive);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);
  inst.AnimState.PlayAnimation(clip, CONFIG.initialLoop);

  // Lua 216
  addComponent(inst, 'spawnfader', SpawnFader);

  // Lua 223-224
  inst.colour_idx = Math.floor(Math.random() * colours.length) + 1;
  SetColour(inst);

  // Lua 227-230
  inst.isacidraining = world.getWatchWorldContent(WorldContentKey.IsAcidRaining, stop => inst.onRemove(stop));
  const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible, world.getWatchWorldContent);
  acidinfusible.SetFXLevel(CONFIG.acidFxLevel);
  acidinfusible.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites));
  acidinfusible.SetOnInfuseFn(() => OnInfuse(inst));
  acidinfusible.SetOnUninfuseFn(() => OnUninfuse(inst));

  // Lua 233-236
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRange(dstUnitsToWorld(tuning.ROCKY_ATTACK_RANGE), dstUnitsToWorld(tuning.ROCKY_HIT_RANGE));
  // Not ported: combat:SetHitArc(TUNING.DEFAULT_HIT_ARC); combat.ts has no hit arc.
  combat.SetDefaultDamage(CONFIG.combat.damage);

  // Lua 239-240
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(...CONFIG.diet);

  // Lua 243-244
  const follower = addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) =>
    inst.IsNear(leader, distance),
  );
  follower.maxfollowtime = CONFIG.maxfollowtime;

  // Lua 247-248
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(CONFIG.health);
  BindDeathFadeAndClock(inst);

  // Lua 251-252
  const herdmember = addComponent(inst, 'herdmember', HerdMember, herdSpawn(world.spawnPrefab));
  herdmember.SetHerdPrefab(CONFIG.herdprefab);

  // Lua 255
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  // Lua 258
  addComponent(inst, 'inventory', Inventory, 15, world.dropItem, world.spawnItem);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);

  // Lua 261
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 264-268. Not ported (Lua 267): pathcaps { ignorecreep = false }, the path finder's default.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.SetSlowMultiplier(CONFIG.slowMultiplier);
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = dstUnitsToWorld(tuning.ROCKY_WALK_SPEED);
  locomotor.runspeed = dstUnitsToWorld(tuning.ROCKY_WALK_SPEED);

  // Lua 271-272
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetLoot(CONFIG.loot);

  // Lua 275-276
  const scaler = addComponent(inst, 'scaler', Scaler<RockyInstance>);
  scaler.OnApplyScale = applyscale;

  // Lua 279-282
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, Math.random, WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeperResistance);
  sleeper.SetWakeTest(() => ShouldWake(inst));
  sleeper.SetSleepTest(() => ShouldSleep(inst));

  // Lua 285-289
  const trader = addComponent(inst, 'trader', Trader);
  trader.SetAcceptTest((_inst, item) => item instanceof ItemEntity && ShouldAcceptItem(inst, item));
  trader.SetOnAccept((_inst, giver, item) => {
    if (item instanceof ItemEntity) {
      OnGetItemFromPlayer(inst, giver as PrefabInstance, item);
    }
  });
  trader.SetOnRefuse((_inst, _giver, item) => OnRefuseItem(inst, item as PrefabInstance));
  trader.deleteitemonaccept = false;

  // Lua 551-554
  const timer = addComponent(inst, 'timer', Timer);
  if (!POPULATING) {
    timer.StartTimer('bouldercd', 15 + Math.random() * 15);
  }

  // Not ported (Lua 556-562): acidlevel and its callbacks, as above.

  // Lua 292-293
  MakeHauntablePanic(inst);
  AddHauntableCustomReaction(
    inst,
    (_inst, haunter) => CustomOnHaunt(inst, haunter as PrefabInstance),
    true,
    false,
    true,
  );

  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;

  // Set before the graph and the brain, which call it.
  inst.SetBoulderState = SetBoulderState;
  inst.displaynamefn = DisplayNameFn;

  // Lua 572-573
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });
  inst.SetBrain(entity => new RockyBrain(entity));
  inst.SetStateGraph(entity => RockyStateGraph(entity));

  // Lua 300-302
  inst.ListenForEvent('attacked', (_inst, data) => OnAttacked(inst, data));
  inst.ListenForEvent('gainrainimmunity', () => OnGrowthStateDirty(inst));
  inst.ListenForEvent('loserainimmunity', () => OnGrowthStateDirty(inst));
  inst.ListenForEvent('newcombattarget', (_inst, data) => OnNewCombatTarget(inst, data));
  inst.ListenForEvent('droppedtarget', () => OnDroppedTarget(inst));

  // Lua 305-306
  OnGrowthStateDirty(inst);
  scaler.SetScale(tuning.ROCKY_MIN_SCALE);

  // Not ported: inst.OnLongUpdate = on_size_update, there is no LongUpdate; inst.IsMaxSize, which only rocky_boss asks.

  // Lua 311-312
  inst.OnSave = (_inst, data) => onsave(inst, data as Parameters<typeof onsave>[1]);
  inst.OnLoad = (_inst, data) => onload(inst, data);

  return inst;
}

export function rockyPrefabs(world: RockyWorld): Record<typeof ROCKY_ID, PrefabEntityDefinition<RockyInstance>> {
  return {
    [ROCKY_ID]: {
      assets: ROCKY_ART,
      // Each rocky draws with its own colour, and spawnfader's opacity.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      fn: (position, sprites) => fn(world, position, sprites),
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const rockyRegistration = {
  create: rockyPrefabs,
  families: { rockies: definePrefabIds([ROCKY_ID], true) },
};
