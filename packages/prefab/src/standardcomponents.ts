import * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { addComponent, removeComponent } from './components';
import { Burnable } from '../../componets/src/burnable';
import { FIRE_ID } from './fire';
import { Launch } from './physics';
import type { FireFxHost } from './treeFire';
import { Freezable } from '../../componets/src/freezable';
import { WaterPhysics } from '../../componets/src/waterphysics';
import { Floater, type FloaterInst, type FloaterSize, type FloaterSwapData } from '../../componets/src/floater';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import {
  Hauntable,
  HAUNT_COOLDOWN_MEDIUM,
  HAUNT_COOLDOWN_SMALL,
  HAUNT_PANIC_TIME_SMALL,
  HAUNT_SMALL,
  HAUNT_TINY,
  type HauntableOnHauntFn,
  type Haunter,
} from '../../componets/src/hauntable';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { ItemHolder } from '../../componets/src/inventoryitem';
import { Eater } from '../../componets/src/eater';
import type { EquipmentInventory } from '../../inventory/src/creatureInventory';
import { ForgeRepairable, type ForgeRepairableOnRepairedFn } from '../../componets/src/forgerepairable';
import { COLLISION, type PhysicsState } from '../../componets/src/physicsState';
import { releaseBuildingContainer } from './containers';
import type { EntityTask, PrefabInstance } from './prefabInstance';
import type { PrefabWorldContext } from './worldContext';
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
import {
  LUNARHAIL_BUILDUP_DECAY_RATE,
  LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
  LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_LARGE,
  LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_MEDIUM,
  LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_SMALL,
  LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE,
  LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM,
  LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_SMALL,
  LunarHailBuildup,
} from '../../componets/src/lunarhailbuildup';
import { TheSim } from './TheSim';

/** World units per DST unit. */
export { WORLD_SCALE } from './tile';

/** Cannon group of the world's ground body. */
export { GROUND_COLLISION_GROUP } from '../../componets/src/physicsBinding';

/** `if not inst.components.hauntable then inst:AddComponent("hauntable") end`. */
function ensureHauntable(inst: PrefabInstance): Hauntable {
  return inst.components.hauntable ?? addComponent(inst, 'hauntable', Hauntable);
}

/** standardcomponents.lua MakeHauntable (Lua 1047-1051). */
export function MakeHauntable(inst: PrefabInstance, cooldown?: number, haunt_value?: number): void {
  const hauntable = ensureHauntable(inst);
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_SMALL);
  hauntable.SetHauntValue(haunt_value ?? HAUNT_TINY);
}

/** Lua 1107-1122: HAUNTFIX comments out the work attempt, leaving return false. */
export function MakeHauntableWork(
  inst: PrefabInstance,
  _chance?: number,
  cooldown?: number,
  _haunt_value?: number,
): void {
  const hauntable = ensureHauntable(inst);
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_SMALL);
  // Not ported (Lua 1111-1119): the work attempt with chance and haunt_value is commented out (#HAUNTFIX).
  hauntable.SetOnHauntFn(() => false);
}

/** Lua 1124-1153: HAUNTFIX comments out both attempts, leaving ret false. */
export function MakeHauntableWorkAndIgnite(
  inst: PrefabInstance,
  _work_chance?: number,
  _ignite_chance?: number,
  cooldown?: number,
  _work_haunt_value?: number,
  _ignite_haunt_value?: number,
): void {
  const hauntable = ensureHauntable(inst);
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_MEDIUM);
  // Not ported (Lua 1129-1150): the work and ignition attempts are commented out (#HAUNTFIX).
  hauntable.SetOnHauntFn(() => false);
}

/** Lua 1173-1189: HAUNTFIX comments out the ignition attempt, leaving return false. */
export function MakeHauntableIgnite(
  inst: PrefabInstance,
  _chance?: number,
  cooldown?: number,
  _haunt_value?: number,
): void {
  const hauntable = ensureHauntable(inst);
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_MEDIUM);
  // Not ported (Lua 1177-1186): the ignition attempt with chance and haunt_value is commented out (#HAUNTFIX).
  hauntable.SetOnHauntFn(() => false);
}

const HAUNT_CHANCE_ALWAYS = 1;
const HAUNT_CHANCE_HALF = 0.5;
const LAUNCH_SPEED_SMALL = 3;

/** Lua 1219-1253: SpawnPrefab(newprefab), one of them at random, takes the inst's place. */
function DoChangePrefab(
  inst: PrefabInstance,
  newprefab: string | readonly string[],
  haunter: Haunter,
  nofx?: boolean,
): void {
  const position = inst.getPosition();
  if (!nofx) {
    inst.worldServices?.fx?.spawn('small_puff', position);
  }
  const _new = inst.worldServices?.spawnPrefab?.(
    typeof newprefab === 'string' ? newprefab : newprefab[Math.floor(Math.random() * newprefab.length)],
    position,
  );
  if (_new !== undefined) {
    // Lua 1226-1228
    const newstackable = _new.components.stackable;
    const stackable = inst.components.stackable;
    if (newstackable !== undefined && stackable !== undefined && stackable.IsStack()) {
      newstackable.SetStackSize(Math.min(newstackable.maxsize, stackable.StackSize()));
    }
    // Not ported (Lua 1229-1231): moisture; no item that changes prefab when haunted is wet.
    //   new.components.inventoryitem:InheritMoisture(inst.components.inventoryitem:GetMoisture(), ...)
    // Lua 1232-1234
    const newperishable = _new.components.perishable;
    const perishable = inst.components.perishable;
    if (newperishable !== undefined && perishable !== undefined) {
      newperishable.SetPercent(perishable.GetPercent());
    }
    // Not ported (Lua 1235-1240): fueled and finiteuses; no item with either changes prefab when haunted.
    const home = inst.components.homeseeker?.home;
    inst.PushEvent('detachchild');
    if (home !== undefined && home.components.childspawner !== undefined) {
      home.components.childspawner.TakeOwnership(_new as never);
    }
    _new.PushEvent('spawnedfromhaunt', { haunter, oldPrefab: inst });
    inst.PushEvent('despawnedfromhaunt', { haunter, newPrefab: _new });
    inst.persists = false;
    inst.Hide();
    inst.DoTaskInTime(0, () => inst.remove());
  }
}

