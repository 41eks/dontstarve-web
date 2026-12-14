import * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { addComponent, removeComponent } from './components';
import { Burnable } from '../../componets/src/burnable';
import { FIRE_ID } from './fire';
import type { FireFxHost } from './treeFire';
import { Freezable } from '../../componets/src/freezable';
import { Floater, type FloaterInst, type FloaterSize, type FloaterSwapData } from '../../componets/src/floater';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import {
  Hauntable,
  HAUNT_COOLDOWN_MEDIUM,
  HAUNT_COOLDOWN_SMALL,
  HAUNT_SMALL,
  HAUNT_TINY,
  type Haunter,
} from '../../componets/src/hauntable';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { EquipmentInventory } from '../../inventory/src/creatureInventory';
import { ForgeRepairable, type ForgeRepairableOnRepairedFn } from '../../componets/src/forgerepairable';
import { COLLISION, type PhysicsState } from '../../componets/src/physicsState';
import { releaseBuildingContainer } from './containers';
import type { EntityTask, PrefabInstance } from './prefabInstance';
import { WORLD_SCALE } from './tile';
import type { EntityPersistData } from './saveRecord';
import type { SpawnGroundItem } from './groundPrefab';
import type { ReadonlyVector3 } from './transform';
import catalog from './groundItems.json' with { type: 'json' };
import {
  createRenderEffect,
  getBoundWatchWorldContent,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
} from '@dontstarve-web/signals';
import type { Pickable } from './components/pickable';
import type { LunarHailBuildup } from '../../componets/src/lunarhailbuildup';

/** World units per DST unit. */
export { WORLD_SCALE } from './tile';

/** Cannon group of the world's ground body. */
export { GROUND_COLLISION_GROUP } from '../../componets/src/physicsBinding';

/** standardcomponents.lua MakeHauntable (Lua 1047-1051). */
export function MakeHauntable(
  inst: PrefabInstance,
  scheduler: GameTimeScheduler,
  cooldown = HAUNT_COOLDOWN_SMALL,
  haunt_value = HAUNT_TINY,
): Hauntable {
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetCooldown(cooldown);
  hauntable.SetHauntValue(haunt_value);
  return hauntable;
}

function makeFailedHaunt(inst: PrefabInstance, scheduler: GameTimeScheduler, cooldown: number): Hauntable {
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetCooldown(cooldown);
  hauntable.SetOnHauntFn(() => false);
  return hauntable;
}

/** Lua 1107-1122: HAUNTFIX comments out the work attempt, leaving return false. */
export function MakeHauntableWork(
  inst: PrefabInstance,
  scheduler: GameTimeScheduler,
  cooldown = HAUNT_COOLDOWN_SMALL,
): Hauntable {
  return makeFailedHaunt(inst, scheduler, cooldown);
}

/** Lua 1173-1189: HAUNTFIX comments out the ignition attempt, leaving return false. */
export function MakeHauntableIgnite(
  inst: PrefabInstance,
  scheduler: GameTimeScheduler,
  cooldown = HAUNT_COOLDOWN_MEDIUM,
): Hauntable {
  return makeFailedHaunt(inst, scheduler, cooldown);
}

/** Lua 1124-1153: HAUNTFIX comments out both attempts, leaving ret false. */
export function MakeHauntableWorkAndIgnite(
  inst: PrefabInstance,
  scheduler: GameTimeScheduler,
  cooldown = HAUNT_COOLDOWN_MEDIUM,
): Hauntable {
  return makeFailedHaunt(inst, scheduler, cooldown);
}

const HAUNT_CHANCE_ALWAYS = 1;
const HAUNT_PANIC_TIME_SMALL = 3;
const LAUNCH_SPEED_SMALL = 3;

interface PanicHauntOptions {
  readonly panictime?: number;
  readonly chance?: number;
  readonly cooldown?: number;
  readonly value?: number;
}

/** standardcomponents.lua MakeHauntablePanic (Lua 1339-1357). */
export function MakeHauntablePanic(
  inst: PrefabInstance,
  scheduler: GameTimeScheduler,
  {
    panictime = HAUNT_PANIC_TIME_SMALL,
    chance = HAUNT_CHANCE_ALWAYS,
    cooldown = HAUNT_COOLDOWN_MEDIUM,
    value = HAUNT_SMALL,
  }: PanicHauntOptions = {},
): Hauntable {
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.panicable = true;
  hauntable.SetCooldown(cooldown);
  hauntable.SetOnHauntFn(() => {
    // Lua 1344-1346: wake a sleeper before rolling for panic.
    inst.components.sleeper?.WakeUp();
    // Lua 1348-1355: the panic timer is active only on a successful roll.
    if (Math.random() <= chance) {
      hauntable.Panic(panictime);
      hauntable.SetHauntValueForHaunt(value);
      return true;
    }
    return false;
  });
  return hauntable;
}

