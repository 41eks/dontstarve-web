import { Vector3 } from 'three';
import { ItemEntity } from '@dontstarve-web/inventory';
import {
  createMemo,
  watchSignal,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import { twoFacingFromRotation } from '@dontstarve-web/animation/facing';
import { addComponent } from './components';
import { Occupier, type OccupiableInst } from '../../componets/src/occupiable';
import { TOTAL_DAY_TIME } from '../../componets/src/perishable';
import { AnimState } from '../../componets/src/animstate';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { Cookable } from '../../componets/src/cookable';
import { Eater } from '../../componets/src/eater';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LocoMotor, type LocoMotorInst } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import { DefaultSleepTest, Sleeper } from '../../componets/src/sleeper';
import { Freezable } from '../../componets/src/freezable';
import { COLLISION } from '../../componets/src/physicsState';
import { BirdBrain, type BirdBrainInst } from '../../brains/src/birdbrain';
import type { BrainEntity } from '../../behaviours/src/types';
import { BirdStateGraph, type BirdStateInst } from '../../stategraphs/src/SGbird';
import { CANARY_CONFIG } from './generated/canary.schema';
import type * as CanaryLua from './generated/canary.schema';
import type { ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import { groundLootSpawner } from './groundPrefab';
import { spawnWorldItem } from './worldContext';
import { MakeTinyFreezableCharacter, WORLD_SCALE } from './standardcomponents';
import type { SoundEventPath } from './sound';

export const BIRD_IDS = ['crow', 'robin', 'robin_winter', 'canary'] as const;
export type BirdId = (typeof BIRD_IDS)[number];

export function isBirdId(itemId: string): itemId is BirdId {
  return BIRD_IDS.some(known => known === itemId);
}

/** tuning.lua: BIRD_PERISH_TIME = total_day_time * 5, MakeFeedableSmallLivestock's starve time. */
export const BIRD_PERISH_TIME = TOTAL_DAY_TIME * 5;

/** birds.lua makebird(name, soundname): BIRD_SOUNDS.chirp / death. */
export const BIRD_SOUNDS: Readonly<Record<BirdId, { readonly chirp: SoundEventPath; readonly death: SoundEventPath }>> =
  {
    crow: { chirp: 'dontstarve/birds/chirp_crow', death: 'dontstarve/birds/death_crow' },
    robin: { chirp: 'dontstarve/birds/chirp_robin', death: 'dontstarve/birds/death_robin' },
    robin_winter: { chirp: 'dontstarve/birds/chirp_junco', death: 'dontstarve/birds/death_junco' },
    canary: { chirp: 'dontstarve/birds/chirp_canary', death: 'dontstarve/birds/death_canary' },
  };

/** birds.lua lootdropper: AddRandomLoot(feather, canary and .1 or 1), AddRandomLoot(smallmeat, 1), numrandomloot = 1. */
export function generateBirdLoot(bird: BirdId, random: () => number = Math.random): string {
  const featherWeight = bird === 'canary' ? 0.1 : 1;
  return random() * (featherWeight + 1) < featherWeight ? `feather_${bird}` : 'smallmeat';
}

/** MakeSmallPerishableCreature's onperish: a starved bird in a holder is replaced by its loot. */
function onperish(entity: ItemEntity): void {
  const owner = entity.components.inventoryitem.owner;
  if (!owner) {
    return;
  }
  // health is present, so the holder is told about the (negligent) murder first.
  owner.PushEvent('murdered', { victim: entity, stackmult: 1, negligent: true });
  if (!isBirdId(entity.prefab)) {
    throw new Error(`${entity.prefab} is not a bird`);
  }
  const [loot] =
    entity instanceof BirdInstance ? entity.components.lootdropper.GenerateLoot() : [generateBirdLoot(entity.prefab)];
  entity.components.inventoryitem.slot?.replace(loot);
}

/**
 * birds.lua makebird + MakeFeedableSmallLivestock for the carried bird: tags, occupier, and a
 * perishable that stops while the bird is on the ground (StopPerishing in OnDropped). The canary's world form
 * (BirdInstance) has its own SGbird pickup flag and inventory callbacks.
 */
export function configureBirdEntity(entity: ItemEntity): void {
  for (const tag of ['bird', entity.prefab, 'smallcreature', 'small_livestock', 'show_spoilage']) {
    entity.addTag(tag);
  }
  if (entity.components.occupier) {
    return;
  }
  const item = entity.components.inventoryitem;
  if (entity instanceof BirdInstance) {
    // MakeFeedableSmallLivestock's put / drop functions call OnPutInInventory / OnDropped.
    item.SetOnPutInInventoryFn(() => OnPutInInventory(entity));
    item.SetOnDroppedFn(() => OnDropped(entity));
  } else {
    // SGbird's stunned state allows pickup; the stunned ground pose is the other birds' only ground form.
    item.canbepickedup = true;
    item.canbepickedupalive = true;
  }
  const occupier = addComponent(entity, 'occupier', Occupier<OccupiableInst>);
  const perishable = entity.components.perishable;
  perishable.perishfn = () => onperish(entity);
  // In a holder or a cage the bird starves; MakeSmallPerishableCreature stops it on the ground.
  perishable.localMultiplier = () => (item.owner || occupier.GetOwner() ? 1 : 0);
  perishable.occupierCage = () => occupier.GetOwner() !== undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// The canary's world form.

const CONFIG = CANARY_CONFIG;
export const CANARY_ID = CONFIG.prefab;
/** SGbird's animover and GetCurrentAnimationLength: the clip lengths the generator read from the crow bank. */
const BIRD_ANIMATION_LENGTHS: ReadonlyMap<string, number> = new Map(Object.entries(CONFIG.clipSeconds));

/** TheWorld as the birds reach it: the ground under a hop and the camera heading their two-faced art follows. */
export interface BirdWorld {
  readonly cameraHeading: ReadonlySignal<number>;
  isWalkable(position: Vector3): boolean;
}

type BirdComponents = ItemEntity['components'] & {
  locomotor: LocoMotor;
  lootdropper: LootDropper;
  occupier: Occupier<OccupiableInst>;
  eater: Eater;
  sleeper?: Sleeper;
  cookable: Cookable<BirdInstance>;
  health: Health;
  inspectable: Inspectable;
  combat: Combat;
  burnable: Burnable;
  propagator: Propagator;
  freezable: Freezable;
  hauntable: Hauntable;
};

/**
 * birds.lua makebird's inst for the canary: an inventory item whose stategraph (SGbird.lua) and brain (birdbrain.lua)
 * are its own. Not ported: halloweenmoonmutable and the lunar mutation and gestalt chances, periodicspawner's
 * SpawnPrefabChooser (player age and luck), birdspawner tracking, sleeper.watchlight, DynamicShadow, the
 * toadstoolspawner gas level (OnCanaryOccupied, birdpoisoned, OnCanarySave / OnCanaryLoad) and the water birds' floater.
 */
export class BirdInstance extends ItemEntity implements BirdBrainInst, BirdStateInst, LocoMotorInst {
  declare readonly components: BirdComponents;
  declare brain: BirdBrain | undefined;
  world!: BirdBrainInst['world'];
  declare sg: ReturnType<typeof BirdStateGraph>;
  declare SoundEmitter: import('./soundEmitter').SoundEmitter;
  DropDeathLoot!: (inst: BirdInstance) => void;
  TryDropLeavings!: (inst: BirdInstance) => void;
  animstate!: AnimState;
  birdWorld?: BirdWorld;
  /** inst.sounds: BIRD_SOUNDS. */
  sounds = CONFIG.sounds;
  /** inst.trappedbuild, which a trap's settrapsymbols reads. */
  trappedbuild = CONFIG.trappedbuild;
  /** inst.flyawaydistance, in source units. */
  flyawaydistance = CONFIG.flyawaydistance;
  erosion?: ErodeAway;
  erosionAmount = 0;
  /** Physics:SetMotorVel in source units: forward, up and right in the bird's frame. */
  readonly motor = new Vector3();
  randomSource: () => number = Math.random;
  readonly cleanups: (() => void)[] = [];

  get facing(): number {
    return this.rotation;
  }
  // conventions-allow instance-method: GetTime(), which the brain calls on inst.
  getTime(): number {
    return this.GetTime();
  }
  // conventions-allow instance-method: math.random, which the brain and stategraph call on inst.
  random(): number {
    return this.randomSource();
  }
  // conventions-allow instance-method: Transform:GetWorldPosition()'s y in source units, which SGbird compares.
  GetHeight(): number {
    return this.getPosition().y / WORLD_SCALE;
  }
  // conventions-allow instance-method: the engine's Physics:SetMotorVel, which SGbird calls on inst.
  setMotorVel(x: number, y: number, z: number): void {
    this.motor.set(x, y, z);
  }
  // conventions-allow instance-method: the engine's Physics:Stop, which SGbird and locomotor call on inst.
  stopMotor(): void {
    this.motor.set(0, 0, 0);
  }
  // conventions-allow instance-method: the engine's Physics:SetMotorVel, which locomotor calls on inst.
  setMotorSpeed(speed: number): void {
    this.motor.set(speed / WORLD_SCALE, 0, 0);
  }
  // conventions-allow instance-method: the engine's Physics:GetMotorSpeed, which locomotor reads on inst.
  getMotorSpeed(): number {
    return this.motor.x * WORLD_SCALE;
  }
  // conventions-allow instance-method: the engine's Physics:Teleport(x, 0, z), which SGbird calls on landing.
  land(): void {
    const { x, z } = this.getPosition();
    this.setPosition(x, 0, z);
  }
}

function isDead(inst: BirdInstance): boolean {
  return inst.components.health.IsDead();
}

const ShouldSleep: CanaryLua.ShouldSleep = inst =>
  DefaultSleepTest(inst, inst.world.isNight ? 'night' : inst.world.isDay ? 'day' : 'dusk') &&
  !inst.sg.hasStateTag('flight');

const OnAttacked: CanaryLua.OnAttacked = inst => {
  const ents = inst.TheSim.FindEntities(inst.getPosition(), CONFIG.friends.radius * WORLD_SCALE, CONFIG.friends.tags);
  let num_friends = 0;
  for (const v of ents) {
    if (v !== inst) {
      v.PushEvent('gohome');
      num_friends++;
    }
    if (num_friends > CONFIG.friends.max) {
      return;
    }
  }
};

/** OnTrapped: a trap's settrapsymbols; no trap is ported. */
const OnTrapped: CanaryLua.OnTrapped = () => {};

const OnPutInInventory: CanaryLua.OnPutInInventory = inst => {
  // Otherwise sleeper won't work if we're in a busy state
  inst.sg?.goToState('idle');
};

const OnDropped: CanaryLua.OnDropped = inst => inst.sg?.goToState('stunned');

/**
 * EntityScript:DropDeathLoot, then health.lua's death: a dead bird that is not a corpse erodes after 2 seconds
 * (birdcorpse is not ported).
 */
function DropDeathLoot(inst: BirdInstance): void {
  inst.persists = false;
  inst.addTag('NOCLICK');
  inst.components.lootdropper.DropLoot(inst.getPosition().clone());
  inst.erosion?.start(2);
}

/** SGbird flyaway: math.random() <= BIRD_LEAVINGS_CHANCE, then periodicspawner:TrySpawn(SpawnPrefabChooser). */
function TryDropLeavings(inst: BirdInstance): void {
  // The roll is kept; SpawnPrefabChooser's player age and luck are not ported, so nothing spawns.
  void (inst.random() <= CONFIG.tuning.BIRD_LEAVINGS_CHANCE);
}

/** The brain's TheWorld: simutil.lua FindEntity over TheSim and the day phase. Lunar hail is not ported. */
function CreateBrainWorld(inst: BirdInstance, watch: GetWatchWorldContent | undefined): BirdInstance['world'] {
  const cycle = watch?.(WorldContentKey.Cycle, stop => inst.cleanups.push(stop));
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return cycle ? cycle.value === 'day' : true;
    },
    get isNight() {
      return cycle?.value === 'night';
    },
    isLunarHailing: false,
    isAboveGroundAtPoint: (x, y, z) => inst.birdWorld?.isWalkable(new Vector3(x, y, z)) ?? true,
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

/** birds.lua fn() on the master sim, in its order, once the item world is known. */
export function MakeBird(inst: BirdInstance, world: ItemPrefabWorld): void {
  if (inst.components.health) {
    return;
  }
  const scheduler = world.scheduler,
    watch = world.getWatchWorldContent;
  inst.birdWorld = world.birdWorld;
  inst.world = CreateBrainWorld(inst, watch);
  inst.AddSoundEmitter();
  const phys = inst.physics;
  phys.SetCollisionGroup(COLLISION.CHARACTERS);
  phys.SetCollisionMask(COLLISION.WORLD);
  phys.SetMass(CONFIG.physics.mass);
  phys.SetSphere(CONFIG.physics.radius);
  // locomotor must be constructed before the stategraph
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { arriveDistance: 0.15 * WORLD_SCALE });
  locomotor.walkspeed *= WORLD_SCALE;
  locomotor.runspeed *= WORLD_SCALE;
  inst.animstate = new AnimState(scheduler, BIRD_ANIMATION_LENGTHS, event => inst.PushEvent(event));
  if (!inst.worldServices?.scheduler) {
    inst.BindScheduler(scheduler);
  }
  inst.animstate.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.initialLoop);
  inst.DropDeathLoot = DropDeathLoot;
  inst.TryDropLeavings = TryDropLeavings;
  inst.SetStateGraph(entity => BirdStateGraph(entity, scheduler));
  const lootdropper = addComponent(
    inst,
    'lootdropper',
    LootDropper,
    world.spawnGroundItem ? groundLootSpawner({ spawnGroundItem: world.spawnGroundItem }) : () => undefined,
  );
  for (const { prefab, weight } of CONFIG.randomLoot) {
    lootdropper.AddRandomLoot(prefab, weight);
  }
  lootdropper.numrandomloot = CONFIG.numrandomloot;
  // The occupier, inventoryitem and perishable belong to configureBirdEntity, which the item metadata applies.
  const eater = addComponent(inst, 'eater', Eater);
  // SetDiet(caneat, preferseating): the project's eater keeps one list, and the bird's two are the same.
  eater.SetDiet(CONFIG.diet[0]);
  if (watch) {
    const sleeper = addComponent(inst, 'sleeper', Sleeper, watch, () => inst.random(), WORLD_SCALE);
    sleeper.sleeptestfn = () => ShouldSleep(inst);
  }
  const item = inst.components.inventoryitem;
  item.nobounce = CONFIG.inventoryitem.nobounce;
  item.canbepickedup = CONFIG.inventoryitem.canbepickedup;
  item.canbepickedupalive = CONFIG.inventoryitem.canbepickedupalive;
  item.SetSinks(CONFIG.inventoryitem.sinks);
  // The product is SpawnPrefab'd in the bird's world; the cooker that places or gives it is not ported.
  addComponent(inst, 'cookable', Cookable<BirdInstance>, prefab =>
    spawnWorldItem(inst, { itemId: prefab, count: 1 }),
  ).product = CONFIG.cookProduct;
  addComponent(inst, 'health', Health, CONFIG.health, scheduler).murdersound = CONFIG.murdersound;
  addComponent(inst, 'inspectable', Inspectable);
  inst.flyawaydistance = CONFIG.flyawaydistance;
  // combat.hiteffectsymbol only places hit fx, which the project's combat does not draw.
  addComponent(inst, 'combat', Combat, () => inst.getTime());
  // MakeSmallBurnableCharacter(inst, "crow_body") and MakeSmallPropagator.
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
  inst.SetBrain(bird => new BirdBrain(bird, WORLD_SCALE));
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetHauntValue(CONFIG.hauntable.value);
  hauntable.panicable = CONFIG.hauntable.panicable;
  inst.ListenForEvent('ontrapped', OnTrapped);
  inst.ListenForEvent('attacked', OnAttacked);
  inst.erosion = new ErodeAway(
    scheduler,
    amount => {
      inst.erosionAmount = amount;
    },
    () => inst.remove(),
  );
  inst.onRemove(() => {
    inst.animstate.dispose();
    inst.erosion?.dispose();
    for (const stop of inst.cleanups.splice(0)) {
      stop();
    }
  });
}