/** standardcomponents.lua MakeHauntableChangePrefab (Lua 1255-1270). */
export function MakeHauntableChangePrefab(
  inst: PrefabInstance,
  newprefab: string | readonly string[] | undefined,
  chance?: number,
  haunt_value?: number,
  nofx?: boolean,
): void {
  if (newprefab === undefined || newprefab.length <= 0) {
    return;
  }
  const hauntable = ensureHauntable(inst);
  hauntable.cooldown_on_successful_haunt = false;
  hauntable.SetOnHauntFn((_, haunter) => {
    if (Math.random() <= (chance ?? HAUNT_CHANCE_HALF)) {
      DoChangePrefab(inst, newprefab, haunter, nofx);
      hauntable.SetHauntValueForHaunt(haunt_value ?? HAUNT_SMALL);
      return true;
    }
    return false;
  });
}

/** standardcomponents.lua MakeHauntablePanic (Lua 1339-1357). */
export function MakeHauntablePanic(
  inst: PrefabInstance,
  panictime?: number,
  chance?: number,
  cooldown?: number,
  haunt_value?: number,
): void {
  const hauntable = ensureHauntable(inst);
  hauntable.panicable = true;
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_MEDIUM);
  hauntable.SetOnHauntFn(() => {
    // Lua 1344-1346: wake a sleeper before rolling for panic.
    inst.components.sleeper?.WakeUp();
    // Lua 1348-1355: the panic timer is active only on a successful roll.
    if (Math.random() <= (chance ?? HAUNT_CHANCE_ALWAYS)) {
      hauntable.Panic(panictime ?? HAUNT_PANIC_TIME_SMALL);
      hauntable.SetHauntValueForHaunt(haunt_value ?? HAUNT_SMALL);
      return true;
    }
    return false;
  });
}

/** Lua 1359-1382: HAUNTFIX leaves the panic branch, including its successful result. */
export function MakeHauntablePanicAndIgnite(
  inst: PrefabInstance & { random?: () => number },
  panictime?: number,
  panicchance?: number,
  _ignitechance?: number,
  cooldown?: number,
  panic_haunt_value?: number,
  _ignite_haunt_value?: number,
): void {
  const hauntable = ensureHauntable(inst);
  hauntable.panicable = true;
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_MEDIUM);
  hauntable.SetOnHauntFn(() => {
    // Lua 1364-1368: this variant rolls without waking the sleeper.
    if ((inst.random?.() ?? Math.random()) <= (panicchance ?? HAUNT_CHANCE_ALWAYS)) {
      hauntable.Panic(panictime ?? HAUNT_PANIC_TIME_SMALL);
      hauntable.SetHauntValueForHaunt(panic_haunt_value ?? HAUNT_SMALL);
      // Not ported (Lua 1369-1377): the ignition attempt with ignitechance and ignite_haunt_value is commented out.
      return true;
    }
    return false;
  });
}

type LaunchHauntEntity = PrefabInstance & {
  components: {
    inventoryitem?: { readonly isLanded: boolean; SetLanded(landed: boolean, poll: boolean): void };
    inventoryphysics?: Pick<import('../../componets/src/inventoryphysics').InventoryPhysics, 'Launch'>;
  };
};

function updateHauntedLanding(inst: LaunchHauntEntity): void {
  const item = inst.components.inventoryitem;
  if (item?.isLanded) {
    item.SetLanded(false, true);
  }
}

/** standardcomponents.lua MakeHauntableLaunch (Lua 1053-1069). */
export function MakeHauntableLaunch(
  inst: LaunchHauntEntity,
  chance?: number,
  speed?: number,
  cooldown?: number,
  haunt_value?: number,
): void {
  const hauntable = ensureHauntable(inst);
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_SMALL);
  hauntable.SetOnHauntFn((_inst, haunter) => {
    // Lua 1057-1067: launch on a successful roll and let the inventory item settle again.
    if (Math.random() <= (chance ?? HAUNT_CHANCE_ALWAYS)) {
      Launch(inst, haunter, speed ?? LAUNCH_SPEED_SMALL);
      hauntable.SetHauntValueForHaunt(haunt_value ?? HAUNT_TINY);
      updateHauntedLanding(inst);
      return true;
    }
    return false;
  });
}

/** Lua 1191-1217: HAUNTFIX leaves the launch, but comments out the true result with the ignition attempt. */
export function MakeHauntableLaunchAndIgnite(
  inst: LaunchHauntEntity,
  launchchance?: number,
  _ignitechance?: number,
  speed?: number,
  cooldown?: number,
  launch_haunt_value?: number,
  _ignite_haunt_value?: number,
): void {
  const hauntable = ensureHauntable(inst);
  hauntable.SetCooldown(cooldown ?? HAUNT_COOLDOWN_SMALL);
  hauntable.SetOnHauntFn((_inst, haunter) => {
    // Lua 1195-1202: launch and restart the landing check on a successful roll.
    if (Math.random() <= (launchchance ?? HAUNT_CHANCE_ALWAYS)) {
      Launch(inst, haunter, speed ?? LAUNCH_SPEED_SMALL);
      hauntable.SetHauntValueForHaunt(launch_haunt_value ?? HAUNT_TINY);
      updateHauntedLanding(inst);
    }
    // Not ported (Lua 1204-1215): the ignition attempt and its return true are commented out (#HAUNTFIX).
    return false;
  });
}

/** Lua 1064-1072. */
const OnHauntLaunch = (inst: LaunchHauntEntity, haunter: Parameters<typeof Launch>[1]): boolean => {
  Launch(inst, haunter, LAUNCH_SPEED_SMALL);
  inst.components.hauntable!.SetHauntValueForHaunt(HAUNT_TINY);
  updateHauntedLanding(inst);
  return true;
};

/** Lua 1232-1235: only the launch is left, and no cooldown of its own. */
export function MakeHauntableLaunchAndPerish(inst: LaunchHauntEntity): void {
  ensureHauntable(inst).SetOnHauntFn((_inst, haunter) => OnHauntLaunch(inst, haunter));
}

/** Lua 1332-1335: _hauntempty, with no cooldown of its own. */
export function MakeHauntableDropFirstItem(inst: PrefabInstance): void {
  ensureHauntable(inst).SetOnHauntFn(() => false);
}

/**
 * standardcomponents.lua AddHauntableCustomReaction (Lua 1528-1552): runs `fn` after the hauntable's current onhaunt
 * (secondrxn) or before it, each part gated on the other's result unless ignoreinitialresult, and keeps the first
 * part's result when ignoresecondaryresult.
 */