/** Lua 1359-1382: HAUNTFIX leaves the panic branch, including its successful result. */
export function MakeHauntablePanicAndIgnite(
  inst: PrefabInstance & { random?: () => number },
  scheduler: GameTimeScheduler,
  {
    panictime = HAUNT_PANIC_TIME_SMALL,
    chance = HAUNT_CHANCE_ALWAYS,
    cooldown = HAUNT_COOLDOWN_MEDIUM,
    value = HAUNT_SMALL,
  }: PanicHauntOptions = {},
): Hauntable {
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.panicable = true;
  hauntable.SetCooldown(cooldown);
  hauntable.SetOnHauntFn(() => {
    // Lua 1364-1368: this variant rolls without waking the sleeper.
    if ((inst.random?.() ?? Math.random()) <= chance) {
      hauntable.Panic(panictime);
      hauntable.SetHauntValueForHaunt(value);
      // Lua 1369-1377: the ignition attempt is commented out.
      return true;
    }
    return false;
  });
  return hauntable;
}

type LaunchHauntEntity = PrefabInstance & {
  components: {
    inventoryitem?: { readonly isLanded: boolean; SetLanded(landed: boolean, poll: boolean): void };
    inventoryphysics?: Pick<import('../../componets/src/inventoryphysics').InventoryPhysics, 'Launch'>;
  };
};

interface LaunchHauntOptions {
  readonly chance?: number;
  readonly speed?: number;
  readonly cooldown?: number;
  readonly value?: number;
}

/** physics.lua Launch, using the item's InventoryPhysics flight and landing. */
function Launch(inst: LaunchHauntEntity, launcher: Haunter, basespeed: number): void {
  const from = launcher.getPosition?.();
  const physics = inst.components.inventoryphysics;
  if (physics && from && !inst.inlimbo) {
    const { x, z } = inst.getPosition();
    const dx = x - from.x;
    const dz = z - from.z;
    const angle = dx || dz ? Math.atan2(dz, dx) + ((Math.random() - 0.5) * Math.PI) / 9 : Math.random() * 2 * Math.PI;
    physics.Launch({
      angle,
      height: 0.1,
      speed: { min: basespeed, range: 2 },
      ySpeed: { min: 10, range: 0 },
    });
  }
}

function updateHauntedLanding(inst: LaunchHauntEntity): void {
  const item = inst.components.inventoryitem;
  if (item?.isLanded) {
    item.SetLanded(false, true);
  }
}

/** standardcomponents.lua MakeHauntableLaunch (Lua 1053-1069). */
export function MakeHauntableLaunch(
  inst: LaunchHauntEntity,
  scheduler: GameTimeScheduler,
  {
    chance = HAUNT_CHANCE_ALWAYS,
    speed = LAUNCH_SPEED_SMALL,
    cooldown = HAUNT_COOLDOWN_SMALL,
    value = HAUNT_TINY,
  }: LaunchHauntOptions = {},
): Hauntable {
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetCooldown(cooldown);
  hauntable.SetOnHauntFn((_inst, haunter) => {
    // Lua 1057-1067: launch on a successful roll and let the inventory item settle again.
    if (Math.random() <= chance) {
      Launch(inst, haunter, speed);
      hauntable.SetHauntValueForHaunt(value);
      updateHauntedLanding(inst);
      return true;
    }
    return false;
  });
  return hauntable;
}

/** Lua 1191-1217: HAUNTFIX leaves the launch, but comments out the true result with the ignition attempt. */
export function MakeHauntableLaunchAndIgnite(
  inst: LaunchHauntEntity,
  scheduler: GameTimeScheduler,
  {
    chance = HAUNT_CHANCE_ALWAYS,
    speed = LAUNCH_SPEED_SMALL,
    cooldown = HAUNT_COOLDOWN_SMALL,
    value = HAUNT_TINY,
  }: LaunchHauntOptions = {},
): Hauntable {
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetCooldown(cooldown);
  hauntable.SetOnHauntFn((_inst, haunter) => {
    // Lua 1195-1202: launch and restart the landing check on a successful roll.
    if (Math.random() <= chance) {
      Launch(inst, haunter, speed);
      hauntable.SetHauntValueForHaunt(value);
      updateHauntedLanding(inst);
    }
    // Lua 1204-1215: ignition and return true are commented out.
    return false;
  });
  return hauntable;
}

/** The launch shared by the Perish and DropFirstItem variants after HAUNTFIX. */
function makeHauntableLaunchWithSuccessCooldown(
  inst: LaunchHauntEntity,
  scheduler: GameTimeScheduler,
  {
    chance = HAUNT_CHANCE_ALWAYS,
    speed = LAUNCH_SPEED_SMALL,
    cooldown = HAUNT_COOLDOWN_SMALL,
    value = HAUNT_TINY,
  }: LaunchHauntOptions,
): Hauntable {
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetOnHauntFn((_inst, haunter) => {
    // Lua 1314-1322, 1489-1497: set the configured cooldown only after a successful roll.
    if (Math.random() <= chance) {
      Launch(inst, haunter, speed);
      hauntable.SetHauntValueForHaunt(value);
      hauntable.SetCooldown(cooldown);
      updateHauntedLanding(inst);
      // Lua 1333, 1522: both variants report success after launching.
      return true;
    }
    return false;
  });
  return hauntable;
}

