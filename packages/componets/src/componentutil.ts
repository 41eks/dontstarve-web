import type * as THREE from 'three';
import type { LootLaunch } from './inventoryphysics';
import type { Moisture } from './moisture';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ReadonlyVector3 } from '../../prefab/src/transform';
import { Launch2 } from '../../prefab/src/physics';
import { addComponent, removeComponent } from '../../prefab/src/components';
import { HOUNDCORPSE_CONFIG } from '../../prefab/src/generated/houndcorpse.schema';
import { TheWorld } from '../../prefab/src/TheWorld';
import { GetDeathLoot } from './deathloothandler';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { RoseInspectable } from './pandoraschestSignatures';
import { TheSim } from '../../prefab/src/TheSim';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import type { SparksInstance } from '../../prefab/src/sparks';

interface HealthEntity {
  readonly components: { readonly health?: { IsDead(): boolean } };
}

/** componentutil.lua 7-13. */
export function IsEntityDead(inst: HealthEntity, require_health?: boolean): boolean {
  // Lua 8: local health = inst.replica.health
  const health = inst.components.health;
  // Lua 9-10: if health == nil then return require_health == true end
  if (health === undefined) {
    return require_health === true;
  }
  // Lua 12: return health:IsDead()
  return health.IsDead();
}

/** What an "attacked" or "blocked" event tells a worn item's proc. */
interface HitData {
  readonly redirected?: unknown;
  readonly attacker?: object;
}

/** componentutil.lua 109-122: whether a worn item answers the hit; not a redirected one, nor the owner's own. */
export function ShouldProcOnAttackedOrBlocked(_inst: object, owner: object, data: HitData | undefined): boolean {
  // Lua 115-121
  if (data === undefined || data.redirected || data.attacker === undefined) {
    return false;
  }
  const { inventoryitem } =
    (data.attacker as { components?: { inventoryitem?: { GetGrandOwner(): object | null } } }).components ?? {};
  return (inventoryitem?.GetGrandOwner() ?? data.attacker) !== owner;
}

/** componentutil.lua 15-20. */
export function IsEntityDeadOrGhost(
  inst: HealthEntity & { hasTag(tag: string): boolean },
  require_health?: boolean,
): boolean {
  // Lua 16-17: if inst:HasTag("playerghost") then return true end
  if (inst.hasTag('playerghost')) {
    return true;
  }
  // Lua 19: return IsEntityDead(inst, require_health)
  return IsEntityDead(inst, require_health);
}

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
}

/**
 * componentutil.lua PushAwayItemsOnBoatPlace: birds under a placed boat fly away, and the rest are launched off its
 * edge, the nearest first. Launch2 only moves an entity with active Physics, which only inventory items have here.
 */