export function AddHauntableCustomReaction(
  inst: PrefabInstance,
  fn: HauntableOnHauntFn,
  secondrxn?: boolean,
  ignoreinitialresult?: boolean,
  ignoresecondaryresult?: boolean,
): void {
  // Lua 1529
  const hauntable = ensureHauntable(inst);
  // Lua 1530
  const onhaunt = hauntable.onhaunt;
  // Lua 1531
  hauntable.SetOnHauntFn((inst, haunter) => {
    // Lua 1532
    let result = false;
    // Lua 1533
    if (secondrxn) {
      // Custom reaction to come after any existing reactions (i.e. additional effects that are conditional on existing reactions)
      // Lua 1534-1536
      if (onhaunt) {
        result = onhaunt(inst, haunter);
      }
      // Lua 1537
      if (!onhaunt || result || ignoreinitialresult) {
        // Can use ignore flags if we don't care about the return value of a given part
        // Lua 1538-1540
        const prevresult = result;
        result = fn(inst, haunter);
        if (ignoresecondaryresult) {
          result = prevresult;
        }
      }
    } else {
      // Custom reaction to come before any existing reactions (i.e. conditions required for existing reaction to trigger)
      // Lua 1543
      result = fn(inst, haunter);
      // Lua 1544
      if ((result || ignoreinitialresult) && onhaunt) {
        // Can use ignore flags if we don't care about the return value of a given part
        // Lua 1545-1547
        const prevresult = result;
        result = onhaunt(inst, haunter);
        if (ignoresecondaryresult) {
          result = prevresult;
        }
      }
    }
    // Lua 1550
    return result;
  });
}

/** Lua 1337-1340: only the launch is left, and no cooldown of its own. */
export function MakeHauntableLaunchAndDropFirstItem(inst: LaunchHauntEntity): void {
  ensureHauntable(inst).SetOnHauntFn((_inst, haunter) => OnHauntLaunch(inst, haunter));
}

/** Lua 1368-1372: _hauntempty, so a haunt neither drops an item nor works the inst. */
export function AddHauntableDropItemOrWork(inst: PrefabInstance): void {
  // Lua 1369
  const hauntable = ensureHauntable(inst);
  // Lua 1370
  hauntable.SetCooldown(HAUNT_COOLDOWN_SMALL);
  // Lua 1371
  hauntable.SetOnHauntFn(() => false);
}

/** An entity with a declared inst.Physics; `PrefabInstance` is one. */
export interface PhysicsEntity {
  readonly physics: PhysicsState;
}

/** An entity whose physics helper also tags it, as the obstacle helpers add `blocker`. */
export interface TaggedPhysicsEntity extends PhysicsEntity {
  addTag(tag: string): void;
}

/** The recorded values a prefab assigns after MakeXPropagator, which replace the preset's random ones. */
export type PropagatorValues = Partial<Pick<Propagator, 'flashpoint' | 'propagaterange' | 'heatoutput'>>;

/** The seasons a propagator follows: TheWorld's for the Make* helpers. */
export interface PropagatorWorld {
  readonly getWatchWorldContent?: GetWatchWorldContent;
}

/** TheWorld's seasons, as the inst reaches them. */
function propagatorWorld(inst: PrefabInstance): PropagatorWorld {
  return {
    getWatchWorldContent: inst.worldServices?.getWatchWorldContent ?? getBoundWatchWorldContent(),
  };
}

/**
 * inst:AddComponent("propagator") with a MakeXPropagator preset, in `world` (TheWorld by default). `fixed` is for a
 * prefab whose recorded values replace the preset's random ones (treeFire); `world` for one configured outside a world
 * (the burnable items' table, which binds seasons when the item joins a world).
 */
export function addPropagator(
  inst: PrefabInstance,
  size: PropagatorSize | 'default',
  fixed?: PropagatorValues,
  world: PropagatorWorld = propagatorWorld(inst),
): Propagator {
  // propagator.lua OnUpdate queries TheSim in world units and excludes TARGET_CANT_TAGS.
  return addComponent(
    inst,
    'propagator',
    Propagator,
    size,
    radius =>
      TheSim.FindEntities(inst.position.x, inst.position.y, inst.position.z, radius, undefined, PROPAGATOR_CANT_TAGS),
    dstUnitsToWorld(1),
    world.getWatchWorldContent,
    fixed,
  );
}

export function MakeSmallPropagator(inst: PrefabInstance): Propagator {
  // Lua 201-210: add the component with the small preset and DefaultIgniteFn handled by Propagator.
  const propagator = addPropagator(inst, 'small');
  // Lua 212: return propagator
  return propagator;
}

export function MakeMediumPropagator(inst: PrefabInstance): Propagator {
  // Lua 216-225: add the component with the medium preset and DefaultIgniteFn handled by Propagator.
  const propagator = addPropagator(inst, 'medium');
  // Lua 227: return propagator
  return propagator;
}

export function MakeLargePropagator(inst: PrefabInstance): Propagator {
  // Lua 231-240: add the component with the large preset and DefaultIgniteFn handled by Propagator.
  const propagator = addPropagator(inst, 'large');
  // Lua 242: return propagator
  return propagator;
}

export type PropagatorSize = 'small' | 'medium' | 'large';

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

/** What DefaultBurntFn reaches in TheWorld: SpawnPrefab("ash") and the ocean test. */
export interface BurntWorld {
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
    const count = Math.min(ASH_MAX_STACK, inst.components.stackable?.stacksize ?? 1);
    world.spawnGroundItem({ ...catalog.items.ash, itemId: 'ash', count }, inst.position);
  }
  // Lua 43: inst:Remove()
  beforeRemove?.();
  inst.remove();
}

type BurnOffset = Parameters<Burnable['AddBurnFX']>[1];

/** Spawn the effects declared by Burnable using the world's shared fire resources. */
export function bindBurnableFire(inst: PrefabInstance, burnable: Burnable, fire: FireFxHost): void {
  burnable.SetFXSpawner(data => (data.prefab === FIRE_ID ? fire.spawn(inst) : undefined));
  burnable.SetSmokeSpawner(data => fire.spawnSmoke(inst, data));
}

/** inst:AddComponent("burnable"), spawning its fire with the world's fire art. */
export function addBurnable(inst: PrefabInstance): Burnable {
  const burnable = addComponent(inst, 'burnable', Burnable);
  const fire = inst.worldServices?.fire;
  if (fire) {
    bindBurnableFire(inst, burnable, fire);
  }
  return burnable;
}