/** Lua 1311-1337: HAUNTFIX comments out the freshness change. */
export function MakeHauntableLaunchAndPerish(
  inst: LaunchHauntEntity,
  scheduler: GameTimeScheduler,
  options: LaunchHauntOptions = {},
): Hauntable {
  return makeHauntableLaunchWithSuccessCooldown(inst, scheduler, options);
}

/** Lua 1486-1526: HAUNTFIX comments out dropping a held item. */
export function MakeHauntableLaunchAndDropFirstItem(inst: ItemEntity, scheduler: GameTimeScheduler): Hauntable {
  return makeHauntableLaunchWithSuccessCooldown(inst, scheduler, {});
}

/** An entity with a declared inst.Physics; `PrefabInstance` is one. */
export interface PhysicsEntity {
  readonly physics: PhysicsState;
}

interface PropagatorOptions {
  readonly scheduler?: GameTimeScheduler;
  readonly watchWorldContent?: GetWatchWorldContent;
  readonly fixed?: Partial<Pick<Propagator, 'flashpoint' | 'propagaterange' | 'heatoutput'>>;
}

function addPropagator(inst: PrefabInstance, size: PropagatorSize, options: PropagatorOptions): Propagator {
  // propagator.lua OnUpdate queries TheSim in world units and excludes TARGET_CANT_TAGS.
  return addComponent(
    inst,
    'propagator',
    Propagator,
    size,
    radius => inst.TheSim.FindEntities(inst.position, radius, undefined, PROPAGATOR_CANT_TAGS),
    dstUnitsToWorld(1),
    options.scheduler,
    options.watchWorldContent,
    options.fixed,
  );
}

export function MakeSmallPropagator(inst: PrefabInstance, options: PropagatorOptions = {}): Propagator {
  // Lua 201-210: add the component with the small preset and DefaultIgniteFn handled by Propagator.
  const propagator = addPropagator(inst, 'small', options);
  // Lua 212: return propagator
  return propagator;
}

export function MakeMediumPropagator(inst: PrefabInstance, options: PropagatorOptions = {}): Propagator {
  // Lua 216-225: add the component with the medium preset and DefaultIgniteFn handled by Propagator.
  const propagator = addPropagator(inst, 'medium', options);
  // Lua 227: return propagator
  return propagator;
}

export function MakeLargePropagator(inst: PrefabInstance, options: PropagatorOptions = {}): Propagator {
  // Lua 231-240: add the component with the large preset and DefaultIgniteFn handled by Propagator.
  const propagator = addPropagator(inst, 'large', options);
  // Lua 242: return propagator
  return propagator;
}

export const propagatorMakers = {
  small: MakeSmallPropagator,
  medium: MakeMediumPropagator,
  large: MakeLargePropagator,
} as const;

export type PropagatorSize = keyof typeof propagatorMakers;

/** standardcomponents.lua defaults used by the non-structure burnable prefabs. */
export function DefaultBurnFn(inst: PrefabInstance): void {
  if (!inst.hasTag('tree') && !inst.hasTag('structure')) {
    inst.persists = false;
  }
}

export function DefaultExtinguishFn(inst: PrefabInstance): void {
  if (!inst.hasTag('tree') && !inst.hasTag('structure')) {
    inst.persists = true;
  }
}

interface BurntWorld {
  spawnGroundItem: SpawnGroundItem;
  isOcean?(position: ReadonlyVector3): boolean;
}

const ASH_MAX_STACK = 40; // ash.lua: TUNING.STACK_SIZE_SMALLITEM

export function DefaultBurntFn(inst: PrefabInstance, world: BurntWorld, beforeRemove?: () => void): void {
  inst.components.growable?.StopGrowing();
  if (inst.components.workable?.GetWorkAction() !== 'HAMMER') {
    inst.components.workable?.SetWorkLeft(0);
  }
  // Lua 31-41: ash stays at the burnt entity's position and inherits its stack size, up to the ash stack limit.
  if (!world.isOcean?.(inst.position)) {
    const count = Math.min(ASH_MAX_STACK, inst.components.stackable?.count ?? 1);
    world.spawnGroundItem({ ...catalog.items.ash, itemId: 'ash', count }, inst.position);
  }
  // Lua 43: inst:Remove()
  beforeRemove?.();
  inst.remove();
}

type BurnOffset = Parameters<Burnable['AddBurnFX']>[1];

interface BurnableOptions {
  readonly scheduler?: GameTimeScheduler;
  readonly world?: BurntWorld;
  readonly fire?: FireFxHost;
}