const right = new Vector3();
/** One frame: the stategraph, the brain and the motor, whose forward hop stops at the walkable edge. */
export function UpdateBird(inst: BirdInstance, dt: number): void {
  if (inst.isRemoved || inst.components.inventoryitem.owner) {
    return;
  }
  // update.lua Update: SGManager:Update, then BrainManager:Update.
  inst.sg.update(dt);
  if (!isDead(inst) && !inst.isRemoved) {
    inst.brain?.tick(inst.getTime());
  }
  inst.erosion?.update();
  if (inst.motor.lengthSq() === 0 || inst.isRemoved) {
    return;
  }
  const angle = (inst.rotation * Math.PI) / 180;
  const { x: forward, y: up, z: side } = inst.motor;
  right.set(Math.sin(angle), 0, Math.cos(angle));
  const step = new Vector3(Math.cos(angle) * forward, up, -Math.sin(angle) * forward)
    .addScaledVector(right, side)
    .multiplyScalar(dt * WORLD_SCALE);
  const next = inst.getPosition().clone().add(step);
  next.y = Math.max(0, next.y);
  if (next.y > 0 || (inst.birdWorld?.isWalkable(next) ?? true)) {
    inst.setPosition(next.x, next.y, next.z);
  } else {
    inst.stopMotor();
  }
}