/** standardcomponents.lua DefaultBurntFn as the Make*Burnable callbacks run it, in the inst's world. */
export function DefaultBurntFnInWorld(inst: PrefabInstance): void {
  const world = inst.worldServices;
  if (!world?.spawnGroundItem) {
    throw new Error(`${inst.prefab} needs a world to spawn ash`);
  }
  DefaultBurntFn(inst, { spawnGroundItem: world.spawnGroundItem, isOcean: world.isOcean });
}

/** Make{Small,Medium,Large}Burnable by FX level. */
export function makeBurnable(
  inst: PrefabInstance,
  fxLevel: BurnableFXLevel,
  time: number,
  offset: BurnOffset | undefined,
  structure: boolean | undefined,
  sym: string | undefined,
): Burnable {
  // Lua 165-168, 177-180, 189-192: add the burnable and declare its generic fire.
  const burnable = addBurnable(inst);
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
      DefaultBurntFnInWorld(inst);
    }
  });
  return burnable;
}

export function MakeSmallBurnable(
  inst: PrefabInstance,
  time?: number,
  offset?: BurnOffset,
  structure?: boolean,
  sym?: string,
): Burnable {
  // Lua 165-173: use FX level 2 and default to 10 seconds.
  return makeBurnable(inst, 2, time ?? 10, offset, structure, sym);
}

export function MakeMediumBurnable(
  inst: PrefabInstance,
  time?: number,
  offset?: BurnOffset,
  structure?: boolean,
  sym?: string,
): Burnable {
  // Lua 177-185: use FX level 3 and default to 20 seconds.
  return makeBurnable(inst, 3, time ?? 20, offset, structure, sym);
}

export function MakeLargeBurnable(
  inst: PrefabInstance,
  time?: number,
  offset?: BurnOffset,
  structure?: boolean,
  sym?: string,
): Burnable {
  // Lua 189-197: use FX level 4 and default to 30 seconds.
  return makeBurnable(inst, 4, time ?? 30, offset, structure, sym);
}

/** The FX levels of MakeSmallBurnable, MakeMediumBurnable and MakeLargeBurnable. */
export type BurnableFXLevel = 2 | 3 | 4;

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
): readonly [Burnable, Propagator] {
  // Lua 246-250: add the burnable, configure it and declare the character fire.
  const burnable = addBurnable(inst);
  burnable.SetFXLevel(1);
  burnable.SetBurnTime(6);
  burnable.canlight = false;
  addCharacterBurnFX(burnable, sym, offset);
  // Lua 252-255: spreading uses the small preset and does not accept heat.
  const propagator = MakeSmallPropagator(inst);
  propagator.acceptsheat = false;
  return [burnable, propagator];
}

/** standardcomponents.lua MakeMediumBurnableCharacter (Lua 258-269). */
export function MakeMediumBurnableCharacter(
  inst: PrefabInstance,
  sym?: string,
  offset?: BurnOffset,
): readonly [Burnable, Propagator] {
  // Lua 259-263: the medium burnable still uses a small propagator.
  const burnable = addBurnable(inst);
  burnable.SetFXLevel(2);
  burnable.canlight = false;
  burnable.SetBurnTime(8);
  addCharacterBurnFX(burnable, sym, offset);
  // Lua 265-268: local propagator = MakeSmallPropagator(inst)
  const propagator = MakeSmallPropagator(inst);
  propagator.acceptsheat = false;
  return [burnable, propagator];
}

/** standardcomponents.lua MakeLargeBurnableCharacter (Lua 271-282). */
export function MakeLargeBurnableCharacter(
  inst: PrefabInstance,
  sym?: string,
  offset?: BurnOffset,
  scale?: number,
): readonly [Burnable, Propagator] {
  // Lua 272-276: the large burnable also forwards the optional fire scale.
  const burnable = addBurnable(inst);
  burnable.SetFXLevel(3);
  burnable.canlight = false;
  burnable.SetBurnTime(10);
  addCharacterBurnFX(burnable, sym, offset, scale);
  // Lua 278-281: local propagator = MakeLargePropagator(inst)
  const propagator = MakeLargePropagator(inst);
  propagator.acceptsheat = false;
  return [burnable, propagator];
}

