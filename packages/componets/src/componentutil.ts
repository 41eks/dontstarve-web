import type * as THREE from 'three';
import type { LootLaunch } from './inventoryphysics';
import { WORLD_SCALE } from '../../prefab/src/tile';

// componentutil.lua's file locals for PushAwayItemsOnBoatPlace.
const ITEM_LAUNCHSPEED = 2;
const ITEM_LAUNCHMULT = 1;
const ITEM_STARTHEIGHT = 0.1;
const ITEM_VERTICALSPEED = 0.1;
const TIME_FOR_BOAT = 0.6;
const IGNORE_WALKABLE_PLATFORM_TAGS = [
  'ignorewalkableplatforms',
  'activeprojectile',
  'flying',
  'FX',
  'DECOR',
  'INLIMBO',
  'herd',
  'walkableplatform',
];

/** What PushAwayItemsOnBoatPlace reads from each entity under the placed boat. */
export interface BoatPlaceEntity {
  readonly components: {
    readonly amphibiouscreature?: unknown;
    readonly drownable?: unknown;
    readonly inventoryphysics?: { Launch(launch: LootLaunch): void };
    readonly inventoryitem?: { SetLanded(landed: boolean, poll: boolean): void };
  };
  readonly entityParent?: object;
  readonly isRemoved: boolean;
  hasTag(tag: string): boolean;
  getPosition(): THREE.Vector3;
  getPhysicsRadius(fallback: number): number;
  setPosition(x: number, y: number, z: number): void;
  PushEvent(event: 'flyaway'): void;
  DoTaskInTime(time: number, fn: () => void): unknown;
}

/** The placed boat. */
export interface BoatPlaceInst {
  readonly components: { readonly walkableplatform?: { readonly platform_radius: number } };
  getPosition(): THREE.Vector3;
  readonly TheSim: {
    FindEntities(position: THREE.Vector3, radius: number, mustTags?: [], cantTags?: readonly string[]): object[];
  };
}

/**
 * componentutil.lua PushAwayItemsOnBoatPlace: birds under a placed boat fly away, and the rest are launched off its
 * edge, the nearest first. Launch2 only moves an entity with active Physics; here only inventory items fly
 * (inventoryphysics), and other entities keep their place.
 */
export function PushAwayItemsOnBoatPlace(inst: BoatPlaceInst): void {
  const platform_radius = inst.components.walkableplatform!.platform_radius;
  const pos = inst.getPosition();
  // Launch2(item, inst, ITEM_LAUNCHSPEED, ITEM_LAUNCHMULT, ITEM_STARTHEIGHT, platform_radius + item:GetPhysicsRadius(0.25),
  // ITEM_VERTICALSPEED): from the boat's edge, away from its centre.
  const launch_with_delay = (item: BoatPlaceEntity) => {
    const physics = item.components.inventoryphysics;
    if (item.isRemoved || !physics) {
      return;
    }
    const x1 = item.getPosition();
    const dx = x1.x - pos.x,
      dz = x1.z - pos.z;
    const angle =
      dx * dx + dz * dz > 0
        ? Math.atan2(dz, dx) + ((Math.random() * 20 - 10) * Math.PI) / 180
        : 2 * Math.PI * Math.random();
    const startradius = platform_radius * WORLD_SCALE + item.getPhysicsRadius(0.25 * WORLD_SCALE);
    item.setPosition(pos.x + startradius * Math.cos(angle), 0, pos.z + startradius * Math.sin(angle));
    physics.Launch({
      angle,
      height: ITEM_STARTHEIGHT,
      speed: { min: ITEM_LAUNCHSPEED, range: ITEM_LAUNCHMULT },
      ySpeed: { min: ITEM_VERTICALSPEED, range: 0 },
    });
    item.components.inventoryitem?.SetLanded(false, true);
  };

  const platform_radius_sq = platform_radius * WORLD_SCALE * (platform_radius * WORLD_SCALE);
  for (const found of inst.TheSim.FindEntities(pos, platform_radius * WORLD_SCALE, [], IGNORE_WALKABLE_PLATFORM_TAGS)) {
    const v = found as BoatPlaceEntity;
    if (
      found !== inst &&
      v.entityParent === undefined &&
      v.components.amphibiouscreature === undefined &&
      v.components.drownable === undefined
    ) {
      // Remap(distsq, 0, platform_radius_sq, 0, TIME_FOR_BOAT).
      const time = (v.getPosition().distanceToSquared(pos) / platform_radius_sq) * TIME_FOR_BOAT;
      if (v.hasTag('bird')) {
        v.PushEvent('flyaway');
      } else {
        v.DoTaskInTime(time, () => launch_with_delay(v));
      }
    }
  }
}

/** tuning.lua: the electrocute durations and the recovery delay range commonstates.lua reads. */
export const ELECTROCUTE_DEFAULT_DURATION = 0.8;
export const ELECTROCUTE_SHORT_DURATION = 0.4;
export const ELECTROCUTE_DEFAULT_DELAY = { min: 2, max: 4 } as const;

/** What the electrocute and corpse checks read from an entity and its stategraph. */
export interface ElectrocuteInst {
  hasTag(tag: string): boolean;
  readonly electrocute_duration?: number;
  readonly components: { inventory?: object };
  readonly sg?: {
    hasState(name: string): boolean;
    readonly mem: { burn_on_electrocute?: boolean; noelectrocute?: boolean; nocorpse?: boolean };
  };
}

/** inventory:IsInsulated(): no ported inventory has insulating equipment, so one without the method is not insulated. */
export function InventoryIsInsulated(inventory: object | undefined): boolean {
  return (
    inventory !== undefined &&
    'IsInsulated' in inventory &&
    typeof inventory.IsInsulated === 'function' &&
    inventory.IsInsulated() === true
  );
}

/** componentutil.lua IsEntityElectricImmune. */
export function IsEntityElectricImmune(inst: ElectrocuteInst): boolean {
  return inst.hasTag('electricdamageimmune') || InventoryIsInsulated(inst.components.inventory);
}

/** componentutil.lua CanEntityBeElectrocuted. */
export function CanEntityBeElectrocuted(inst: ElectrocuteInst): boolean {
  return (
    !!inst.sg && (inst.sg.hasState('electrocute') || !!inst.sg.mem.burn_on_electrocute) && !inst.sg.mem.noelectrocute
  );
}

/** componentutil.lua CalcEntityElectrocuteDuration. */
export function CalcEntityElectrocuteDuration(inst: ElectrocuteInst, override?: number): number {
  const fallback = ELECTROCUTE_DEFAULT_DURATION;
  const duration =
    inst.electrocute_duration ?? (inst.sg?.mem.burn_on_electrocute ? ELECTROCUTE_SHORT_DURATION : fallback);
  if (override) {
    if (override > fallback) {
      return Math.max(duration, override);
    } else if (override < fallback) {
      return Math.min(duration, override);
    }
  }
  return duration;
}

/** componentutil.lua EntityHasCorpse. */
export function EntityHasCorpse(inst: ElectrocuteInst): boolean {
  return !!inst.sg && inst.sg.hasState('corpse') && !inst.sg.mem.nocorpse;
}