/** birds.lua makebird("canary", "canary"): SGbird drives the sprite; brain and motion run while it is awake. */
export function birdPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    [CANARY_ID]: {
      fn: () => {
        const inst = world.newItem(CANARY_ID, (...item) => new BirdInstance(...item));
        const clip = CONFIG.clips[CONFIG.initialClip].name;
        inst.sprite.resetPresentation({ name: clip, billboard: true });
        inst.AnimState.DeclareAnimationAssets([CONFIG.archive], world.sprites.archives);
        inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
        inst.AnimState.SetBank(CONFIG.bank);
        inst.AnimState.SetBuild(CONFIG.build);
        inst.AnimState.PlayAnimation(clip, CONFIG.initialLoop);
        // fn's tags and MakeFeedableSmallLivestockPristine's, before the master components.
        for (const tag of CONFIG.tags) {
          inst.addTag(tag);
        }
        bindItemWorld(inst, world);
        MakeBird(inst, world);
        return inst;
      },
      // The frozen states' swap_frozen symbol comes from frozen.zip.
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.build, 'frozen.zip'], bank: CONFIG.bank },
      onSpawned: inst => {
        if (!(inst instanceof BirdInstance)) {
          return;
        }
        world.configureItem(inst);
        configureBirdEntity(inst);
        const bird = inst,
          sprite = inst.sprite;
        // Camera heading only shapes the drawn bird and follows tile activity.
        const awake = createMemo(() => inst.status.get() === 'active');
        const heading = world.birdWorld
          ? watchSignal(world.birdWorld.cameraHeading, stop => inst.onRemove(stop), awake)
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
              UpdateBird(bird, dt);
              const nextFacing = twoFacingFromRotation(bird.facing, heading?.value ?? 0);
              if (nextFacing !== facing) {
                sprite.setFacing((facing = nextFacing));
              }
              if (bird.erosionAmount !== erosion) {
                sprite.setErosion((erosion = bird.erosionAmount));
              }
            },
          }),
        );
      },
    },
  };
}