export function PushAwayItemsOnBoatPlace(inst: BoatPlaceInst): void {
  const platform_radius = inst.components.walkableplatform!.platform_radius;
  const pos = inst.getPosition();
  const launch_with_delay = (item: BoatPlaceEntity) => {
    // Lua 75: item:GetPhysicsRadius(0.25), in DST units.
    Launch2(
      item,
      inst,
      ITEM_LAUNCHSPEED,
      ITEM_LAUNCHMULT,
      ITEM_STARTHEIGHT,
      platform_radius + item.getPhysicsRadius(0.25 * WORLD_SCALE) / WORLD_SCALE,
      ITEM_VERTICALSPEED,
    );

    item.components.inventoryitem?.SetLanded(false, true);
  };

  const platform_radius_sq = platform_radius * WORLD_SCALE * (platform_radius * WORLD_SCALE);
  for (const found of TheSim.FindEntities(
    pos.x,
    pos.y,
    pos.z,
    platform_radius * WORLD_SCALE,
    [],
    IGNORE_WALKABLE_PLATFORM_TAGS,
  )) {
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

/** inventory:IsInsulated(): an inventory without the method is not insulated. */
export function InventoryIsInsulated(inventory: object | undefined): boolean {
  return (
    inventory !== undefined &&
    'IsInsulated' in inventory &&
    typeof inventory.IsInsulated === 'function' &&
    inventory.IsInsulated() === true
  );
}

/** componentutil.lua IsEntityElectricImmune. */
export function IsEntityElectricImmune(inst: Pick<ElectrocuteInst, 'hasTag' | 'components'>): boolean {
  return inst.hasTag('electricdamageimmune') || InventoryIsInsulated(inst.components.inventory);
}

/** What IsRangedWeapon reads of a weapon. */
interface RangedCheck {
  hasTag(tag: string): boolean;
  readonly components?: { readonly projectile?: unknown; readonly weapon?: { CanRangedAttack?(): boolean } };
}

/** componentutil.lua 103-109. */
export function IsRangedWeapon(ent: RangedCheck | undefined): boolean {
  return (
    ent !== undefined &&
    (ent.components?.projectile !== undefined ||
      ent.components?.weapon?.CanRangedAttack?.() === true ||
      ent.hasTag('pseudorangedweapon'))
  );
}

/** componentutil.lua 1022-1030. */
export function SpawnElectricHitSparks(
  inst: PrefabInstance | undefined,
  target: PrefabInstance | undefined,
  flash?: boolean,
): void {
  // Lua 1023-1026: --target or inst might be removed
  if (!inst || !target || !inst.isValid() || !target.isValid()) {
    return;
  }
  // Lua 1028
  const fx_prefab = IsEntityElectricImmune(target as Parameters<typeof IsEntityElectricImmune>[0])
    ? 'electrichitsparks_electricimmune'
    : 'electrichitsparks';
  // Lua 1029
  (SpawnPrefab(fx_prefab) as SparksInstance | undefined)?.AlignToTarget(target, inst, flash);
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

/** componentutil.lua IsSmallCreature. */
export function IsSmallCreature(inst: { hasTag(tag: string): boolean }): boolean {
  return ['smallcreature', 'smallcreaturecorpse', 'small'].some(tag => inst.hasTag(tag));
}

/** componentutil.lua IsEpicCreature. */
export function IsEpicCreature(inst: { hasTag(tag: string): boolean }): boolean {
  return ['epic', 'epiccorpse'].some(tag => inst.hasTag(tag));
}

/** componentutil.lua IsLargeCreature. */
export function IsLargeCreature(inst: { hasTag(tag: string): boolean }): boolean {
  return ['largecreature', 'largecreaturecorpse', 'large'].some(tag => inst.hasTag(tag));
}

type CombatFxSize = 'tiny' | 'small' | 'med' | 'large';

/** What GetCombatFxSize reads: the overrides a prefab's fn sets, its size tags and its body. */
export interface CombatFxInst {
  readonly override_combat_fx_radius?: number;
  readonly override_combat_fx_size?: CombatFxSize;
  readonly override_combat_fx_height?: string;
  hasTag(tag: string): boolean;
  getPhysicsRadius(fallback: number): number;
  readonly components: object;
  readonly sg?: object;
}

/** componentutil.lua 959-990. The radius is in world units. */
export function GetCombatFxSize(ent: CombatFxInst): [r: number, sz: CombatFxSize, ht: string | undefined] {
  let r = ent.override_combat_fx_radius;
  let sz = ent.override_combat_fx_size;
  let ht = ent.override_combat_fx_height;

  const r1 = r ?? ent.getPhysicsRadius(0);
  if (IsSmallCreature(ent)) {
    r = r ?? Math.min(dstUnitsToWorld(0.5), r1);
    sz = sz ?? 'tiny';
  } else if (r1 >= dstUnitsToWorld(1.5) || IsEpicCreature(ent)) {
    r = r ?? Math.max(dstUnitsToWorld(1.5), r1);
    sz = sz ?? 'large';
  } else if (r1 >= dstUnitsToWorld(0.9) || IsLargeCreature(ent)) {
    r = r ?? Math.max(dstUnitsToWorld(1), r1);
    sz = sz ?? 'med';
  } else {
    r = r ?? Math.max(dstUnitsToWorld(0.5), r1);
    sz = sz ?? 'small';
  }

  if (ht === undefined) {
    const { amphibiouscreature } = ent.components as { amphibiouscreature?: { readonly in_water: boolean } };
    const sg = ent.sg as { hasState(name: string): boolean } | undefined;
    if (amphibiouscreature?.in_water) {
      ht = 'low';
    } else if (ent.hasTag('flying')) {
      ht = 'high';
    } else if (!sg?.hasState('electrocute') || ent.hasTag('creaturecorpse')) {
      ht = 'low'; // ground plants with no electrocute state
    }
  } else if (ht.length === 0) {
    ht = undefined;
  }

  return [r, sz, ht];
}

/** What the corpse and mutation checks read of a creature, which its prefab's fn or its leader sets. */
interface CorpsingInst {
  readonly forcecorpse?: boolean;
  readonly forcemutate?: boolean;
  readonly spawn_lunar_mutated_tuning?: string;
  readonly lunar_mutation_chance?: number | ((inst: object) => number);
  _cached_prerift_mutation_result?: boolean;
  readonly SaveCorpseData?: (corpse: PrefabInstance) => void;
  readonly components: {
    readonly amphibiouscreature?: { readonly in_water: boolean };
    readonly burnable?: { IsBurning(): boolean };
  };
  readonly sg?: { hasState(name: string): boolean; readonly mem: { nocorpse?: boolean; nolunarmutate?: boolean } };
  getPosition?(): ReadonlyVector3;
}

/** TUNING's world settings for the mutations, by the names spawn_lunar_mutated_tuning holds. */
const MUTATION_TUNING: Readonly<Record<string, unknown>> = HOUNDCORPSE_CONFIG.tuning;

/** componentutil.lua 1486-1490. */
export function CanEntityBeNonGestaltMutated(inst: object): boolean {
  const { sg, spawn_lunar_mutated_tuning } = inst as CorpsingInst;
  return (
    sg !== undefined &&
    sg.hasState('corpse_prerift_mutate') &&
    !sg.mem.nolunarmutate &&
    (spawn_lunar_mutated_tuning === undefined || !!MUTATION_TUNING[spawn_lunar_mutated_tuning])
  );
}

/** componentutil.lua 1492-1496. */
export function GetLunarPreRiftMutationChance(inst: object): number {
  const creature = inst as CorpsingInst;
  const { lunar_mutation_chance } = creature;
  const { x, y, z } = creature.getPosition!();
  return (
    ((typeof lunar_mutation_chance === 'function' ? lunar_mutation_chance(inst) : lunar_mutation_chance) ??
      HOUNDCORPSE_CONFIG.tuning.PRERIFT_MUTATION_SPAWN_CHANCE) * TheWorld.Map.GetLunacyAreaModifier(x, y, z)
  );
}

/** componentutil.lua 1508-1529. TryLuckRoll of the killer is the plain chance: the project has no luck stat. */
export function CanLunarPreRiftMutateFromCorpse(inst: object): boolean {
  const creature = inst as CorpsingInst;
  const { amphibiouscreature, burnable } = creature.components;
  // Lua 1511 checks spawn_lunar_mutated_tuning again, which CanEntityBeNonGestaltMutated has.
  if (!CanEntityBeNonGestaltMutated(inst)) {
    return false;
  } else if (amphibiouscreature !== undefined && amphibiouscreature.in_water) {
    return false;
  } else if (creature.forcemutate) {
    return true;
  } else if (burnable !== undefined && burnable.IsBurning()) {
    return false;
  } else if (creature._cached_prerift_mutation_result !== undefined) {
    // We might run this function multiple times.
    return creature._cached_prerift_mutation_result;
  }

  creature._cached_prerift_mutation_result = Math.random() <= GetLunarPreRiftMutationChance(inst);
  return creature._cached_prerift_mutation_result;
}

/**
 * componentutil.lua 1546-1561. Not ported: corpsepersistmanager:ShouldRetainCreatureAsCorpse (Lua 1554-1555), which the
 * lunar rift's warg and buzzards alone give a reason, and CanLunarRiftMutateFromCorpse (Lua 1558-1559), as no ported
 * graph has the corpse_lunarrift_mutate state.
 */
export function CanEntityBecomeCorpse(inst: object): boolean {
  const creature = inst as CorpsingInst;
  if (!creature.sg || !creature.sg.hasState('corpse') || creature.sg.mem.nocorpse) {
    return false;
  } else if (creature.forcecorpse) {
    return true;
  } else if (creature.components.burnable?.IsBurning()) {
    return false;
  }
  return CanLunarPreRiftMutateFromCorpse(inst);
}

/** What TryEntityToCorpse sets on the corpse prefab it makes. */
type MadeCorpse = PrefabInstance & {
  corpse_loot?: string[];
  noburn?: boolean;
  readonly sg: { readonly mem: { nolunarmutate?: boolean } };
  SetNonGestaltCorpse(): void;
};

/** componentutil.lua 1563-1603. */
export function TryEntityToCorpse(inst: PrefabInstance, corpseprefab: string): PrefabInstance | undefined {
  const can_corpse = CanEntityBecomeCorpse(inst);

  if (can_corpse) {
    const creature = inst as PrefabInstance & CorpsingInst;
    const { x: sx, y: sy, z: sz } = inst.scale;

    const corpse = SpawnPrefab(corpseprefab, inst.getPosition()) as unknown as MadeCorpse;
    corpse.setRotation(inst.rotation);
    corpse.setScale(sx, sy, sz); // Corpses will copy scale from the original mob. Mutated will NOT.
    // Lua 1575, AnimState:MakeFacingDirty(): the display picks the facing each frame.
    corpse.AnimState.SetBuild(`${inst.AnimState.GetBuild()}.zip`);
    corpse.AnimState.SetBank(inst.AnimState.GetBankHash());

    corpse.corpse_loot = GetDeathLoot(inst);

    // Not ported (Lua 1583-1585): corpse:SetCorpseData(corpsedata); no ported creature's SaveCorpseData returns any.
    creature.SaveCorpseData?.(corpse);

    corpse.sg.mem.nolunarmutate = creature.sg!.mem.nolunarmutate; // This is saved.
    if (!inst.components.burnable && corpse.components.burnable) {
      removeComponent(corpse, 'burnable');
      corpse.noburn = true;
    }

    // Not ported (Lua 1593-1594): CanLunarRiftMutateFromCorpse and SetGestaltCorpse, as above.
    if (CanLunarPreRiftMutateFromCorpse(inst)) {
      corpse.SetNonGestaltCorpse();
    }

    inst.remove();

    return corpse;
  }
  return undefined;
}

const BASE_HIT_SOUND = 'dontstarve/impacts/impact_';
const hasAny = (inst: { hasTag(tag: string): boolean }, ...tags: string[]) => tags.some(tag => inst.hasTag(tag));

/** The equipped armor GetArmorImpactSound asks about. */
export interface ArmorImpactInventory {
  ArmorHasTag(tag: string): boolean;
}

/** componentutil.lua GetArmorImpactSound, ordered by priority; undefined for armor with none of the tags. */
export function GetArmorImpactSound(inventory: ArmorImpactInventory, weaponmod = 'dull'): string | undefined {
  const armormod = (
    [
      ['forcefield', 'forcefield_armour_'],
      ['sanity', 'sanity_armour_'],
      ['lunarplant', 'lunarplant_armour_'],
      ['dreadstone', 'dreadstone_armour_'],
      ['metal', 'metal_armour_'],
      ['marble', 'marble_armour_'],
      ['shell', 'shell_armour_'],
      ['wood', 'wood_armour_'],
      ['grass', 'straw_armour_'],
      ['fur', 'fur_armour_'],
      ['cloth', 'shadowcloth_armour_'],
    ] as const
  ).find(([tag]) => inventory.ArmorHasTag(tag))?.[1];
  return armormod === undefined ? undefined : BASE_HIT_SOUND + armormod + weaponmod;
}

/** componentutil.lua GetWallImpactSound. */
export function GetWallImpactSound(inst: { hasTag(tag: string): boolean }, weaponmod = 'dull'): string {
  return (
    BASE_HIT_SOUND +
    ((inst.hasTag('grass') && 'straw_wall_') ||
      (inst.hasTag('stone') && 'stone_wall_') ||
      (inst.hasTag('marble') && 'marble_wall_') ||
      (inst.hasTag('fence_electric') && 'metal_armour_') ||
      'wood_wall_') +
    weaponmod
  );
}

/** componentutil.lua GetObjectImpactSound. */
export function GetObjectImpactSound(inst: { hasTag(tag: string): boolean }, weaponmod = 'dull'): string {
  return (
    BASE_HIT_SOUND +
    ((inst.hasTag('clay') && 'clay_object_') || (inst.hasTag('stone') && 'stone_object_') || 'object_') +
    weaponmod
  );
}

/** What GetCreatureImpactSound reads from the creature. */
export interface CreatureImpactInst {
  hasTag(tag: string): boolean;
  /** inst.override_combat_impact_sound: the creature type when no tag names one. */
  readonly override_combat_impact_sound?: string;
  /**
   * EntityScript:GetIsWet. Without it only its first branch, the wet tag, counts: the world's wetness it falls back
   * to is not ported.
   */
  GetIsWet?(): boolean;
}

/** componentutil.lua GetCreatureImpactSound: the creature type by tag priority, then its size. */
export function GetCreatureImpactSound(inst: CreatureImpactInst, weaponmod = 'dull'): string {
  const tgttype =
    (hasAny(inst, 'hive', 'eyeturret', 'houndmound') && 'hive_') ||
    (inst.hasTag('ghost') && 'ghost_') ||
    (hasAny(inst, 'insect', 'spider') && 'insect_') ||
    (hasAny(inst, 'chess', 'mech') && 'mech_') ||
    // V2C: "mech" has a higher priority than "brightmare(boss)".
    (hasAny(inst, 'brightmare', 'brightmareboss') && 'ghost_') ||
    (inst.hasTag('mound') && 'mound_') ||
    (hasAny(inst, 'shadow', 'shadowminion', 'shadowchesspiece') && 'shadow_') ||
    (hasAny(inst, 'tree', 'wooden') && 'tree_') ||
    (hasAny(inst, 'veggie', 'hedge') && 'vegetable_') ||
    (inst.hasTag('shell') && 'shell_') ||
    (hasAny(inst, 'rocky', 'fossil') && 'stone_') ||
    inst.override_combat_impact_sound ||
    undefined;
  const size =
    (IsSmallCreature(inst) && 'sml_') ||
    ((IsLargeCreature(inst) || IsEpicCreature(inst)) &&
      !hasAny(inst, 'shadowchesspiece', 'fossil', 'brightmareboss') &&
      'lrg_') ||
    (tgttype === undefined && (inst.GetIsWet?.() ?? inst.hasTag('wet')) && 'wet_') ||
    'med_';
  return BASE_HIT_SOUND + (tgttype ?? 'flesh_') + size + weaponmod;
}

/**
 * componentutil.lua MakeRoseTarget_CreateFuel (Lua 597-601): a target Winona's roseglasses can find residue on, which
 * turns into nightmare fuel.
 */
export function MakeRoseTarget_CreateFuel(inst: PrefabInstance): void {
  // Lua 598
  addComponent(inst, 'roseinspectable', RoseInspectable);
  // Not ported (Lua 599-600): roseinspectable is a constructor-only signature, as Winona's roseglasses that activate
  // residue are not ported.
  //   roseinspectable:SetOnResidueActivated(OnResidueActivated_Fuel)
  //   roseinspectable:SetForcedInduceCooldownOnActivate(true)
}

/** componentutil.lua MakeRoseTarget_CreateFuel_IncreasedHorror (Lua 602-606): its residue more often makes horror fuel. */
export function MakeRoseTarget_CreateFuel_IncreasedHorror(inst: PrefabInstance): void {
  // Lua 603
  addComponent(inst, 'roseinspectable', RoseInspectable);
  // Not ported (Lua 604-605): roseinspectable is a constructor-only signature, as Winona's roseglasses that activate
  // residue are not ported.
  //   roseinspectable:SetOnResidueActivated(OnResidueActivated_Fuel_IncreasedHorror)
  //   roseinspectable:SetForcedInduceCooldownOnActivate(true)
}

// Lua 728-740
function HasMeatInInventoryFor_Checker(item: import('../../inventory/src/entity').ItemEntity): boolean {
  return item.components.edible?.foodtype === 'MEAT' && !item.hasTag('smallcreature');
}
export function HasMeatInInventoryFor(inst: {
  readonly components: {
    readonly inventory?: {
      EquipHasTag(tag: string): boolean | undefined;
      FindItem(
        fn: (item: import('../../inventory/src/entity').ItemEntity) => boolean,
      ): import('../../inventory/src/entity').ItemEntity | null | undefined;
    };
  };
}): boolean {
  const inventory = inst.components.inventory;
  if (!inventory) {
    return false;
  }
  if (inventory.EquipHasTag('hidesmeats')) {
    return false;
  }
  return inventory.FindItem(HasMeatInInventoryFor_Checker) != null;
}

/** An entity componentutil.lua's temperature functions read: a temperature component, or none. */
export interface TemperatureEntity {
  readonly components?: {
    readonly temperature?: { GetCurrent(): number; SetTemperature(value: number): void };
  };
}

/** componentutil.lua 2181-2187. */
export function SetEntityTemperature(inst: TemperatureEntity, newtemp: number): void {
  // Lua 2182-2183
  inst.components?.temperature?.SetTemperature(newtemp);
  // Not ported (Lua 2184-2185): inventoryitem:SetTemperature; items have no inventoryitemtemperature component.
}

/** componentutil.lua 2189-2193: nil for an entity without a temperature, which callers account for. */
export function GetEntityTemperature(inst: TemperatureEntity): number | undefined {
  // Not ported (Lua 2191): inventoryitem:GetTemperature, as above.
  return inst.components?.temperature?.GetCurrent();
}

/** componentutil.lua 2139-2147. */
export function DeactivateInventoryItemBeforeLaunch(inst: {
  readonly components: { readonly mine?: { Deactivate(): void } };
  inventoryitem_DeactivateBeforeLaunch?(): void;
}): boolean {
  // Lua 2140-2142
  if (inst.components.mine !== undefined) {
    inst.components.mine.Deactivate();
    return true;
  } else if (inst.inventoryitem_DeactivateBeforeLaunch) {
    // Lua 2143-2145
    inst.inventoryitem_DeactivateBeforeLaunch();
    return true;
  }
  // Lua 2147: nil
  return false;
}

/** componentutil.lua 2154-2163. */
export function DoDeltaMoistureToEntity(
  inst: {
    readonly components: {
      readonly moisture?: Pick<Moisture, 'DoDelta' | 'GetWaterproofness'>;
      readonly inventoryitem?: { AddMoisture?(delta: number): void };
    };
  },
  amount: number,
  itemmult?: number,
  skipwaterproof?: boolean,
  no_announce?: boolean,
): boolean {
  // Lua 2155
  const { moisture } = inst.components;
  if (moisture !== undefined) {
    // Lua 2156-2158
    const waterproofness = skipwaterproof ? 0 : moisture.GetWaterproofness();
    moisture.DoDelta(amount * (1 - waterproofness), no_announce);
    return true;
  }
  // Lua 2159-2161
  if (inst.components.inventoryitem !== undefined) {
    inst.components.inventoryitem.AddMoisture?.(amount * (itemmult ?? 1));
    return true;
  }
  return false;
}