/** Spawn the effects declared by Burnable using the world's shared fire resources. */
export function bindBurnableFire(inst: PrefabInstance, burnable: Burnable, fire: FireFxHost): void {
  burnable.SetFXSpawner(data => (data.prefab === FIRE_ID ? fire.spawn(inst) : undefined));
  burnable.SetSmokeSpawner(data => fire.spawnSmoke(inst, data));
}

function makeBurnable(
  inst: PrefabInstance,
  fxLevel: number,
  time: number,
  offset: BurnOffset | undefined,
  structure: boolean | undefined,
  sym: string | undefined,
  options: BurnableOptions | undefined,
): Burnable {
  // Lua 165-168, 177-180, 189-192: add the burnable and declare its generic fire.
  const burnable = addComponent(inst, 'burnable', Burnable, options?.scheduler);
  burnable.SetFXLevel(fxLevel);
  burnable.SetBurnTime(time);
  burnable.AddBurnFX(FIRE_ID, offset ?? { x: 0, y: 0, z: 0 }, sym);
  // Lua 169-171, 181-183, 193-195: register the default callbacks.
  burnable.SetOnIgniteFn(() => DefaultBurnFn(inst));
  burnable.SetOnExtinguishFn(() => DefaultExtinguishFn(inst));
  burnable.SetOnBurntFn(() => {
    if (structure) {
      DefaultBurntStructureFn(inst);
      removeComponent(inst, 'burnable'); // Lua 127-129 of DefaultBurntStructureFn.
    } else {
      if (!options?.world) {
        throw new Error(`${inst.prefab} needs a world to spawn ash`);
      }
      DefaultBurntFn(inst, options.world);
    }
  });
  if (options?.fire) {
    bindBurnableFire(inst, burnable, options.fire);
  }
  return burnable;
}

export function MakeSmallBurnable(
  inst: PrefabInstance,
  time?: number,
  offset?: BurnOffset,
  structure?: boolean,
  sym?: string,
  options?: BurnableOptions,
): Burnable {
  // Lua 165-173: use FX level 2 and default to 10 seconds.
  return makeBurnable(inst, 2, time ?? 10, offset, structure, sym, options);
}

export function MakeMediumBurnable(
  inst: PrefabInstance,
  time?: number,
  offset?: BurnOffset,
  structure?: boolean,
  sym?: string,
  options?: BurnableOptions,
): Burnable {
  // Lua 177-185: use FX level 3 and default to 20 seconds.
  return makeBurnable(inst, 3, time ?? 20, offset, structure, sym, options);
}

export function MakeLargeBurnable(
  inst: PrefabInstance,
  time?: number,
  offset?: BurnOffset,
  structure?: boolean,
  sym?: string,
  options?: BurnableOptions,
): Burnable {
  // Lua 189-197: use FX level 4 and default to 30 seconds.
  return makeBurnable(inst, 4, time ?? 30, offset, structure, sym, options);
}

export const burnableMakers = {
  2: MakeSmallBurnable,
  3: MakeMediumBurnable,
  4: MakeLargeBurnable,
} as const;

type BurnableCharacterOptions = Pick<PropagatorOptions, 'scheduler' | 'watchWorldContent'>;

function addCharacterBurnFX(burnable: Burnable, sym?: string, offset?: BurnOffset, scale?: number): void {
  // Lua 250, 263, 276: the default offset depends on whether the fire follows a symbol.
  const position = offset ?? (sym === undefined ? { x: 0, y: 0.1, z: 0 } : { x: 0, y: 0, z: 0.1 });
  burnable.AddBurnFX('character_fire', position, sym, undefined, scale);
}

/** standardcomponents.lua MakeSmallBurnableCharacter (Lua 245-256). */
export function MakeSmallBurnableCharacter(
  inst: PrefabInstance,
  sym?: string,
  offset?: BurnOffset,
  options: BurnableCharacterOptions = {},
): readonly [Burnable, Propagator] {
  // Lua 246-250: add the burnable, configure it and declare the character fire.
  const burnable = addComponent(inst, 'burnable', Burnable, options.scheduler);
  burnable.SetFXLevel(1);
  burnable.SetBurnTime(6);
  burnable.canlight = false;
  addCharacterBurnFX(burnable, sym, offset);
  // Lua 252-255: spreading uses the small preset and does not accept heat.
  const propagator = MakeSmallPropagator(inst, options);
  propagator.acceptsheat = false;
  return [burnable, propagator];
}

/** standardcomponents.lua MakeMediumBurnableCharacter (Lua 258-269). */
export function MakeMediumBurnableCharacter(
  inst: PrefabInstance,
  sym?: string,
  offset?: BurnOffset,
  options: BurnableCharacterOptions = {},
): readonly [Burnable, Propagator] {
  // Lua 259-263: the medium burnable still uses a small propagator.
  const burnable = addComponent(inst, 'burnable', Burnable, options.scheduler);
  burnable.SetFXLevel(2);
  burnable.canlight = false;
  burnable.SetBurnTime(8);
  addCharacterBurnFX(burnable, sym, offset);
  // Lua 265-268: local propagator = MakeSmallPropagator(inst)
  const propagator = MakeSmallPropagator(inst, options);
  propagator.acceptsheat = false;
  return [burnable, propagator];
}

