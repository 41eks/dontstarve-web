import { Vector3 } from 'three';
import { ItemEntity } from '@dontstarve-web/inventory';
import {
  createMemo,
  createRenderEffect,
  untrack,
  watchSignal,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import { fourFacingFromRotation } from '@dontstarve-web/animation/facing';
import { addComponent } from './components';
import type { EntityTask } from './prefabInstance';
import { AnimState } from '../../componets/src/animstate';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { Cookable } from '../../componets/src/cookable';
import { Eater } from '../../componets/src/eater';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor, type LocoMotorInst, type LocoMotorPathfinder } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import { SanityAura } from '../../componets/src/sanityaura';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import { Freezable } from '../../componets/src/freezable';
import { RabbitBrain, type RabbitBrainInst } from '../../brains/src/rabbitbrain';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { RabbitStateGraph, type RabbitStateInst } from '../../stategraphs/src/SGrabbit';
import { RABBIT_CONFIG } from './generated/rabbit.schema';
import type * as RabbitLua from './generated/rabbit.schema';
import type { ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import { groundLootSpawner } from './groundPrefab';
import { spawnWorldItem } from './worldContext';
import { MakeCharacterPhysics, MakeTinyFreezableCharacter, WORLD_SCALE } from './standardcomponents';

const CONFIG = RABBIT_CONFIG;
export const RABBIT_ID = CONFIG.prefab;
export const RABBIT_PERISH_TIME = CONFIG.perishTime;
/** SGrabbit's animover timing: the clip lengths the generator read from the bank's anim.bin. */
const RABBIT_ANIMATION_LENGTHS: ReadonlyMap<string, number> = new Map(Object.entries(CONFIG.clipSeconds));
/** inventoryitem:ChangeImageName's images: both are in images/inventoryimages.xml. */
const INVENTORY_ATLAS = 'images/inventoryimages.xml';

/** TheWorld as the rabbits reach it: the walkable ground, its pathfinder and the camera heading their facing follows. */
export interface RabbitWorld {
  readonly cameraHeading: ReadonlySignal<number>;
  isWalkable(position: Vector3): boolean;
  /** TheWorld.Pathfinder. */
  readonly pathfinder?: LocoMotorPathfinder;
}

type RabbitSounds = typeof CONFIG.sounds | typeof CONFIG.winterSounds;

type RabbitComponents = ItemEntity['components'] & {
  locomotor: LocoMotor;
  eater: Eater;
  sanityaura: SanityAura;
  knownlocations: KnownLocations;
  timer: Timer;
  health: Health;
  lootdropper: LootDropper;
  combat: Combat;
  burnable: Burnable;
  propagator: Propagator;
  freezable: Freezable;
  inspectable: Inspectable;
  sleeper?: Sleeper;
  hauntable: Hauntable;
  cookable: Cookable<RabbitInstance, unknown, RabbitObserver | undefined>;
};

/** IsCrazyGuy's guy: a chef, murderer or incinerating doer, read through its sanity. */
export interface RabbitObserver {
  hasTag(tag: string): boolean;
  readonly components: { readonly sanity?: { IsInsanityMode(): boolean; GetPercent(): number } };
}

/**
 * rabbit.lua's inst: an inventory item whose stategraph (SGrabbit.lua) and brain (rabbitbrain.lua) are its own.
 * Not ported: the beardling (shadow_trap's ms_forcenightmarestate, the forcenightmare timer and the insane observer's
 * clientside build and image overrides), the beardling loot and sanity aura, drownable, DynamicShadow:SetSize (no
 * prefab ports it) and the quagmire branch.
 */
export class RabbitInstance extends ItemEntity implements RabbitBrainInst, RabbitStateInst, LocoMotorInst {
  declare readonly components: RabbitComponents;
  declare brain: RabbitBrain | undefined;
  world!: BrainWorld & { readonly isSpring: boolean };
  declare sg: ReturnType<typeof RabbitStateGraph>;
  declare SoundEmitter: import('./soundEmitter').SoundEmitter;
  DropDeathLoot!: (inst: RabbitInstance) => void;
  animstate!: AnimState;
  rabbitWorld?: RabbitWorld;
  /** inst.sounds: rabbitsounds or wintersounds, which IsNormalRabbit / IsWinterRabbit compare. */
  sounds: RabbitSounds = CONFIG.sounds;
  /** inst.incineratesound: getincineratesound, which an incinerator plays for the rabbit. */
  incineratesound?: RabbitLua.getincineratesound;
  /** inst.task: OnIsWinter's DoTaskInTime(math.random() * .5, BecomeRabbit / BecomeWinterRabbit). */
  task: EntityTask | undefined;
  /** WatchWorldState("iswinter", OnIsWinter) while awake. */
  stopWatchingWinter?: () => void;
  getWatchWorldContent?: GetWatchWorldContent;
  erosion?: ErodeAway;
  erosionAmount = 0;
  /** Physics:SetMotorVel's speed along the heading. */
  speed = 0;
  randomSource: () => number = Math.random;
  readonly cleanups: (() => void)[] = [];

  /** homeseeker.home: spawner.lua gives a rabbithole's rabbit one; rabbithole is not ported. */
  get home(): BrainEntity | undefined {
    return undefined;
  }
  get facing(): number {
    return this.rotation;
  }
  // conventions-allow instance-method: GetTime(), which the brain and its behaviours call on inst.
  getTime(): number {
    return this.GetTime();
  }
  // conventions-allow instance-method: math.random, which the brain's behaviours call on inst.
  random(): number {
    return this.randomSource();
  }
  // conventions-allow instance-method: the engine's Transform:SetRotation, which locomotor calls on inst.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    syncMotor(this);
  }
  // conventions-allow instance-method: the engine's Physics:SetMotorVel, which locomotor calls on inst.
  setMotorSpeed(speed: number): void {
    this.speed = speed;
    syncMotor(this);
  }
  // conventions-allow instance-method: the engine's Physics:GetMotorSpeed, which locomotor reads on inst.
  getMotorSpeed(): number {
    return this.speed;
  }
  // conventions-allow instance-method: item:IsOnPassablePoint(), which rabbitbrain's EatFoodAction calls.
  isOnPassablePoint(item: BrainEntity): boolean {
    const { x, y, z } = item.getPosition();
    return this.rabbitWorld?.isWalkable(new Vector3(x, y, z)) ?? true;
  }
  // conventions-allow instance-method: item:GetCurrentPlatform() == inst:GetCurrentPlatform(), as EatFoodAction tests.
  isOnSamePlatform(item: BrainEntity): boolean {
    const platform = (item as { GetCurrentPlatform?(): unknown }).GetCurrentPlatform?.();
    return platform === this.GetCurrentPlatform();
  }
}