/** standardcomponents.lua MakeNoGrowInWinter: pickable pauses while TheWorld.state.iswinter. */
export function MakeNoGrowInWinter(inst: PrefabInstance & { components: { pickable: Pickable } }): void {
  const watch = inst.worldServices?.getWatchWorldContent ?? getBoundWatchWorldContent();
  const season = watch?.(WorldContentKey.Season, stop => inst.onRemove(stop));
  if (!season) {
    return;
  }
  const toggle = (winter: boolean) => {
    if (winter) {
      inst.components.pickable.Pause();
    } else {
      inst.components.pickable.Resume();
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
 * standardcomponents.lua MakeSnowCovered: MakeSnowCoveredPristine unless the prefab already called it, then
 * MakeLunarHailBuildup. Its Show/Hide by TheWorld.state.issnowcovered, like every later change, is the display's
 * HandleAllSnowSymbols.
 */
export function MakeSnowCovered(inst: PrefabInstance): void {
  if (!inst.hasTag('SnowCovered')) {
    MakeSnowCoveredPristine(inst);
  }

  // Lua 848-852: the display shows or hides the snow layer by TheWorld.state.issnowcovered.
  // `TheWorld.ismastersim and inst.Network`: this game is always the master sim, and every entity is a networked one.
  MakeLunarHailBuildup(inst);
}

/**
 * standardcomponents.lua MakeLunarHailBuildup (integrated into MakeSnowCovered). Its lunarhailbuildupworkablestatechanged
 * listener and its UpdateLunarHailBuildup task are the display's, which follows the declared symbols and the
 * component's buildupWorkable.
 */
export function MakeLunarHailBuildup(inst: PrefabInstance): void {
  const lunarhailbuildup = addComponent(
    inst,
    'lunarhailbuildup',
    LunarHailBuildup,
    LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
    LUNARHAIL_BUILDUP_DECAY_RATE,
  );
  declareLunarHailBuildup(inst, LUNARHAIL_SNOW_SYMBOLS, lunarhailbuildup);
}

/**
 * standardcomponents.lua RemoveLunarHailBuildup. With no workable buildup left, the display's UpdateLunarHailBuildup look
 * returns to plain snow, and its task and listener end with the component.
 */
export function RemoveLunarHailBuildup(inst: PrefabInstance): void {
  removeComponent(inst, 'lunarhailbuildup');
}

/** standardcomponents.lua SetLunarHailBuildupAmountSmall. */
export function SetLunarHailBuildupAmountSmall(inst: PrefabInstance): void {
  if (inst.components.lunarhailbuildup) {
    inst.components.lunarhailbuildup.SetTotalWorkAmount(LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_SMALL);
    inst.components.lunarhailbuildup.SetMoonGlassAmount(LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_SMALL);
  }
}

/** standardcomponents.lua SetLunarHailBuildupAmountMedium. */
export function SetLunarHailBuildupAmountMedium(inst: PrefabInstance): void {
  if (inst.components.lunarhailbuildup) {
    inst.components.lunarhailbuildup.SetTotalWorkAmount(LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_MEDIUM);
    inst.components.lunarhailbuildup.SetMoonGlassAmount(LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_MEDIUM);
  }
}

/** standardcomponents.lua SetLunarHailBuildupAmountLarge. */
export function SetLunarHailBuildupAmountLarge(inst: PrefabInstance): void {
  if (inst.components.lunarhailbuildup) {
    inst.components.lunarhailbuildup.SetTotalWorkAmount(LUNARHAIL_BUILDUP_TOTAL_WORK_AMOUNT_LARGE);
    inst.components.lunarhailbuildup.SetMoonGlassAmount(LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_LARGE);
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
  // Lua 97-99: its OnRemoveFromEntity wakes the sleeper.
  removeComponent(inst, 'sleepingbag');
  const grower = inst.components.grower;
  if (grower) {
    grower.Reset('fire');
    removeComponent(inst, 'grower');
  }
  removeComponent(inst, 'prototyper');
  removeComponent(inst, 'wardrobe');
  // Lua 124-126: inst.Light:Enable(false)
  inst.light.set(null);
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
 * standardcomponents.lua MakeObstaclePhysics(inst, rad, height): the `blocker` tag and a static capsule; the entity's
 * `PhysicsBinding` builds and registers the body. `rad` and `height` are in DST units.
 */
export function MakeObstaclePhysics(inst: TaggedPhysicsEntity, rad: number, height = 2): PhysicsState {
  inst.addTag('blocker');
  const phys = inst.physics;
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS);
  phys.SetCapsule(rad, height);
  return phys;
}

/**
 * standardcomponents.lua MakeCollidesWithElectricField (Lua 630-632): an electric field's collider is in the GROUND
 * group. Call it where the body is made: the definition's `physics.make` runs after the fn.
 */
export function MakeCollidesWithElectricField(inst: PhysicsEntity): void {
  inst.physics.CollidesWith(COLLISION.GROUND);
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
    for (const character of TheSim.FindEntities(
      inst.position.x,
      inst.position.y,
      inst.position.z,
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
 * standardcomponents.lua MakeWaterObstaclePhysics(inst, rad, height, restitution): an obstacle that also collides with
 * other obstacles, and the waterphysics component with the restitution a boat bounces off it with.
 */
export function MakeWaterObstaclePhysics(
  inst: PrefabInstance,
  rad: number,
  height: number,
  restitution: number | undefined,
): PhysicsState {
  inst.addTag('blocker');
  const phys = inst.physics;
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS, COLLISION.OBSTACLES);
  phys.SetCapsule(rad, height);
  const waterphysics = addComponent(inst, 'waterphysics', WaterPhysics);
  // Lua 679: a nil restitution leaves the field nil; the component reads its default then.
  if (restitution !== undefined) {
    waterphysics.restitution = restitution;
  }
  return phys;
}

/**
 * standardcomponents.lua MakeHeavyObstaclePhysics(inst, rad, height): the `blocker` tag and an obstacle capsule with
 * the contact properties the heavyobstaclephysics component keeps when it turns the body into an item.
 */
export function MakeHeavyObstaclePhysics(inst: TaggedPhysicsEntity, rad: number, height = 2): PhysicsState {
  inst.addTag('blocker');
  const phys = inst.physics;
  phys.SetFriction(0.1);
  phys.SetDamping(0);
  phys.SetRestitution(0);
  phys.SetMass(0);
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS);
  phys.SetCapsule(rad, height);
  return phys;
}

/**
 * standardcomponents.lua MakeSmallHeavyObstaclePhysics(inst, rad, height): the inventory physics a held piece turns
 * into, then a small obstacle that collides with items and characters, plus the `blocker` tag.
 */
export function MakeSmallHeavyObstaclePhysics(inst: TaggedPhysicsEntity, rad: number, height = 2): PhysicsState {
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
export function MakeSmallObstaclePhysics(inst: TaggedPhysicsEntity, rad: number, height = 2): PhysicsState {
  inst.addTag('blocker');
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

/** standardcomponents.lua MakeProjectilePhysics (Lua 397-409): an item's body that only the ground stops. */
export function MakeProjectilePhysics(inst: PhysicsEntity, mass = 1, rad = 0.5): PhysicsState {
  // Lua 400
  const phys = inst.physics;
  // Lua 401-407
  phys.SetMass(mass);
  phys.SetFriction(0.1);
  phys.SetDamping(0);
  phys.SetRestitution(0.5);
  phys.SetCollisionGroup(COLLISION.ITEMS);
  phys.SetCollisionMask(COLLISION.GROUND);
  phys.SetSphere(rad);
  // Lua 408
  return phys;
}

/**
 * The engine's step of an inst whose motor (Physics:SetMotorVel) drives it forward along its heading, for a projectile
 * that nothing stops: it has no body in the physics world and moves itself.
 */
export function MoveByMotor(inst: PrefabInstance): void {
  inst.StartUpdatingComponent({
    OnUpdate: dt => {
      const speed = inst.physics.GetMotorSpeed();
      if (speed !== 0) {
        const heading = (inst.rotation * Math.PI) / 180;
        const { x, y, z } = inst.position;
        inst.setPosition(x + Math.cos(heading) * speed * dt, y, z - Math.sin(heading) * speed * dt);
      }
    },
  });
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

/**
 * world.lua CanFlyingCrossBarriers: the world has an ocean (has_ocean), which the forest has and the caves do not; no
 * world sets cancrossbarriers_flying.
 */
export function CanFlyingCrossBarriers(world: Pick<PrefabWorldContext, 'isCave'> | undefined): boolean {
  return world?.isCave !== true;
}

/**
 * standardcomponents.lua MakeFlyingCharacterPhysics (Lua 420-432): a flyer collides with the ground (or, where flyers
 * cannot cross barriers, the world's limits too) and other flyers.
 */
export function MakeFlyingCharacterPhysics(
  inst: PhysicsEntity & { readonly worldServices?: Partial<PrefabWorldContext> },
  mass: number,
  rad: number,
): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(mass);
  phys.SetFriction(0);
  phys.SetDamping(5);
  phys.SetCollisionGroup(COLLISION.FLYERS);
  phys.SetCollisionMask(
    CanFlyingCrossBarriers(inst.worldServices) ? COLLISION.GROUND : COLLISION.WORLD,
    COLLISION.FLYERS,
  );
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
 * standardcomponents.lua MakeGhostPhysics(inst, mass, rad) (Lua 477-491): the mask leaves out obstacles, so the binding
 * lets the ghost stand on the ground and pass through everything else, and where flyers cross barriers the world's
 * limits too.
 */
export function MakeGhostPhysics(
  inst: PhysicsEntity & { readonly worldServices?: Partial<PrefabWorldContext> },
  mass: number,
  rad: number,
): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(mass);
  phys.SetFriction(0);
  phys.SetDamping(5);
  phys.SetCollisionGroup(COLLISION.CHARACTERS);
  phys.SetCollisionMask(
    CanFlyingCrossBarriers(inst.worldServices) ? COLLISION.GROUND : COLLISION.WORLD,
    COLLISION.CHARACTERS,
    COLLISION.GIANTS,
  );
  phys.SetCapsule(rad, 1);
  return phys;
}

/** standardcomponents.lua MakeTinyGhostPhysics(inst, mass, rad) (Lua 493-502): it stands on the ground and touches nothing else. */
export function MakeTinyGhostPhysics(
  inst: PhysicsEntity & { readonly worldServices?: Partial<PrefabWorldContext> },
  mass: number,
  rad: number,
): PhysicsState {
  const phys = inst.physics;
  phys.SetMass(mass);
  phys.SetFriction(0);
  phys.SetDamping(5);
  phys.SetCollisionGroup(COLLISION.CHARACTERS);
  phys.SetCollisionMask(CanFlyingCrossBarriers(inst.worldServices) ? COLLISION.GROUND : COLLISION.WORLD);
  phys.SetCapsule(rad, 1);
  return phys;
}

/** standardcomponents.lua MakePondPhysics(inst, rad, height): the same tag and body as MakeObstaclePhysics. */
export function MakePondPhysics(inst: TaggedPhysicsEntity, rad: number, height = 2): PhysicsState {
  return MakeObstaclePhysics(inst, rad, height);
}

/** standardcomponents.lua ChangeToObstaclePhysics(inst): the collider keeps its shape. */
export function ChangeToObstaclePhysics(inst: PhysicsEntity): void {
  const phys = inst.physics;
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetMass(0);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS);
}

/** standardcomponents.lua ChangeToWaterObstaclePhysics(inst): the collider keeps its shape. */
export function ChangeToWaterObstaclePhysics(inst: PhysicsEntity): PhysicsState {
  const phys = inst.physics;
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetMass(0);
  phys.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS, COLLISION.OBSTACLES);
  return phys;
}

/** standardcomponents.lua ChangeToCharacterPhysics(inst, mass, rad): an omitted mass or radius stays as it is. */
export function ChangeToCharacterPhysics(inst: PhysicsEntity, mass?: number, rad?: number): PhysicsState {
  const phys = inst.physics;
  if (mass !== undefined) {
    phys.SetMass(mass);
    phys.SetFriction(0);
    phys.SetDamping(5);
  }
  phys.SetCollisionGroup(COLLISION.CHARACTERS);
  phys.SetCollisionMask(...CHARACTER_COLLISION_MASK);
  if (rad !== undefined) {
    phys.SetCapsule(rad, 1);
  }
  return phys;
}

/** standardcomponents.lua ChangeToInventoryPhysics(inst), "used for the depth worm": characters walk through it. */
export function ChangeToInventoryPhysics(inst: PhysicsEntity): PhysicsState {
  const phys = inst.physics;
  phys.SetCollisionGroup(COLLISION.OBSTACLES);
  phys.SetCollisionMask(COLLISION.WORLD, COLLISION.OBSTACLES, COLLISION.SMALLOBSTACLES);
  return phys;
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

/**
 * The stategraph memory the pass-through helpers keep (standardcomponents.lua 1583-1692). The prefab sets its
 * physicsRadiusOverride (SetPhysicsRadiusOverride) during construction.
 */
export interface PassThroughMem {
  ischaracterpassthrough?: boolean;
  isobstaclepassthrough?: boolean;
  obstaclepassthroughmask?: number;
  physicstask?: EntityTask;
  /** The capsule radius OnUpdatePhysicsRadius last set, in DST units. */
  radius?: number;
}
/** An entity that jumps or dashes through others: its physics, its radius override and its stategraph's memory. */
export interface PassThroughEntity extends PhysicsEntity, Pick<PrefabInstance, 'getPosition' | 'DoPeriodicTask'> {
  /** inst.physicsradiusoverride, in DST units. */
  readonly physicsRadiusOverride?: number;
  readonly sg: { readonly mem: PassThroughMem; hasStateTag(tag: string): boolean };
}

// Lua 1587-1588
const ONUPDATEPHYSICSRADIUS_MUST_TAGS = ['character', 'locomotor'];
const ONUPDATEPHYSICSRADIUS_CANT_TAGS = ['INLIMBO'];

/** standardcomponents.lua 1589-1624. Distances are compared in DST units, as the capsule radius is one. */
function OnUpdatePhysicsRadius(inst: PassThroughEntity): void {
  // Lua 1590
  const position = inst.getPosition();
  // Lua 1591
  let mindist = Infinity;
  // Lua 1592
  for (const v of TheSim.FindEntities(
    position.x,
    position.y,
    position.z,
    dstUnitsToWorld(2),
    ONUPDATEPHYSICSRADIUS_MUST_TAGS,
    ONUPDATEPHYSICSRADIUS_CANT_TAGS,
  )) {
    // Lua 1593
    if ((v as unknown) !== inst && v.IsVisible()) {
      // Lua 1594-1595
      let d = v.getPosition().distanceToSquared(position);
      const radius = v.physics.GetRadius();
      d = d > 0 ? Math.sqrt(d) / WORLD_SCALE - (radius ?? 0) : 0;
      // Lua 1596-1602
      if (d < mindist) {
        if (d <= 0) {
          mindist = 0;
          break;
        }
        mindist = d;
      }
    }
  }
  // Lua 1605
  const override = inst.physicsRadiusOverride!;
  const radius = Math.min(Math.max(mindist, 0), override);
  // Lua 1606-1623
  if (radius > 0) {
    if (radius !== inst.sg.mem.radius) {
      inst.sg.mem.radius = radius;
      inst.physics.SetCapsule(radius, 1);
      inst.physics.Teleport();
      if (inst.sg.hasStateTag('idle')) {
        inst.physics.Stop();
      }
    }
    if (inst.sg.mem.ischaracterpassthrough) {
      inst.sg.mem.ischaracterpassthrough = undefined;
      inst.physics.CollidesWith(COLLISION.CHARACTERS);
    }
    if (radius >= override) {
      inst.sg.mem.physicstask!.Cancel();
      inst.sg.mem.physicstask = undefined;
    }
  }
}

/** standardcomponents.lua 1626-1638. */
export function ToggleOffCharacterCollisions(inst: PassThroughEntity): void {
  // Lua 1627-1630
  if (!inst.sg.mem.ischaracterpassthrough) {
    inst.sg.mem.ischaracterpassthrough = true;
    inst.physics.ClearCollidesWith(COLLISION.CHARACTERS);
  }
  // Lua 1631-1637
  if (inst.sg.mem.physicstask !== undefined) {
    inst.sg.mem.physicstask.Cancel();
    inst.sg.mem.physicstask = undefined;
    inst.sg.mem.radius = inst.physicsRadiusOverride;
    inst.physics.SetCapsule(inst.physicsRadiusOverride!, 1);
    inst.physics.Teleport();
  }
}

/** standardcomponents.lua 1640-1645. */
export function ToggleOnCharacterCollisions(inst: PassThroughEntity): void {
  // Lua 1641-1644
  if (inst.sg.mem.ischaracterpassthrough && inst.sg.mem.physicstask === undefined) {
    inst.sg.mem.physicstask = inst.DoPeriodicTask(0.5, () => OnUpdatePhysicsRadius(inst));
    OnUpdatePhysicsRadius(inst);
  }
}

/** standardcomponents.lua 1647-1676. */
export function ToggleOffAllObjectCollisions(inst: PassThroughEntity): void {
  // Lua 1648-1649
  const oldmask = inst.physics.GetCollisionMask();
  let newmask = oldmask;
  // Lua 1650-1653
  if (!inst.sg.mem.ischaracterpassthrough && (newmask & COLLISION.CHARACTERS) !== 0) {
    inst.sg.mem.ischaracterpassthrough = true;
    newmask ^= COLLISION.CHARACTERS;
  }
  // Lua 1654-1665
  if (!inst.sg.mem.isobstaclepassthrough) {
    const obstaclepassthroughmask = newmask & (COLLISION.OBSTACLES | COLLISION.SMALLOBSTACLES | COLLISION.GIANTS);
    if (obstaclepassthroughmask !== 0) {
      newmask ^= obstaclepassthroughmask;
      inst.sg.mem.isobstaclepassthrough = true;
      inst.sg.mem.obstaclepassthroughmask = obstaclepassthroughmask;
    }
  }
  // Lua 1666-1668
  if (newmask !== oldmask) {
    inst.physics.SetCollisionMask(newmask);
  }
  // Lua 1669-1675
  if (inst.sg.mem.physicstask !== undefined) {
    inst.sg.mem.physicstask.Cancel();
    inst.sg.mem.physicstask = undefined;
    inst.sg.mem.radius = inst.physicsRadiusOverride;
    inst.physics.SetCapsule(inst.physicsRadiusOverride!, 1);
    inst.physics.Teleport();
  }
}

/** standardcomponents.lua 1678-1690. The entity's transform already stands at (x, z); Teleport moves the body there. */
export function ToggleOnAllObjectCollisionsAt(inst: PassThroughEntity): void {
  // Lua 1679-1687
  if (inst.sg.mem.isobstaclepassthrough) {
    inst.sg.mem.isobstaclepassthrough = undefined;
    inst.physics.CollidesWith(
      inst.sg.mem.obstaclepassthroughmask ?? COLLISION.OBSTACLES | COLLISION.SMALLOBSTACLES | COLLISION.GIANTS,
    );
    inst.sg.mem.obstaclepassthroughmask = undefined;
  }
  // Lua 1688-1689
  inst.physics.Teleport();
  ToggleOnCharacterCollisions(inst);
}

/** standardcomponents.lua shatterfx.character. */
const SHATTER_FX_CHARACTER = 'shatter';

/** What a freezable character's world gives it to bind: SpawnPrefab of its shatter fx. */
export interface FreezableWorld {
  readonly fx?: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter'>;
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
  sym?: string,
  offset: ShatterOffset = { x: 0, y: 0, z: 0 },
): Freezable {
  const freezable = addComponent(inst, 'freezable', Freezable, (fx, level) => {
    const { x, y, z } = inst.position;
    inst.worldServices?.fx?.shatter?.(new THREE.Vector3(x + fx.x, y + fx.y, z + fx.z), level);
  });
  freezable.SetShatterFXLevel(fxlevel);
  if (resistance !== undefined) {
    freezable.SetResistance(resistance);
  }
  freezable.AddShatterFX(SHATTER_FX_CHARACTER, offset, sym);
  return freezable;
}
export const MakeTinyFreezableCharacter = (inst: FreezableCharacter, sym?: string, offset?: ShatterOffset) =>
  MakeFreezableCharacter(inst, 1, undefined, sym, offset);
export const MakeSmallFreezableCharacter = (inst: FreezableCharacter, sym?: string, offset?: ShatterOffset) =>
  MakeFreezableCharacter(inst, 2, undefined, sym, offset);
export const MakeMediumFreezableCharacter = (inst: FreezableCharacter, sym?: string, offset?: ShatterOffset) =>
  MakeFreezableCharacter(inst, 3, 2, sym, offset);
export const MakeLargeFreezableCharacter = (inst: FreezableCharacter, sym?: string, offset?: ShatterOffset) =>
  MakeFreezableCharacter(inst, 4, 3, sym, offset);
export const MakeHugeFreezableCharacter = (inst: FreezableCharacter, sym?: string, offset?: ShatterOffset) =>
  MakeFreezableCharacter(inst, 5, 4, sym, offset);

/**
 * standardcomponents.lua MakeForgeRepairable(inst, material, onbroken, onrepaired): breaking (armor, finiteuses or
 * fueled running out) unequips the item into its owner's inventory and calls onbroken instead of removing it, and
 * forgerepairable takes the material and onrepaired.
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
  const { armor, finiteuses, fueled } = inst.components;
  if (armor) {
    // Lua 1868-1870: the armor stays when its condition runs out.
    armor.keeponfinished = true;
    armor.onfinished = () => _onbroken(inst);
  } else if (finiteuses.percent.value !== undefined) {
    // Every item carries finiteuses; only one with a maximum has it in Lua's sense.
    finiteuses.setOnFinished(_onbroken);
  } else if (fueled) {
    fueled.SetDepletedFn(_onbroken);
  }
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

// ---------------------------------------------------------------------------------------------------------------------
// standardcomponents.lua's small perishable creatures (Lua 921-1033). The creature is an inventory item inst, whose
// perishable the item's spec has already timed (InventoryItemSpec.perishTime) when its prefab configures it.

/** The callback MakeSmallPerishableCreature runs after it starts perishing in an inventory. */
export type SmallCreatureOnInventory = (inst: ItemEntity, owner: ItemHolder) => void;
/** The callback MakeSmallPerishableCreature runs after it stops perishing on a drop. */
export type SmallCreatureOnDropped = (inst: ItemEntity) => void;

/** standardcomponents.lua oneat (Lua 921-925): eating restores the creature's freshness. */
function oneat(inst: ItemEntity): void {
  // Lua 922
  if (inst.components.perishable !== undefined) {
    // Lua 923
    inst.components.perishable.SetPercent(1);
  }
}

/**
 * standardcomponents.lua onperish (Lua 927-966): a creature that starves while held is murdered by its holder and
 * replaced by its loot, one stack per loot prefab; on the ground it is simply removed.
 */
function onperish(inst: ItemEntity): void {
  // Lua 930
  const owner = inst.components.inventoryitem.owner;
  // Lua 931
  if (owner) {
    // Lua 932
    let loots: ItemEntity[] | undefined;
    // Lua 933: the holder's inventory or container, as the held slot reaches it.
    const container = inst.components.inventoryitem.slot;
    // Lua 934
    if (container && inst.components.lootdropper !== undefined) {
      // Lua 935
      const stacksize = inst.components.stackable.stacksize;
      // Lua 936
      if (inst.components.health !== undefined) {
        // Lua 937
        owner.PushEvent('murdered', { victim: inst, stackmult: stacksize, negligent: true }); // NOTES(JBK): This is a special case event already adding onto it.
      }
      // Lua 939-940
      loots = [];
      const loots_stackable = new Map<string, number>();
      // Lua 941-955: each loot prefab's spawned stack grows past its maximum size (SetIgnoreMaxSize).
      for (let i = 1; i <= stacksize; i++) {
        for (const v of inst.components.lootdropper.GenerateLoot()) {
          loots_stackable.set(v, (loots_stackable.get(v) ?? 0) + 1);
        }
      }
      for (const [itemId, count] of loots_stackable) {
        const loot = inst.worldServices?.spawnItem?.({ itemId, count });
        if (loot !== undefined) {
          loots.push(loot);
        }
      }
    }

    // Lua 958
    inst.remove();

    // Lua 960
    if (loots !== undefined && container) {
      // Lua 961-963
      for (const v of loots) {
        container.GiveItem?.(v);
      }
    }
  }
}

/** standardcomponents.lua MakeSmallPerishableCreaturePristine (Lua 968-970). */
export function MakeSmallPerishableCreaturePristine(inst: { addTag(tag: string): void }): void {
  inst.addTag('show_spoilage');
}

/**
 * standardcomponents.lua MakeSmallPerishableCreature (Lua 972-994): the creature perishes only while it is in an
 * inventory, and starves into its loot there.
 */
export function MakeSmallPerishableCreature(
  inst: ItemEntity,
  starvetime: number,
  oninventory?: SmallCreatureOnInventory,
  ondropped?: SmallCreatureOnDropped,
): void {
  // Lua 973
  MakeSmallPerishableCreaturePristine(inst);

  //We want to see the warnings for duplicating perishable
  // Lua 976: the item inst always has its perishable.
  const perishable = inst.components.perishable;
  // Lua 977: a perish time the item's spec or its saved record already set is kept; the prefab configures an inst
  // again when it is reconfigured.
  if (perishable.perishtime.value === undefined) {
    perishable.SetPerishTime(starvetime);
  }
  // Lua 978: fn builds the creature out of any inventory; a held inst being configured keeps perishing.
  if (!inst.components.inventoryitem.owner) {
    perishable.StopPerishing();
  }
  // Lua 979
  perishable.perishfn = () => onperish(inst);

  // Lua 981-986
  inst.components.inventoryitem.SetOnPutInInventoryFn((inst, owner) => {
    inst.components.perishable.StartPerishing();
    if (oninventory !== undefined) {
      oninventory(inst, owner);
    }
  });

  // Lua 988-993
  inst.components.inventoryitem.SetOnDroppedFn(inst => {
    inst.components.perishable.StopPerishing();
    if (ondropped !== undefined) {
      ondropped(inst);
    }
  });
}

// Not ported (Lua 996-1016): MakeSmallPerishableCreatureAlwaysPerishing; its only caller is hats.lua's rabbit hat,
// which is not ported.

/** standardcomponents.lua MakeFeedableSmallLivestockPristine (Lua 1018-1021). */
export function MakeFeedableSmallLivestockPristine(inst: { addTag(tag: string): void }): void {
  MakeSmallPerishableCreaturePristine(inst);
  inst.addTag('small_livestock');
}

/** standardcomponents.lua MakeFeedableSmallLivestock (Lua 1023-1033): eating refreshes it, on top of perishing held. */
export function MakeFeedableSmallLivestock(
  inst: ItemEntity,
  starvetime: number,
  oninventory?: SmallCreatureOnInventory,
  ondropped?: SmallCreatureOnDropped,
): void {
  // Lua 1024
  MakeFeedableSmallLivestockPristine(inst);

  //This is acceptable.  Some eaters are added already to specify diets.
  // Lua 1027-1030
  const eater = inst.components.eater ?? addComponent(inst, 'eater', Eater);
  eater.SetOnEatFn(() => oneat(inst));

  // Lua 1032
  MakeSmallPerishableCreature(inst, starvetime, oninventory, ondropped);
}