/** standardcomponents.lua MakeLargeBurnableCharacter (Lua 271-282). */
export function MakeLargeBurnableCharacter(
  inst: PrefabInstance,
  sym?: string,
  offset?: BurnOffset,
  scale?: number,
  options: BurnableCharacterOptions = {},
): readonly [Burnable, Propagator] {
  // Lua 272-276: the large burnable also forwards the optional fire scale.
  const burnable = addComponent(inst, 'burnable', Burnable, options.scheduler);
  burnable.SetFXLevel(3);
  burnable.canlight = false;
  burnable.SetBurnTime(10);
  addCharacterBurnFX(burnable, sym, offset, scale);
  // Lua 278-281: local propagator = MakeLargePropagator(inst)
  const propagator = MakeLargePropagator(inst, options);
  propagator.acceptsheat = false;
  return [burnable, propagator];
}

/** standardcomponents.lua MakeNoGrowInWinter: the instance owns the world-state binding. */
export function MakeNoGrowInWinter(
  inst: PrefabInstance & { components: { pickable: Pickable } },
  watch: GetWatchWorldContent | undefined = getBoundWatchWorldContent(),
): void {
  const season = watch?.(WorldContentKey.Season, stop => inst.onRemove(stop));
  if (!season) {
    return;
  }
  const toggle = (winter: boolean) => {
    if (winter) {
      inst.components.pickable.pause();
    } else {
      inst.components.pickable.resume();
    }
  };
  let winter: boolean | undefined;
  createRenderEffect(() => {
    const next = season.get().season === 'winter';
    if (next === winter) {
      return;
    }
    winter = next;
    untrack(() => toggle(next));
  });
}

/**
 * standardcomponents.lua MakeSnowCoveredPristine: the snow symbol override, the SnowCovered tag and the hidden snow layer.
 * The engine reads that tag (TheSim:HandleAllSnowSymbols), so the sprite declares it for the display, which then shows
 * the layer while the world is snow covered.
 */
export function MakeSnowCoveredPristine(inst: PrefabInstance): void {
  inst.sprite.setSymbolOverride('snow', 'snow.zip', 'snow');
  inst.addTag('SnowCovered');
  inst.sprite.setSnowCovered();
  inst.sprite.hideLayer('snow');
}

/**
 * standardcomponents.lua MakeSnowCovered: MakeSnowCoveredPristine unless the prefab already called it. Its Show/Hide by
 * TheWorld.state.issnowcovered, like every later change, is the display's HandleAllSnowSymbols. The caller adds
 * MakeLunarHailBuildup's lunarhailbuildup itself.
 */
export function MakeSnowCovered(inst: PrefabInstance): void {
  if (!inst.hasTag('SnowCovered')) {
    MakeSnowCoveredPristine(inst);
  }
}

/** The snow block a prefab schema records for MakeSnowCovered and UpdateLunarHailBuildup. */
export interface SnowBuildupSymbols {
  readonly build: string;
  readonly symbol: string;
  readonly source: string;
  readonly buildup: string;
  readonly snowyBuildup: string;
}

/** UpdateLunarHailBuildup's fixed names: `snow` is overridden from snow.zip by the buildup's state. */
export const LUNARHAIL_SNOW_SYMBOLS: SnowBuildupSymbols = {
  build: 'snow',
  symbol: 'snow',
  source: 'snow',
  buildup: 'lunarhail_buildup',
  snowyBuildup: 'lunarhail_snow_buildup',
};

/**
 * standardcomponents.lua MakeLunarHailBuildup's look: UpdateLunarHailBuildup, run on lunarhailbuildupworkablestatechanged
 * and when issnowcovered changes, is the display's. The prefab declares the schema's symbols and the component's
 * read-only buildupWorkable at creation; accumulation, decay, knocking off and saving stay the component's.
 */
export function declareLunarHailBuildup(
  inst: PrefabInstance,
  snow: SnowBuildupSymbols,
  buildup: LunarHailBuildup,
): void {
  inst.sprite.setLunarHailBuildup({
    archive: `${snow.build}.zip`,
    symbol: snow.symbol,
    snow: snow.source,
    buildup: snow.buildup,
    snowyBuildup: snow.snowyBuildup,
    workable: buildup.buildupWorkable,
  });
}

/**
 * standardcomponents.lua DefaultBurntStructureFn for the components structures here have. Its caller performs
 * the last step, RemoveComponent("burnable"), after the other components have handled burntup.
 */