function inWorld(inst: RabbitInstance): boolean {
  return !inst.isRemoved && !inst.components.inventoryitem.owner;
}
function isDead(inst: RabbitInstance): boolean {
  return inst.components.health.IsDead();
}
function syncMotor(inst: RabbitInstance): void {
  const body = inst.physicsBody;
  if (!body) {
    return;
  }
  const angle = (inst.rotation * Math.PI) / 180;
  body.velocity.x = Math.cos(angle) * inst.speed;
  body.velocity.z = -Math.sin(angle) * inst.speed;
}

const IsNormalRabbit: RabbitLua.IsNormalRabbit = inst => inst.sounds === CONFIG.sounds;
const IsWinterRabbit: RabbitLua.IsWinterRabbit = inst => inst.sounds === CONFIG.winterSounds;

/**
 * IsCrazyGuy: an insane guy at or below the beardling sanity, which is lower for dappereffects. Lua reads the sanity
 * replica's GetPercentNetworked; on the master that is the sanity component's percent.
 */
const IsCrazyGuy: RabbitLua.IsCrazyGuy = guy => {
  const sanity = guy?.components.sanity;
  return (
    sanity !== undefined &&
    sanity.IsInsanityMode() &&
    sanity.GetPercent() <=
      (guy!.hasTag('dappereffects') ? CONFIG.tuning.DAPPER_BEARDLING_SANITY : CONFIG.tuning.BEARDLING_SANITY)
  );
};
/** The forcenightmare timer is only started by shadow_trap's ms_forcenightmarestate, which is not ported. */
const IsForcedNightmare: RabbitLua.IsForcedNightmare = inst => inst.components.timer.TimerExists('forcenightmare');

const SetRabbitLoot: RabbitLua.SetRabbitLoot = lootdropper => lootdropper.SetLoot(CONFIG.loot);

/** LootSetupFunction: the forced and crazy-guy beardling loot need the unported beardling and sanity replica. */
const LootSetupFunction: RabbitLua.LootSetupFunction = lootdropper => SetRabbitLoot(lootdropper);

const BecomeRabbit: RabbitLua.BecomeRabbit = inst => {
  inst.task = undefined;
  if (IsForcedNightmare(inst) || isDead(inst)) {
    return;
  }
  inst.AnimState.SetBuild(CONFIG.build);
  inst.components.inventoryitem.ChangeImageName('rabbit.tex', INVENTORY_ATLAS);
  inst.sounds = CONFIG.sounds;
};

const BecomeWinterRabbit: RabbitLua.BecomeWinterRabbit = inst => {
  inst.task = undefined;
  if (IsForcedNightmare(inst) || isDead(inst)) {
    return;
  }
  inst.AnimState.SetBuild(CONFIG.winterBuild);
  inst.components.inventoryitem.ChangeImageName('rabbit_winter.tex', INVENTORY_ATLAS);
  inst.sounds = CONFIG.winterSounds;
};

const OnIsWinter: RabbitLua.OnIsWinter = (inst, iswinter) => {
  inst.task?.Cancel();
  inst.task = undefined;
  if (!IsForcedNightmare(inst)) {
    if (iswinter) {
      if (!IsWinterRabbit(inst)) {
        inst.task = inst.DoTaskInTime(inst.random() * 0.5, BecomeWinterRabbit);
      }
    } else if (!IsNormalRabbit(inst)) {
      inst.task = inst.DoTaskInTime(inst.random() * 0.5, BecomeRabbit);
    }
  }
};

/** TheWorld.state.iswinter, watched from WatchWorldState until StopWatchingWorldState. */
function WatchWinter(inst: RabbitInstance, watch: GetWatchWorldContent): ReadonlySignal<boolean> {
  const cleanups: (() => void)[] = [];
  const season = watch(WorldContentKey.Season, stop => cleanups.push(stop));
  const iswinter = createMemo(() => season.get().season === 'winter');
  let previous = iswinter.value;
  cleanups.push(
    createRenderEffect(() => {
      const winter = iswinter.get();
      if (winter !== previous) {
        previous = winter;
        untrack(() => OnIsWinter(inst, winter));
      }
    }),
    () => iswinter.dispose(),
  );
  inst.stopWatchingWinter = () =>
    cleanups
      .splice(0)
      .reverse()
      .forEach(stop => stop());
  return iswinter;
}

const OnWake: RabbitLua.OnWake = inst => {
  inst.stopWatchingWinter?.();
  const watch = inst.getWatchWorldContent;
  const iswinter = watch ? WatchWinter(inst, watch).value : false;
  inst.task?.Cancel();
  inst.task = undefined;
  if (!IsForcedNightmare(inst)) {
    if (iswinter) {
      if (!IsWinterRabbit(inst)) {
        BecomeWinterRabbit(inst);
      }
    } else if (!IsNormalRabbit(inst)) {
      BecomeRabbit(inst);
    }
  }
};

const OnSleep: RabbitLua.OnSleep = inst => {
  inst.stopWatchingWinter?.();
  inst.stopWatchingWinter = undefined;
  inst.task?.Cancel();
  inst.task = undefined;
};

/** OnLoad: only the forcenightmare timer's branch, which needs the unported beardling. */
const OnLoad: RabbitLua.OnLoad = () => {};

/** CalcSanityAura: the beardling's -SANITYAURA_MED needs the forcenightmare timer or an insane observer. */
const CalcSanityAura: RabbitLua.CalcSanityAura = () => 0;

const GetCookProductFn: RabbitLua.GetCookProductFn = (inst, _cooker, chef) =>
  IsForcedNightmare(inst) || IsCrazyGuy(chef) ? 'cookedmonstermeat' : 'cookedsmallmeat';

const OnCookedFn: RabbitLua.OnCookedFn = (inst, _cooker, chef) =>
  inst.SoundEmitter.PlaySound(IsForcedNightmare(inst) || IsCrazyGuy(chef) ? CONFIG.beardSounds.hurt : inst.sounds.hurt);

const RABBIT_MUST_TAGS = ['rabbit'];
const RABBIT_CANT_TAGS = ['INLIMBO'];
const OnAttacked: RabbitLua.OnAttacked = inst => {
  // The forced beardling's transformation event is ignored; the beardling is not ported.
  const ents = inst.TheSim.FindEntities(inst.getPosition(), 30 * WORLD_SCALE, RABBIT_MUST_TAGS, RABBIT_CANT_TAGS);
  const maxnum = 5;
  for (const [i, v] of ents.entries()) {
    v.PushEvent('gohome');
    if (i + 1 >= maxnum) {
      break;
    }
  }
};