export function DefaultBurntStructureFn(inst: PrefabInstance, clip = 'burnt', workLeft = 1): void {
  inst.addTag('burnt');
  inst.components.burnable!.canlight = false;
  inst.AnimState.PlayAnimation(clip, true);
  inst.PushEvent('burntup', undefined);
  for (const name of ['idlesound', 'sound', 'loop', 'snd']) {
    inst.SoundEmitter?.KillSound(name);
  }
  inst.minimap.SetEnabled(false);
  inst.components.workable?.SetWorkLeft(workLeft);
  const container = inst.components.container;
  if (container) {
    container.DropEverything(inst.position);
    container.Close();
    releaseBuildingContainer(inst);
  }
  const stewer = inst.components.stewer;
  if (stewer) {
    stewer.StopCooking('fire');
    removeComponent(inst, 'stewer');
  }
  const grower = inst.components.grower;
  if (grower) {
    grower.Reset('fire');
    removeComponent(inst, 'grower');
  }
  removeComponent(inst, 'prototyper');
}

/** The onsave of a burnable structure's prefab: a burning structure saves as burnt. */
export function onsaveBurnt(inst: PrefabInstance, data: EntityPersistData): void {
  if (inst.hasTag('burnt') || inst.components.burnable?.IsBurning()) {
    (data.building ??= {}).burnt = true;
  }
}

/** The onload of a burnable structure's prefab: data.burnt runs the burnable's onburnt. */
export function onloadBurnt(inst: PrefabInstance, data: EntityPersistData): void {
  if (data.building?.burnt) {
    inst.components.burnable!.onburnt?.(inst);
  }
}

/**
 * standardcomponents.lua MakeObstaclePhysics(inst, rad, height): declares a static capsule; the entity's
 * `PhysicsBinding` builds and registers the body. `rad` and `height` are in DST units.
 */
export function MakeObstaclePhysics(inst: PhysicsEntity, rad: number, height = 2): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS);
  phys.SetCapsule(rad, height);
  return phys;
}

const placedObjectTasks = new WeakMap<PrefabInstance, EntityTask>();

/** standardcomponents.lua PreventCharacterCollisionsWithPlacedObjects. */
export function PreventCharacterCollisionsWithPlacedObjects(inst: PrefabInstance, height: number): void {
  const fullRadius = inst.physicsRadiusOverride;
  if (fullRadius === undefined) {
    return;
  }

  const physics = inst.physics;
  physics.ClearCollidesWith(COLLISION.CHARACTERS);
  placedObjectTasks.get(inst)?.Cancel();
  let currentRadius = fullRadius;
  let characterPassthrough = true;
  const update = () => {
    let radius = fullRadius;
    for (const character of inst.TheSim.FindEntities(
      inst.position,
      2 * WORLD_SCALE,
      ['character', 'locomotor'],
      ['INLIMBO'],
    )) {
      if (character.IsVisible()) {
        const clearance = (inst.position.distanceTo(character.position) - character.getPhysicsRadius()) / WORLD_SCALE;
        radius = Math.min(radius, clearance);
        if (radius <= 0) {
          return;
        }
      }
    }
    if (radius !== currentRadius) {
      currentRadius = radius;
      physics.SetCapsule(radius, height);
      physics.Teleport();
    }
    if (characterPassthrough) {
      characterPassthrough = false;
      physics.CollidesWith(COLLISION.CHARACTERS);
    }
    if (radius >= fullRadius) {
      task.Cancel();
      placedObjectTasks.delete(inst);
    }
  };
  const task = inst.DoPeriodicTask(0.5, update);
  placedObjectTasks.set(inst, task);
  update();
}

/**
 * standardcomponents.lua MakeWaterObstaclePhysics(inst, rad, height, restitution), body only: an obstacle that also
 * collides with other obstacles. As with MakeObstaclePhysics, the prefab's fn adds the `blocker` tag and the
 * waterphysics component (with its restitution) where the source calls the helper.
 */
export function MakeWaterObstaclePhysics(inst: PhysicsEntity, rad: number, height = 2): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS, COLLISION.OBSTACLES);
  phys.SetCapsule(rad, height);
  return phys;
}

/**
 * standardcomponents.lua MakeHeavyObstaclePhysics(inst, rad, height): the same static capsule as an obstacle, plus the
 * `blocker` tag. Friction, damping and restitution only matter once the heavyobstaclephysics component turns it into an item.
 */
export function MakeHeavyObstaclePhysics(
  inst: PhysicsEntity & { addTag(tag: string): void },
  rad: number,
  height = 2,
): PhysicsState {
  inst.addTag('blocker');
  return MakeObstaclePhysics(inst, rad, height);
}

/**
 * standardcomponents.lua MakeSmallHeavyObstaclePhysics(inst, rad, height): the inventory physics a held piece turns
 * into, then a small obstacle that collides with items and characters, plus the `blocker` tag.
 */
export function MakeSmallHeavyObstaclePhysics(
  inst: PhysicsEntity & { addTag(tag: string): void },
  rad: number,
  height = 2,
): PhysicsState {
  inst.addTag('blocker');
  const phys = inst.physics;
  phys.SetFriction(0.1);
  phys.SetDamping(0);
  phys.SetRestitution(0);
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.SMALLOBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS);
  phys.SetCapsule(rad, height);
  return phys;
}