const OnDropped: RabbitLua.OnDropped = inst => inst.sg?.goToState('stunned');

const getmurdersound: RabbitLua.getmurdersound = (inst, doer) =>
  IsForcedNightmare(inst) || IsCrazyGuy(doer) ? CONFIG.beardSounds.hurt : inst.sounds.hurt;

const getincineratesound: RabbitLua.getincineratesound = (inst, doer) =>
  IsForcedNightmare(inst) || IsCrazyGuy(doer) ? CONFIG.beardSounds.scream : inst.sounds.scream;

/**
 * EntityScript:DropDeathLoot, then health.lua's death: a dead rabbit that is not a corpse erodes after 2 seconds
 * (rabbitcorpse is not ported).
 */
function DropDeathLoot(inst: RabbitInstance): void {
  inst.persists = false;
  inst.addTag('NOCLICK');
  inst.components.lootdropper.DropLoot(inst.getPosition().clone());
  inst.erosion?.start(2);
}

/** The brain's TheWorld: simutil.lua FindEntity over TheSim, the walkable ground and the day and spring states. */
function CreateBrainWorld(
  inst: RabbitInstance,
  watch: GetWatchWorldContent | undefined,
): BrainWorld & { readonly isSpring: boolean } {
  const cycle = watch?.(WorldContentKey.Cycle, stop => inst.cleanups.push(stop));
  const season = watch?.(WorldContentKey.Season, stop => inst.cleanups.push(stop));
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return cycle ? cycle.value === 'day' : true;
    },
    get isSpring() {
      return season?.value.season === 'spring';
    },
    isAboveGroundAtPoint: (x, y, z) => inst.rabbitWorld?.isWalkable(new Vector3(x, y, z)) ?? true,
    // FindEntity skips the searcher and entities that are not visible, those in limbo among them.
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) => {
      const [first, second] = inst.TheSim.FindEntities(at(from), radius, tags);
      return first !== from ? first : second;
    },
  };
}