/** standardcomponents.lua MakeSmallObstaclePhysics(inst, rad, height): collides with characters but not giants. */
export function MakeSmallObstaclePhysics(inst: PhysicsEntity, rad: number, height = 2): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.SMALLOBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS);
  phys.SetCapsule(rad, height);
  return phys;
}

/** standardcomponents.lua MakeInventoryPhysics (Lua 371-387). PhysicsState stores the sphere radius in DST units. */
export function MakeInventoryPhysics(inst: PhysicsEntity, mass = 1, rad = 0.5): PhysicsState {
  // Lua 374: local phys = inst.entity:AddPhysics()
  const phys = inst.physics;
  // Lua 375-384: apply the inventory body's mass, contact properties and collision filters.
  phys.SetMass(mass);
  phys.SetFriction(0.1);
  phys.SetDamping(0);
  phys.SetRestitution(0.5);
  phys.SetCollisionGroup(COLLISION.ITEMS);
  phys.SetCollisionMask(COLLISION.WORLD, COLLISION.OBSTACLES, COLLISION.SMALLOBSTACLES);
  // Lua 385: PhysicsBinding converts rad when it creates the sphere.
  phys.SetSphere(rad);
  // Lua 386: return phys
  return phys;
}

/** standardcomponents.lua MakeFlyingGiantCharacterPhysics: a flying giant collides with world, characters and giants. */
export function MakeFlyingGiantCharacterPhysics(inst: PhysicsEntity, mass: number, rad: number): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(mass);
  phys.SetFriction(0);
  phys.SetDamping(5);
  phys.SetCollisionGroup(COLLISION.GIANTS);
  phys.SetCollisionMask(COLLISION.WORLD, COLLISION.CHARACTERS, COLLISION.GIANTS);
  phys.SetCapsule(rad, 1);
  return phys;
}

/** COLLISION masks of a character: SGwilson ToggleOnPhysics and ChangeToCharacterPhysics share it. */
export const CHARACTER_COLLISION_MASK = [
  COLLISION.WORLD,
  COLLISION.OBSTACLES,
  COLLISION.SMALLOBSTACLES,
  COLLISION.CHARACTERS,
  COLLISION.GIANTS,
] as const;

/**
 * standardcomponents.lua MakeCharacterPhysics(inst, mass, rad): a moving capsule, a circle on the ground plane.
 * `PhysicsBinding` makes it one sphere and applies the zero friction and SetDamping(5) after each step.
 */
export function MakeCharacterPhysics(inst: PhysicsEntity, mass: number, rad: number): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(mass);
  phys.SetFriction(0);
  phys.SetDamping(5);
  phys.SetCollisionGroup(COLLISION.CHARACTERS);
  phys.SetCollisionMask(...CHARACTER_COLLISION_MASK);
  phys.SetCapsule(rad, 1);
  return phys;
}

/**
 * standardcomponents.lua MakeGhostPhysics(inst, mass, rad), outside a world whose flyers cross barriers: the mask
 * leaves out obstacles, so the binding lets the ghost stand on the ground and pass through everything else.
 */
export function MakeGhostPhysics(inst: PhysicsEntity, mass: number, rad: number): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(mass);
  phys.SetFriction(0);
  phys.SetDamping(5);
  phys.SetCollisionGroup(COLLISION.CHARACTERS);
  phys.SetCollisionMask(COLLISION.WORLD, COLLISION.CHARACTERS, COLLISION.GIANTS);
  phys.SetCapsule(rad, 1);
  return phys;
}

/** standardcomponents.lua MakePondPhysics(inst, rad, height). */
export function MakePondPhysics(
  inst: PhysicsEntity & { addTag(tag: string): void },
  rad: number,
  height = 2,
): PhysicsState {
  inst.addTag('blocker');
  return MakeObstaclePhysics(inst, rad, height);
}

/** standardcomponents.lua ChangeToObstaclePhysics(inst): the collider keeps its shape. */
export function ChangeToObstaclePhysics(inst: PhysicsEntity): void {
  const phys = inst.physics;
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetMass(0);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS);
}

/** standardcomponents.lua RemovePhysicsColliders(inst): a static body keeps its radius but stops colliding. */
export function RemovePhysicsColliders(inst: PhysicsEntity): void {
  const phys = inst.physics;
  if (!phys.json.value) {
    return;
  }
  if (phys.GetMass() > 0) {
    phys.SetCollisionMask(COLLISION.GROUND);
  } else {
    phys.ClearCollisionMask();
  }
}

/** standardcomponents.lua shatterfx.character. */
const SHATTER_FX_CHARACTER = 'shatter';

/** What a freezable character reaches in its world: game time and SpawnPrefab of its shatter fx. */
export interface FreezableWorld {
  readonly scheduler: GameTimeScheduler;
  readonly fx?: Pick<import('./world_fx').WorldFx, 'shatter'>;
}

/** An inst that takes freezable, as the Make*FreezableCharacter callers declare it. */
export type FreezableCharacter = PrefabInstance & {
  readonly components: PrefabInstance['components'] & { freezable?: Freezable };
};
type ShatterOffset = { readonly x: number; readonly y: number; readonly z: number };