/** rabbit.lua fn() on the master sim, in its order, once the item world is known. */
export function MakeRabbit(inst: RabbitInstance, world: ItemPrefabWorld): void {
  if (inst.components.health) {
    return;
  }
  const scheduler = world.scheduler,
    watch = world.getWatchWorldContent;
  inst.rabbitWorld = world.rabbitWorld;
  inst.getWatchWorldContent = watch;
  inst.world = CreateBrainWorld(inst, watch);
  inst.AddSoundEmitter();
  MakeCharacterPhysics(inst, CONFIG.physics.mass, CONFIG.physics.radius);
  // locomotor must be constructed before the stategraph.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
    pathfinder: world.rabbitWorld?.pathfinder,
  });
  locomotor.runspeed = CONFIG.runspeed * WORLD_SCALE;
  locomotor.walkspeed *= WORLD_SCALE;
  inst.animstate = new AnimState(scheduler, RABBIT_ANIMATION_LENGTHS, event => inst.PushEvent(event));
  if (!inst.worldServices?.scheduler) {
    inst.BindScheduler(scheduler);
  }
  inst.animstate.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.initialLoop);
  inst.DropDeathLoot = DropDeathLoot;
  inst.SetStateGraph(entity => RabbitStateGraph(entity, scheduler));
  inst.SetBrain(rabbit => new RabbitBrain(rabbit, WORLD_SCALE));
  // The eater, inventoryitem and perishable belong to configureRabbitEntity, which the item metadata applies.
  addComponent(inst, 'sanityaura', SanityAura).aurafn = (_inst, observer) => CalcSanityAura(inst, observer);
  // The product is SpawnPrefab'd in the rabbit's world; the cooker that places or gives it is not ported.
  const cookable = addComponent(
    inst,
    'cookable',
    Cookable<RabbitInstance, unknown, RabbitObserver | undefined>,
    prefab => spawnWorldItem(inst, { itemId: prefab, count: 1 }),
  );
  cookable.product = GetCookProductFn;
  cookable.SetOnCookedFn(OnCookedFn);
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'timer', Timer, scheduler);
  addComponent(inst, 'health', Health, CONFIG.health, scheduler).murdersound = getmurdersound;
  inst.incineratesound = getincineratesound;
  const lootdropper = addComponent(
    inst,
    'lootdropper',
    LootDropper,
    world.spawnGroundItem ? groundLootSpawner({ spawnGroundItem: world.spawnGroundItem }) : () => undefined,
  );
  lootdropper.SetLootSetupFn(LootSetupFunction);
  LootSetupFunction(lootdropper);
  addComponent(inst, 'combat', Combat, () => inst.getTime());
  // MakeSmallBurnableCharacter(inst, "chest") and MakeSmallPropagator.
  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  burnable.SetFXLevel(CONFIG.burnable.fxLevel);
  burnable.SetBurnTime(CONFIG.burnable.burnTime);
  burnable.canlight = false;
  burnable.AddBurnFX('character', { x: 0, y: 0, z: 0.1 }, CONFIG.burnable.symbol);
  addComponent(
    inst,
    'propagator',
    Propagator,
    CONFIG.propagator,
    range => inst.TheSim.FindEntities(inst.position, range, undefined, PROPAGATOR_CANT_TAGS),
    WORLD_SCALE,
    scheduler,
    watch,
  ).acceptsheat = false;
  const shatter = world.fx?.shatter;
  MakeTinyFreezableCharacter(
    inst,
    { scheduler, fx: shatter && { shatter: (position, level) => shatter.call(world.fx, position, level) } },
    CONFIG.freezable.symbol,
  );
  addComponent(inst, 'inspectable', Inspectable);
  if (watch) {
    // sleeper.watchlight's cave light test is not ported; the default sleep test reads the day phase.
    addComponent(inst, 'sleeper', Sleeper, watch, () => inst.random(), WORLD_SCALE);
  }
  inst.task = undefined;
  BecomeRabbit(inst);
  // MakeHauntablePanic(inst)
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.panicable = CONFIG.hauntable.panicable;
  hauntable.SetCooldown(CONFIG.hauntable.cooldown);
  hauntable.SetOnHauntFn(() => {
    inst.components.sleeper?.WakeUp();
    hauntable.Panic(CONFIG.hauntPanicTime);
    return true;
  });
  inst.ListenForEvent('attacked', OnAttacked);
  inst.erosion = new ErodeAway(
    scheduler,
    amount => {
      inst.erosionAmount = amount;
    },
    () => inst.remove(),
  );
  inst.OnEntityWake = OnWake;
  inst.OnEntitySleep = OnSleep;
  inst.OnLoad = OnLoad;
  inst.onRemove(() => {
    OnSleep(inst);
    inst.animstate.dispose();
    inst.erosion?.dispose();
    for (const stop of inst.cleanups.splice(0)) {
      stop();
    }
  });
}

/** One frame: the brain, the locomotor, the stategraph and the motor, which stops at the walkable edge. */
export function UpdateRabbit(inst: RabbitInstance, dt: number): void {
  if (!inWorld(inst)) {
    return;
  }
  const body = inst.physicsBody;
  if (body) {
    inst.setPosition(body.position.x, 0, body.position.z);
  }
  if (!isDead(inst)) {
    inst.brain?.tick(inst.getTime());
    if (inst.components.locomotor.isUpdating) {
      inst.components.locomotor.update(dt);
    }
  }
  inst.sg.update(dt);
  inst.erosion?.update();
  if (inst.speed > 0) {
    const angle = (inst.rotation * Math.PI) / 180;
    const p = inst
      .getPosition()
      .clone()
      .add(new Vector3(Math.cos(angle) * inst.speed * dt, 0, -Math.sin(angle) * inst.speed * dt));
    if (inst.rabbitWorld?.isWalkable(p) ?? true) {
      if (body) {
        syncMotor(inst);
      } else {
        inst.setPosition(p.x, p.y, p.z);
      }
    } else {
      inst.components.locomotor.Stop();
    }
  }
}

/**
 * The inventory item's side of rabbit.lua: its tags, the VEGGIE eater, inventoryitem's fields and
 * MakeFeedableSmallLivestock(inst, TUNING.RABBIT_PERISH_TIME, nil, OnDropped).
 */