/**
 * standardcomponents.lua Make{Tiny,Small,Medium,Large,Huge}FreezableCharacter: freezable with the size's shatter fx
 * level and resistance, and one `shatter` fx at `offset`. The fx is placed at the inst's position plus the offset; its
 * Follower on `sym` (a symbol of the inst's art) is not ported.
 */
function MakeFreezableCharacter(
  inst: FreezableCharacter,
  fxlevel: number,
  resistance: number | undefined,
  world: FreezableWorld,
  sym?: string,
  offset: ShatterOffset = { x: 0, y: 0, z: 0 },
): Freezable {
  const freezable = addComponent(inst, 'freezable', Freezable, world.scheduler, (fx, level) => {
    const { x, y, z } = inst.position;
    world.fx?.shatter(new THREE.Vector3(x + fx.x, y + fx.y, z + fx.z), level);
  });
  freezable.SetShatterFXLevel(fxlevel);
  if (resistance !== undefined) {
    freezable.SetResistance(resistance);
  }
  freezable.AddShatterFX(SHATTER_FX_CHARACTER, offset, sym);
  return freezable;
}
export const MakeTinyFreezableCharacter = (
  inst: FreezableCharacter,
  world: FreezableWorld,
  sym?: string,
  offset?: ShatterOffset,
) => MakeFreezableCharacter(inst, 1, undefined, world, sym, offset);
export const MakeSmallFreezableCharacter = (
  inst: FreezableCharacter,
  world: FreezableWorld,
  sym?: string,
  offset?: ShatterOffset,
) => MakeFreezableCharacter(inst, 2, undefined, world, sym, offset);
export const MakeMediumFreezableCharacter = (
  inst: FreezableCharacter,
  world: FreezableWorld,
  sym?: string,
  offset?: ShatterOffset,
) => MakeFreezableCharacter(inst, 3, 2, world, sym, offset);
export const MakeLargeFreezableCharacter = (
  inst: FreezableCharacter,
  world: FreezableWorld,
  sym?: string,
  offset?: ShatterOffset,
) => MakeFreezableCharacter(inst, 4, 3, world, sym, offset);
export const MakeHugeFreezableCharacter = (
  inst: FreezableCharacter,
  world: FreezableWorld,
  sym?: string,
  offset?: ShatterOffset,
) => MakeFreezableCharacter(inst, 5, 4, world, sym, offset);

/**
 * standardcomponents.lua MakeForgeRepairable(inst, material, onbroken, onrepaired), for an item with finiteuses (the
 * armor and fueled branches have no ported forge item): running out of uses unequips the item into its owner's
 * inventory and calls onbroken instead of removing it, and forgerepairable takes the material and onrepaired.
 */
export function MakeForgeRepairable(
  inst: ItemEntity,
  material: string,
  onbroken?: (inst: ItemEntity) => void,
  onrepaired?: ForgeRepairableOnRepairedFn<ItemEntity>,
): void {
  const _onbroken = (inst: ItemEntity): boolean => {
    const equippable = inst.components.equippable;
    if (equippable?.IsEquipped()) {
      const owner = inst.components.inventoryitem.owner;
      const inventory = (owner?.components as { inventory?: EquipmentInventory } | undefined)?.inventory;
      if (owner && inventory) {
        const item = inventory.Unequip(equippable.equipslot);
        if (item) {
          // inventory:GiveItem(item, nil, owner:GetPosition()): the position only aims the pickup animation.
          inventory.GiveItem(item);
        }
      }
    }
    onbroken?.(inst);
    // The item stays.
    return true;
  };
  inst.components.finiteuses.setOnFinished(_onbroken);
  const forgerepairable = addComponent(inst, 'forgerepairable', ForgeRepairable<ItemEntity>);
  forgerepairable.SetRepairMaterial(material);
  forgerepairable.SetOnRepaired(onrepaired);
}

/**
 * standardcomponents.lua MakeInventoryFloatable(inst, size, offset, scale, swap_bank, float_index, swap_data): the
 * floater, its size, vertical offset and scale, and the bank it swaps to while floating.
 */
export function MakeInventoryFloatable(
  inst: PrefabInstance & FloaterInst,
  size: FloaterSize = 'small',
  offset?: number,
  scale?: number | readonly [number, number, number],
  swap_bank?: boolean,
  float_index?: number,
  swap_data?: FloaterSwapData,
): Floater {
  const floater = addComponent(inst, 'floater', Floater);
  floater.SetSize(size);
  if (offset !== undefined) {
    floater.SetVerticalOffset(offset);
  }
  if (scale !== undefined) {
    floater.SetScale(scale);
  }
  if (swap_bank) {
    floater.SetBankSwapOnFloat(swap_bank, float_index, swap_data);
  } else if (swap_data) {
    floater.SetSwapData(swap_data);
  }
  return floater;
}