export function configureRabbitEntity(entity: ItemEntity): void {
  for (const tag of CONFIG.tags) {
    entity.addTag(tag);
  }
  if (entity.components.eater) {
    return;
  }
  const eater = addComponent(entity, 'eater', Eater);
  eater.SetDiet(CONFIG.diet[0]);
  const item = entity.components.inventoryitem;
  item.nobounce = CONFIG.inventoryitem.nobounce;
  item.canbepickedup = CONFIG.inventoryitem.canbepickedup;
  item.canbepickedupalive = CONFIG.inventoryitem.canbepickedupalive;
  item.grabbableoverridetag = CONFIG.inventoryitem.grabbableoverridetag;
  item.SetSinks(CONFIG.inventoryitem.sinks);
  // MakeFeedableSmallLivestock: oneat refreshes the perish time; MakeSmallPerishableCreature perishes only while held.
  eater.SetOnEatFn(() => entity.components.perishable.SetPercent(1));
  const perishable = entity.components.perishable;
  if (perishable.perishtime.value === undefined) {
    perishable.SetPerishTime(RABBIT_PERISH_TIME);
  }
  perishable.localMultiplier = () => (entity.components.inventoryitem.owner ? 1 : 0);
  perishable.perishfn = () => {
    const owner = entity.components.inventoryitem.owner;
    if (!owner) {
      return;
    }
    // onperish: the held rabbit is murdered and replaced by its loot.
    owner.PushEvent('murdered', { victim: entity, stackmult: 1, negligent: true });
    const [loot] =
      entity instanceof RabbitInstance && entity.components.lootdropper
        ? entity.components.lootdropper.GenerateLoot()
        : CONFIG.loot;
    entity.components.inventoryitem.slot?.replace(loot);
  };
  item.SetOnPutInInventoryFn(() => perishable.StartPerishing());
  item.SetOnDroppedFn(inst => {
    perishable.StopPerishing();
    if (inst instanceof RabbitInstance) {
      OnDropped(inst);
    }
  });
  if (!item.owner) {
    perishable.StopPerishing();
  }
}

/** rabbit.lua: the stategraph drives the sprite; the brain and locomotion run while it is awake in the world. */
export function rabbitPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    [RABBIT_ID]: {
      fn: () => {
        const inst = world.newItem(RABBIT_ID, (...item) => new RabbitInstance(...item));
        const clip = CONFIG.clips[CONFIG.initialClip].name;
        inst.sprite.resetPresentation({ name: clip, billboard: true });
        // BecomeRabbit / BecomeWinterRabbit SetBuild between the two builds of the rabbit bank.
        inst.AnimState.DeclareAnimationAssets([CONFIG.archive], world.sprites.archives);
        inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
        inst.AnimState.SetBank(CONFIG.bank);
        inst.AnimState.SetBuild(CONFIG.build);
        inst.AnimState.PlayAnimation(clip, CONFIG.initialLoop);
        bindItemWorld(inst, world);
        MakeRabbit(inst, world);
        return inst;
      },
      // The frozen states' swap_frozen symbol comes from frozen.zip; beard_monster.zip is the unported beardling's.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.build, CONFIG.winterBuild, 'frozen.zip'],
        bank: CONFIG.bank,
      },
      onSpawned: inst => {
        if (!(inst instanceof RabbitInstance)) {
          return;
        }
        world.configureItem(inst);
        configureRabbitEntity(inst);
        const rabbit = inst,
          sprite = inst.sprite;
        // Camera heading only shapes the drawn rabbit and follows tile activity.
        const awake = createMemo(() => inst.status.get() === 'active');
        if (world.physics) {
          inst.physics.SetActive(inWorld(rabbit));
          inst.bindPhysics(world.physics, () => inst.getPosition());
          inst.ListenForEvent('onputininventory', () => inst.physics.SetActive(false));
          inst.ListenForEvent('ondropped', () => {
            inst.physics.Teleport();
            inst.physics.SetActive(true);
          });
        }
        const heading = world.rabbitWorld
          ? watchSignal(world.rabbitWorld.cameraHeading, stop => inst.onRemove(stop), awake)
          : undefined;
        // Released after the bridges that read it.
        inst.onRemove(() => awake.dispose());
        let facing: number | undefined, erosion: number | undefined;
        inst.onRemove(
          world.componentUpdates.register({
            OnUpdate: dt => {
              if (inst.status.value !== 'active') {
                return;
              }
              UpdateRabbit(rabbit, dt);
              const nextFacing = fourFacingFromRotation(rabbit.facing, heading?.value ?? 0);
              if (nextFacing !== facing) {
                sprite.setFacing((facing = nextFacing));
              }
              if (rabbit.erosionAmount !== erosion) {
                sprite.setErosion((erosion = rabbit.erosionAmount));
              }
            },
          }),
        );
      },
    },
  };
}
