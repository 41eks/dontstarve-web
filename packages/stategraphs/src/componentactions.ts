import { TheWorld } from '../../prefab/src/TheWorld';
import { IsEntityDead } from '../../componets/src/componentutil';
import type { Workable, WorkInst, WorkAction, Worker } from '../../componets/src/workable';
import type { Tool } from '../../componets/src/tool';
import type { SpellCasterComponent } from '../../componets/src/spellcaster';
import type { HandEquipment } from '../../signals/src';
import type { Lighter } from '../../componets/src/lighter';
import type { Burnable } from '../../componets/src/burnable';
import type { Propagator } from '../../componets/src/propagator';
import type { Vector3 } from 'three';
import { getDeconstructionRecipe } from '../../componets/src/recipes.ts';
import { getActionDef } from './actions.ts';
import { GetPlatformAtPoint, type PlatformEntity } from '../../prefab/src/walkablePlatformMap';
import type { SpellCastDoer } from '../../componets/src/spellcaster';
import { FOODGROUP, FOODTYPE } from '../../componets/src/eater';
import { ItemEntity } from '../../inventory/src/entity';
import { WORLD_TILES } from '../../prefab/src/turfMap';

export interface ComponentActionEntity extends WorkInst {
  readonly _cached_reskinname?: Map<string, string | undefined>;
  readonly prefab: string;
  getPhysicsRadius?(): number;
  readonly components: {
    inventoryitem?: {
      readonly trappable?: boolean;
      readonly owner?: unknown;
      CanBePickedUp(doer: object): boolean;
      GetGrandOwner(): object | null;
    };
    container?: import('../../prefab/src/containers').BuildingContainer;
    container_proxy?: import('./rummage').RummageContainer;
    stewer?: import('../../componets/src/stewer').Stewer;
    /** cooker.lua: a fire or furnace an item's cookable cooks on (ACTIONS.COOK). */
    cooker?: import('../../componets/src/cooker').Cooker<
      import('../../componets/src/cooker').CookerInst,
      import('../../componets/src/cooker').CookerChef | undefined,
      unknown,
      ItemEntity
    >;
    worldmigrator?: import('../../componets/src/worldmigrator').WorldMigrator;
    teleporter?: import('../../componets/src/teleporter').Teleporter;
    sleepingbag?: import('../../componets/src/sleepingbag').SleepingBag;
    wardrobe?: Pick<import('../../componets/src/wardrobe').Wardrobe, 'CanBeginChanging' | 'BeginChanging'>;
    useabletargeteditem?: Pick<
      import('../../componets/src/useabletargeteditem').UseableTargetedItem,
      'CanInteract' | 'StartUsingItem' | 'StopUsingItem'
    >;
    pocketwatch?: ItemEntity['components']['pocketwatch'];
    pocketwatch_dismantler?: ItemEntity['components']['pocketwatch_dismantler'];
    unwrappable?: Pick<import('../../componets/src/unwrappable').Unwrappable, 'canbeunwrapped' | 'Unwrap'>;
    /** bundlemaker.lua: a wrap that starts bundling (ACTIONS.BUNDLE). */
    trap?: Pick<import('../../prefab/src/components/trap').Trap, 'AcceptingBait' | 'SetBait' | 'Harvest' | 'IsSprung'>;
    bait?: import('../../componets/src/bait').Bait;
    teacher?: import('../../componets/src/teacher').Teacher;
    bundlemaker?: import('../../componets/src/bundlemaker').BundleMaker<ItemEntity>;
    hauntable?: import('../../componets/src/hauntable').Hauntable;
    attunable?: import('../../componets/src/attunable').AttunableTarget;
    builder?: import('../../componets/src/builder').Builder;
    prototyper?: import('../../componets/src/prototyper').Prototyper;
    eater?: import('../../componets/src/eater').Eater;
    edible?: import('../../componets/src/edible').Edible;
    fuel?: import('../../componets/src/fuel').Fuel;
    farmplantable?: import('../../componets/src/farmplantable').FarmPlantable;
    /** Picked from these classes: their inst type parameter is the owning prefab's, which actions do not read. */
    plantable?: Pick<import('../../componets/src/plantable').Plantable<never>, 'growtime' | 'product'>;
    farmplanttendable?: { TendTo(doer?: unknown): true | undefined; SetTendable(tendable: boolean): void };
    crop?: Pick<
      import('../../componets/src/crop').Crop,
      'IsReadyForHarvest' | 'MakeWithered' | 'Fertilize' | 'Harvest' | 'rate' | 'DoGrow'
    >;
    grower?: Pick<
      import('../../componets/src/grower').Grower,
      'IsEmpty' | 'IsFullFertile' | 'Fertilize' | 'Reset' | 'PlantItem'
    >;
    pickable?: import('./pick').PickableComponent & {
      CanBeFertilized(): boolean;
      Fertilize(item: import('../../componets/src/trader').TradeItem, doer?: unknown): boolean;
    };
    workable?: Workable;
    tool?: Tool;
    spellcaster?: SpellCasterComponent;
    blinkstaff?: import('../../componets/src/blinkstaff').BlinkStaff;
    complexprojectile?: {
      Launch(targetPos: Vector3, attacker: import('../../componets/src/combat').CombatActor): void;
    };
    equippable?: { IsRestricted(target: { hasTag(tag: string): boolean }): boolean };
    finiteuses?: {
      use?(amount: number): boolean;
      Use?(amount: number): void;
      GetUses?(): number;
      useForAction?(action: WorkAction): boolean;
    };
    lighter?: Lighter;
    incinerator?: { Incinerate(doer?: object): boolean };
    burnable?: Burnable;
    propagator?: Propagator;
    bathbombable?: import('../../componets/src/bathbombable').BathBombable;
    bathbomb?: import('../../componets/src/bathbomb').BathBomb;
    klaussacklock?: Pick<import('../../componets/src/klaussacklock').KlausSackLock, 'UseKey'>;
    klaussackkey?: import('../../componets/src/klaussackkey').KlausSackKey;
    fertilizer?: import('../../componets/src/fertilizer').Fertilizer;
    shaveable?: import('../../componets/src/shaveable').Shaveable;
    shaver?: import('../../componets/src/shaver').Shaver;
    occupier?: object;
    heater?: import('../../componets/src/heater').Heater;
    beard?: import('../../componets/src/beard').Beard;
    health?: import('../../componets/src/health').Health;
    combat?: import('../../componets/src/combat').Combat;
    weapon?: import('../../componets/src/weapon').Weapon;
    repairable?: import('../../componets/src/repairable').Repairable;
    repairer?: import('../../componets/src/repairer').Repairer;
    forgerepair?: import('../../componets/src/forgerepair').ForgeRepair<ItemEntity>;
    forgerepairable?: import('../../componets/src/forgerepairable').ForgeRepairable<ItemEntity>;
    floater?: { IsFloating(): boolean };
    /** Picked from the class: its inst type parameter is the owning prefab's, which actions do not read. */
    fueled?: Pick<
      import('../../componets/src/fueled').Fueled,
      'CanAcceptFuelItem' | 'TakeFuelItem' | 'percent' | 'IsEmpty'
    >;
    moontrader?: Pick<
      import('../../componets/src/moontrader').MoonTrader<import('../../prefab/src/prefabInstance').PrefabInstance>,
      'AcceptOffering'
    >;
    trader?: import('../../componets/src/trader').Trader<import('../../componets/src/trader').TradeItem>;
    furnituredecortaker?: Pick<
      import('../../componets/src/furnituredecortaker').FurnitureDecorTaker,
      'AbleToAcceptDecor' | 'AcceptDecor'
    >;
    activatable?: import('../../componets/src/activatable').Activatable;
    occupiable?: Pick<
      import('../../componets/src/occupiable').Occupiable<ItemEntity>,
      'CanOccupy' | 'Occupy' | 'IsOccupied' | 'Harvest'
    >;
    machine?: import('../../componets/src/machine').Machine;
    battery?: import('../../componets/src/batteryuser').ChargeTarget['components']['battery'];
    batteryuser?: Pick<import('../../componets/src/batteryuser').BatteryUser, 'ChargeFrom'>;
    portablestructure?: Pick<import('../../componets/src/portablestructure').PortableStructure, 'Dismantle'>;
    oceantrawler?: Pick<import('../../componets/src/oceantrawler').OceanTrawler, 'inst' | 'Lower' | 'Raise' | 'Fix'>;
    shelf?: import('../../componets/src/shelf').Shelf<ItemEntity>;
    inspectable?: import('../../componets/src/inspectable').Inspectable;
    fishable?: import('../../componets/src/fishable').Fishable;
    book?: import('../../componets/src/book').BookComponent;
    deployable?: import('../../componets/src/deployable').Deployable;
    oar?: import('../../componets/src/oar').Oar;
    terraformer?: import('../../componets/src/terraformer').Terraformer;
    farmtiller?: import('../../componets/src/farmtiller').FarmTiller;
    fishingrod?: import('../../componets/src/fishingrod').FishingRod;
    /** Picked from these classes: their inst type parameter is the owning prefab's, which actions do not read. */
    watersource?: Pick<
      import('../../componets/src/watersource').WaterSource,
      'available' | 'Use' | 'override_fill_uses'
    >;
    fillable?: Pick<import('../../componets/src/fillable').Fillable, 'Fill'>;
    wateryprotection?: Pick<
      import('../../componets/src/wateryprotection').WateryProtection,
      'SpreadProtection' | 'SpreadProtectionAtPoint'
    >;
  };
  /** inventoryitem's GetIsWet on the inst, as ADDFUEL / ADDWETFUEL chooses. */
  GetIsWet?(): boolean;
  /** inst.GetActivateVerb, which ACTIVATE's strfn asks for the action string. */
  GetActivateVerb?(doer?: unknown): string;
  /** inst.candismantle, which DISMANTLE asks besides the tags. */
  candismantle?(inst: unknown, doer: unknown): boolean;
}

/** The hand item an equipped action is done with. */
export function equippedActionEntity(equipment: HandEquipment | null | undefined): ItemEntity | undefined {
  const entity = equipment?.entity;
  return entity instanceof ItemEntity ? entity : undefined;
}

/** constants.lua TOOLACTIONS, for the work actions ported here. */
const TOOLACTIONS = ['NET', 'HAMMER', 'MINE', 'CHOP', 'DIG'] as const;
export type ToolAction = (typeof TOOLACTIONS)[number];

/** The parts of an entity componentactions reads: its tags and the components it registered. */
/** The entity under the mouse an EQUIPPED entry tests: its components, its position and its physics radius. */
export type ComponentActionTarget = ComponentActionEntity & { getPosition(): Vector3; getPhysicsRadius(): number };

type IsValidFn = (inst: ComponentActionTarget, action: string, right: boolean) => boolean;

/** The acting player as SCENE entries read it: its tags and inventory. */
export interface SceneActionDoer {
  /** Absent, or true, for a doer who can look at things: a were form cannot. */
  readonly CanExamine?: () => boolean;
  hasTag(tag: string): boolean;
  readonly sg?: { hasStateTag(tag: string): boolean };
  readonly components?: {
    inventory?: {
      GetNumSlots(): number;
      GetActiveItem?(): import('../../inventory/src/entity').ItemEntity | null;
      IsHeavyLifting?(): boolean;
      GetEquippedItem?(slot: 'body'): ItemEntity | null;
      CanAccessItem?(item: import('../../inventory/src/entity').ItemEntity): boolean;
    };
    /** health_replica CanHeal, read for INVENTORY.healer. */
    health?: { readonly canheal: boolean };
    attuner?: Pick<import('../../componets/src/attuner').Attuner, 'IsAttunedTo'>;
    /** builder.lua, for teacher.lua's items. */
    builder?: object;
  };
}
export type SceneAction =
  | 'REPAIR'
  | 'LOOKAT'
  | 'PICKUP'
  | 'CHECKTRAP'
  | 'PICK'
  | 'INTERACT_WITH'
  | 'HARVEST'
  | 'TURNON'
  | 'ACTIVATE'
  | 'TURNOFF'
  | 'DISMANTLE'
  | 'CHARGE_FROM'
  | 'OCEAN_TRAWLER_LOWER'
  | 'OCEAN_TRAWLER_RAISE'
  | 'OCEAN_TRAWLER_FIX'
  | 'RUMMAGE'
  | 'SLEEPIN'
  | 'MIGRATE'
  | 'JUMPIN'
  | 'TAKEITEM'
  | 'HAUNT'
  | 'ATTUNE'
  | 'INCINERATE'
  | 'CHANGEIN'
  | 'UNWRAP'
  | 'BUNDLE';
type SceneFn = (inst: ComponentActionEntity, doer: SceneActionDoer, actions: SceneAction[], right: boolean) => void;
/** The acting player as EQUIPPED / POINT entries read it. */
export interface EquippedActionDoer {
  hasTag(tag: string): boolean;
  readonly sg?: {
    hasStateTag(tag: string): boolean;
    /** AnimState:IsCurrentAnimation and GetCurrentAnimationFrame of the player's clips. */
    readonly currentAnimation?: string;
    GetCurrentAnimationFrame?(): number;
  };
  /** EntityScript:GetCurrentPlatform, for rowing. */
  GetCurrentPlatform?(): PlatformEntity | undefined;
  readonly components?: {
    combat?: Pick<
      import('../../componets/src/combat').Combat,
      'CanLightTarget' | 'CanExtinguishTarget' | 'CanTarget' | 'GetWeapon'
    >;
  };
  /** TheWorld.Map, as deployable:CanDeploy reaches it. */
  readonly Map?: import('../../componets/src/deployable').DeployMap;
}
export type EquippedAction =
  | ToolAction
  | 'BLINK'
  | 'CASTSPELL'
  | 'TOSS'
  | 'LIGHT'
  | 'ATTACK'
  | 'FISH'
  | 'REEL'
  | 'TERRAFORM'
  | 'ROW'
  | 'ROW_FAIL'
  | 'TILL'
  | 'DROP'
  | 'DEPLOY'
  | 'DEPLOY_TILEARRIVE'
  | 'FILL'
  | 'POUR_WATER'
  | 'POUR_WATER_GROUNDTILE'
  | 'CHARGE_FROM';
export type UseItemAction =
  | 'BAIT'
  | 'GIVE'
  | 'PLANT'
  | 'FILL'
  | 'FEED'
  | 'ADDFUEL'
  | 'ADDWETFUEL'
  | 'COOK'
  | 'HEAL'
  | 'MUTATE_SPIDER'
  | 'PLANTSOIL'
  | 'FERTILIZE'
  | 'BATHBOMB'
  | 'CHARGE_FROM'
  | 'USEKLAUSSACKKEY'
  | 'USEITEMON'
  | 'CAST_POCKETWATCH'
  | 'DISMANTLE_POCKETWATCH'
  | 'TEACH'
  | 'REPAIR'
  | 'SHAVE'
  | 'STORE';
/** constants.lua MATERIALS: the repairable_<material> tags USEITEM.repairer looks for. */
const MATERIALS = [
  'wood',
  'stone',
  'hay',
  'thulecite',
  'gem',
  'gears',
  'moonrock',
  'ice',
  'carrot',
  'sculpture',
  'fossil',
  'moon_altar',
  'kelp',
  'shell',
  'nightmare',
  'dreadstone',
  'salt',
  'vitae',
] as const;
/** constants.lua FORGEMATERIALS: the forgerepair_<material> tags USEITEM.forgerepair looks for. */
const FORGEMATERIALS = ['lunarplant', 'voidcloth', 'wagpunk_bits'] as const;
/** constants.lua OCCUPANTTYPE. */
const OCCUPANTTYPE = ['bird'] as const;
export type InventoryAction =
  | 'EAT'
  | 'PLAY'
  | 'READ'
  | 'CASTSPELL'
  | 'CAST_POCKETWATCH'
  | 'SLEEPIN'
  | 'HEAL'
  | 'UNWRAP'
  | 'BUNDLE'
  | 'STOPUSINGITEM'
  | 'TEACH';
type InventoryFn = (
  inst: ComponentActionEntity,
  doer: SceneActionDoer,
  actions: InventoryAction[],
  right: boolean,
) => void;
type UseItemFn = (
  inst: ComponentActionEntity,
  doer: SceneActionDoer,
  target: ComponentActionEntity,
  actions: UseItemAction[],
  right: boolean,
) => void;
type EquippedFn = (
  inst: ComponentActionEntity,
  doer: EquippedActionDoer | undefined,
  target: ComponentActionTarget,
  actions: EquippedAction[],
  right: boolean,
) => void;
/** The acting player as POINT entries read it: spellcaster:CanCast also reads its position and sanity. */
export type PointActionDoer = EquippedActionDoer & SpellCastDoer & SceneActionDoer;
type PointFn = (
  inst: ComponentActionEntity,
  doer: PointActionDoer,
  pos: Vector3,
  actions: EquippedAction[],
  right: boolean,
) => void;

/**
 * componentactions.lua 15-57: a stroke towards water off the doer's own boat; one that interrupts the last stroke too
 * early fails. Not ported: CLIENT_REQUESTED_ACTION and the client controller's branches. CheckRowOverride (Lua 102-124)
 * is not either: nothing ported has the overriderowaction tag.
 */
function Row(doer: EquippedActionDoer | undefined, pos: Vector3, actions: EquippedAction[]): void {
  // Lua 16-19
  const my_platform = doer?.GetCurrentPlatform?.();
  if (!doer || !my_platform?.hasTag('boat')) {
    return;
  }
  // Lua 23-28
  if (my_platform === GetPlatformAtPoint(pos.x, pos.z)) {
    return;
  }
  // Lua 34
  if (!doer.hasTag('is_row_failing')) {
    // Lua 35-41
    const animation_fail_frame = doer.sg?.currentAnimation === 'row_pre' ? 30 : 4;
    actions.push(
      doer.hasTag('is_rowing') && (doer.sg?.GetCurrentAnimationFrame?.() ?? 0) < animation_fail_frame
        ? 'ROW_FAIL'
        : 'ROW',
    );
  }
}

/** componentactions.lua COMPONENT_ACTIONS, for the component entries ported here. */
/** componentactions.lua sleepingbag (SCENE and INVENTORY): a player who sleeps, a free bed, and a den's whisperer. */
function canSleepIn(inst: ComponentActionEntity, doer: SceneActionDoer): boolean {
  return (
    doer.hasTag('player') &&
    !doer.hasTag('insomniac') &&
    !inst.hasTag('hassleeper') &&
    (!inst.hasTag('spiderden') || doer.hasTag('spiderwhisperer'))
  );
}

export const COMPONENT_ACTIONS: {
  readonly SCENE: Readonly<Record<string, SceneFn>>;
  readonly POINT: Readonly<Record<string, PointFn>>;
  readonly EQUIPPED: Readonly<Record<string, EquippedFn>>;
  readonly ISVALID: Readonly<Record<string, IsValidFn>>;
  readonly USEITEM: Readonly<Record<string, UseItemFn>>;
  readonly INVENTORY: Readonly<Record<string, InventoryFn>>;
} = {
  INVENTORY: {
    book: (_inst, doer, actions) => {
      if (doer.hasTag('reader')) {
        actions.push('READ');
      }
    },
    // The rider's FEED branches are not ported: no doer has a mount.
    edible: (inst, doer, actions, right) => {
      if (!right && inst.components.equippable) {
        return;
      }
      const eats =
        Object.values(FOODGROUP).some(
          group => doer.hasTag(`${group.name}_eater`) && group.types.some(type => inst.hasTag(`edible_${type}`)),
        ) || FOODTYPE.some(type => inst.hasTag(`edible_${type}`) && doer.hasTag(`${type}_eater`));
      if (eats) {
        actions.push('EAT');
      }
    },
    // health_replica CanHeal: the doer has no cannotheal, which health.canheal sets.
    healer: (inst, doer, actions) => {
      const health = doer.components?.health;
      if (health !== undefined && (health.canheal || inst.hasTag('healerbuffs'))) {
        actions.push('HEAL');
      }
    },
    instrument: (_inst, _doer, actions) => {
      actions.push('PLAY');
    },
    // The crushitemcast rider / heavy-lifting gate is not ported: no doer has a mount.
    spellcaster: (inst, _doer, actions) => {
      if (inst.hasTag('castfrominventory')) {
        actions.push('CASTSPELL');
      }
    }, // A bedroll slept in from its inventory slot.
    sleepingbag: (inst, doer, actions) => {
      if (canSleepIn(inst, doer)) {
        actions.push('SLEEPIN');
      }
    },
    // Lua 3010-3013. The useabletargateditem_canselftarget branch (Lua 3014-3030) is not ported: no ported item is used
    // on its own doer.
    useabletargeteditem: (inst, _doer, actions) => {
      if (inst.hasTag('useabletargeteditem_inventorydisable') && inst.hasTag('inuse_targeted')) {
        actions.push('STOPUSINGITEM');
      }
    },
    // Lua 2790-2796. The rider gate is not ported: no doer has a mount.
    pocketwatch: (inst, doer, actions) => {
      if (
        inst.hasTag('pocketwatch_inactive') &&
        doer.hasTag('pocketwatchcaster') &&
        inst.hasTag('pocketwatch_castfrominventory')
      ) {
        actions.push('CAST_POCKETWATCH');
      }
    },
    // Lua 2941-2945
    teacher: (_inst, doer, actions) => {
      if (doer.components?.builder !== undefined) {
        actions.push('TEACH');
      }
    },
    // A wrap used from its slot, unless it is the one on the cursor.
    bundlemaker: (inst, doer, actions) => {
      if (doer.components?.inventory?.GetActiveItem?.() !== inst && inst.components.bundlemaker !== undefined) {
        actions.push('BUNDLE');
      }
    },
    // A bundle opened from its slot, unless it is the one on the cursor.
    unwrappable: (inst, doer, actions) => {
      if (doer.components?.inventory?.GetActiveItem?.() !== inst && inst.hasTag('unwrappable')) {
        actions.push('UNWRAP');
      }
    },
  },
  USEITEM: {
    /**
     * componentactions.lua inventoryitem, for a target that is not a player: an `alltrader` takes any item with a left
     * click. The player, reviver, cannon ammo and inventoryitemholder branches are not ported, nor the rider gate.
     */
    inventoryitem: (_inst, _doer, target, actions, right) => {
      if (['player', 'possessedbody'].some(tag => target.hasTag(tag))) {
        return;
      }
      if (target.hasTag('alltrader') && !right) {
        actions.push('GIVE');
      }
    },
    // Lua 1046–1050.
    bait: (_inst, _doer, target, actions) => {
      if (target.hasTag('canbait')) {
        actions.push('BAIT');
      }
    },
    // The rider gates of these entries are not ported: no doer has a mount.
    bathbomb: (inst, _doer, target, actions) => {
      if (inst.hasTag('bathbomb') && target.hasTag('bathbombable')) {
        actions.push('BATHBOMB');
      }
    },
    // Lua 1067-1071.
    batteryuser: (inst, _doer, target, actions, right) => {
      if (right && inst.hasTag('batteryuser') && target.hasTag('battery')) {
        actions.push('CHARGE_FROM');
      }
    },
    // Lua 1322-1326.
    furnituredecor: (_inst, _doer, target, actions) => {
      if (target.hasTag('furnituredecortaker')) {
        actions.push('GIVE');
      }
    },
    // Lua 1470-1478. The rider gate is not ported: no doer has a mount.
    klaussackkey: (inst, _doer, target, actions) => {
      if (target.hasTag('klaussacklock') && inst.hasTag('klaussackkey')) {
        actions.push('USEKLAUSSACKKEY');
      }
    },
    // Lua 1804-1808
    teacher: (_inst, doer, target, actions) => {
      if (doer === target && target.components.builder !== undefined) {
        actions.push('TEACH');
      }
    },
    // Lua 1865-1880; UseableTargetedItem_ValidTarget is not ported, as no ported item has one.
    useabletargeteditem: (inst, _doer, target, actions) => {
      if (!inst.hasTag('inuse_targeted') && inst.hasTag(`${target.prefab}_targeter`)) {
        actions.push('USEITEMON');
      }
    },
    // Lua 1560-1566. The rider gate is not ported: no doer has a mount.
    pocketwatch: (inst, doer, target, actions) => {
      if (
        inst.hasTag('pocketwatch_inactive') &&
        doer.hasTag('pocketwatchcaster') &&
        inst instanceof ItemEntity &&
        inst.pocketwatch_CanTarget?.(inst, doer, target)
      ) {
        actions.push('CAST_POCKETWATCH');
      }
    },
    // Lua 1568-1572
    pocketwatch_dismantler: (_inst, doer, target, actions) => {
      if (doer.hasTag('clockmaker') && target.hasTag('pocketwatch')) {
        actions.push('DISMANTLE_POCKETWATCH');
      }
    },
    fillable: (_inst, _doer, target, actions) => {
      if (target.hasTag('watersource')) {
        actions.push('FILL');
      }
    },
    // The doer's self_fertilizable branch is not ported.
    fertilizer: (_inst, _doer, target, actions) => {
      if (
        (target.hasTag('notreadyforharvest') && !target.hasTag('withered')) ||
        target.hasTag('fertile') ||
        target.hasTag('infertile') ||
        target.hasTag('barren') ||
        target.hasTag('fertilizable')
      ) {
        actions.push('FERTILIZE');
      }
    },
    occupier: (inst, _doer, target, actions) => {
      for (const type of OCCUPANTTYPE) {
        if (target.hasTag(`${type}_occupiable`) && inst.hasTag(type)) {
          actions.push('STORE');
          return;
        }
      }
    },
    // The rider branch is not ported: no doer has a mount.
    forgerepair: (inst, doer, target, actions, right) => {
      if (!right || target.components.floater?.IsFloating() || doer.components?.inventory?.IsHeavyLifting?.()) {
        return;
      }
      for (const material of FORGEMATERIALS) {
        if (inst.hasTag(`forgerepair_${material}`)) {
          if (target.hasTag(`forgerepairable_${material}`)) {
            actions.push('REPAIR');
          }
          return;
        }
      }
    },
    // The mounted and freshen_ branches are not ported.
    repairer: (inst, doer, target, actions, right) => {
      if (!right || doer.components?.inventory?.IsHeavyLifting?.()) {
        return;
      }
      for (const material of MATERIALS) {
        if (!target.hasTag(`repairable_${material}`)) {
          continue;
        }
        if (
          (inst.hasTag(`work_${material}`) && target.hasTag('workrepairable')) ||
          (inst.hasTag(`health_${material}`) && target.hasTag('healthrepairable')) ||
          (inst.hasTag(`finiteuses_${material}`) && target.hasTag('finiteusesrepairable'))
        ) {
          actions.push('REPAIR');
        }
        return;
      }
    },
    // The unwrappable PEEKBUNDLE branch is not ported.
    shaver: (_inst, doer, target, actions) => {
      if (target.hasTag('bearded') && (!target.hasTag('spiderden') || doer.hasTag('spiderwhisperer'))) {
        actions.push('SHAVE');
      }
    },
    // Lua 1510-1514. Mounted players cannot offer a relic.
    moonrelic: (_inst, doer, target, actions) => {
      if (target.hasTag('moontrader') && !doer.hasTag('riding')) {
        actions.push('GIVE');
      }
    },
    tradable: (_inst, _doer, target, actions) => {
      if (target.hasTag('trader') && !['player', 'ghost', 'possessedbody'].some(tag => target.hasTag(tag))) {
        actions.push('GIVE');
      }
    },
    edible: (inst, _doer, target, actions) => {
      // componentactions.lua edible: the held small-livestock branch (pets and riders are not ported).
      if (
        (target.hasTag('small_livestock') || target.hasTag('handfed')) &&
        target.components.inventoryitem?.owner &&
        target.components.eater?.CanEat(inst)
      ) {
        actions.push('FEED');
      }
    },
    fuel: (inst, _doer, target, actions) => {
      const fuel = inst.components.fuel;
      if (fuel && target.hasTag(`${fuel.fueltype}_fueled`) && target.components.fueled?.CanAcceptFuelItem(inst)) {
        actions.push(inst.GetIsWet?.() ? 'ADDWETFUEL' : 'ADDFUEL');
      }
    },
    cookable: (_inst, doer, target, actions) => {
      // The riding branch is not ported: riding is not.
      if (
        target.hasTag('cooker') &&
        !target.hasTag('fueldepleted') &&
        (!target.hasTag('dangerouscooker') || doer.hasTag('expertchef'))
      ) {
        actions.push('COOK');
      }
    },
    // The riding branches are not ported: riding is not.
    healer: (inst, _doer, target, actions) => {
      const health = target.components.health;
      if (health !== undefined && (health.canheal || inst.hasTag('healerbuffs'))) {
        actions.push('HEAL');
      }
    },
    farmplantable: (_inst, _doer, target, actions) => {
      if (target.hasTag('soil') && !target.hasTag('NOCLICK')) {
        actions.push('PLANTSOIL');
      }
    },
    plantable: (_inst, _doer, target, actions) => {
      if (target.hasTag('fertile') || target.hasTag('fullfertile')) {
        actions.push('PLANT');
      }
    },
    // componentactions.lua 1774-1778
    spidermutator: (_inst, _doer, target, actions) => {
      if (target.hasTag('spider') && !IsEntityDead(target)) {
        actions.push('MUTATE_SPIDER');
      }
    },
  },
  SCENE: {
    // The engineering (portableengineer) branch and activatable_CanActivate are not ported: no such target exists.
    activatable: (inst, _doer, actions, right) => {
      if (!inst.hasTag('inactive')) {
        return;
      }
      if (!right && (inst.components.inventoryitem || inst.hasTag('activatable_forceright'))) {
        return;
      }
      if (!inst.hasTag('smolder') && !inst.hasTag('fire')) {
        actions.push('ACTIVATE');
      }
    },
    container: (inst, doer, actions) => {
      // The bundle branch: bundle_container has no art to target, so its WRAPBUNDLE is the widget button's
      // (containers.lua); APPLYCONSTRUCTION's constructionbuilderuidata is not ported.
      if (
        !inst.hasTag('bundle') &&
        !inst.hasTag('burnt') &&
        inst.components.container?.canbeopened &&
        doer.components?.inventory
      ) {
        actions.push('RUMMAGE');
      }
    },
    container_proxy: (inst, doer, actions) => {
      if (
        !inst.components.container &&
        !inst.hasTag('burnt') &&
        inst.components.container_proxy?.canbeopened &&
        doer.components?.inventory
      ) {
        actions.push('RUMMAGE');
      }
    },
    // The rider gate is not ported: no doer has a mount.
    incinerator: (inst, doer, actions, right) => {
      const container = inst.components.container;
      if (!inst.hasTag('burnt') && right && container && !container.IsEmpty() && container.IsOpenedBy(doer)) {
        actions.push('INCINERATE');
      }
    },
    inspectable: (inst, doer, actions) => {
      if (
        inst !== doer &&
        (!doer.CanExamine || doer.CanExamine()) &&
        (!doer.sg ||
          (doer.sg.hasStateTag('idle') && !doer.sg.hasStateTag('moving')) ||
          doer.sg.hasStateTag('channeling'))
      ) {
        actions.push('LOOKAT');
      }
    },
    // Lua 179-183.
    battery: (inst, doer, actions) => {
      if (inst.hasTag('battery') && doer.hasTag('batteryuser')) {
        actions.push('CHARGE_FROM');
      }
    },
    // componentactions.lua 168-173
    attunable: (inst, doer, actions) => {
      const attuner = doer.components?.attuner;
      if (attuner && !attuner.IsAttunedTo(inst)) {
        actions.push('ATTUNE');
      }
    },
    hauntable: (inst, _doer, actions) => {
      if (!inst.hasTag('haunted') && !inst.hasTag('catchable')) {
        actions.push('HAUNT');
      }
    },
    repairable: (inst, doer, actions, right) => {
      const inventory = doer.components?.inventory;
      if (!right || !inventory?.IsHeavyLifting?.()) {
        return;
      }
      const item = inventory.GetEquippedItem?.('body');
      if (
        item &&
        ['sculpture', 'moon_altar'].some(
          material => inst.hasTag(`repairable_${material}`) && item.hasTag(`work_${material}`),
        )
      ) {
        actions.push('REPAIR');
      }
    },
    inventoryitem: (inst, doer, actions, right) => {
      const item = inst.components.inventoryitem;
      const inventory = doer.components?.inventory;
      if (
        item?.CanBePickedUp(doer) &&
        inventory &&
        (inventory.GetNumSlots() > 0 || !!inst.components.equippable) &&
        !(inst.hasTag('catchable') || (inst.hasTag('fire') && !inst.hasTag('lighter')) || inst.hasTag('smolder')) &&
        (!inst.hasTag('spider') || (doer.hasTag('spiderwhisperer') && right)) &&
        (right || !inst.hasTag('heavy') || inst.hasTag('heavylift_lmb')) &&
        !(right && inst.components.container && !inst.components.equippable)
      ) {
        actions.push('PICKUP');
      }
    },
    // Lua 890–894.
    trap: (inst, _doer, actions) => {
      if (inst.hasTag('trapsprung')) {
        actions.push('CHECKTRAP');
      }
    },
    machine: (inst, _doer, actions, right) => {
      if (
        !right ||
        ['cooldown', 'fueldepleted', 'alwayson', 'emergency'].some(tag => inst.hasTag(tag)) ||
        !inst.hasTag('enabled')
      ) {
        return;
      }
      // A held machine is only usable while equipped, and equipped items are not in the scene.
      if (inst.components.inventoryitem?.owner) {
        return;
      }
      actions.push(inst.hasTag('turnedon') ? 'TURNOFF' : 'TURNON');
    },
    // Lua 677-698.
    portablestructure: (inst, doer, actions, right) => {
      if (!right) {
        return;
      }
      const iscampfire = inst.hasTag('campfire');
      if (
        !(iscampfire && inst.hasTag('portable_campfire') && !doer.hasTag('portable_campfire_user')) &&
        // Other structures can't be burning.
        (iscampfire || !inst.hasTag('fire')) &&
        (!inst.hasTag('mastercookware') || doer.hasTag('masterchef')) &&
        (!inst.hasTag('engineering') || doer.hasTag('portableengineer')) &&
        (inst.candismantle === undefined || inst.candismantle(inst, doer))
      ) {
        // Not ported (Lua 688-689): container:CanBeOpened and IsOpenedBy; no portable structure has a container.
        actions.push('DISMANTLE');
      }
    },
    crop: (inst, doer, actions) => {
      if ((inst.hasTag('readyforharvest') || inst.hasTag('withered')) && doer.components?.inventory !== undefined) {
        actions.push('HARVEST');
      }
    },
    occupiable: (inst, _doer, actions) => {
      if (inst.hasTag('occupied')) {
        actions.push('HARVEST');
      }
    },
    // Lua 634-646.
    oceantrawler: (inst, _doer, actions, right) => {
      if (inst.hasTag('fire') || inst.hasTag('burnt')) {
        return;
      }
      if (right) {
        actions.push(inst.hasTag('trawler_lowered') ? 'OCEAN_TRAWLER_RAISE' : 'OCEAN_TRAWLER_LOWER');
      } else if (inst.hasTag('trawler_fish_escaped') && !inst.hasTag('trawler_lowered')) {
        actions.push('OCEAN_TRAWLER_FIX');
      }
    },
    pickable: (inst, _doer, actions) => {
      if (inst.hasTag('pickable') && !(inst.hasTag('fire') || inst.hasTag('intense'))) {
        actions.push('PICK');
      }
    },
    farmplanttendable: (inst, doer, actions) => {
      if (inst.hasTag('fire') || inst.hasTag('smolder')) {
        return;
      }
      if (inst.hasTag('tendable_farmplant') && !doer.hasTag('mime')) {
        actions.push('INTERACT_WITH');
      }
    },
    shelf: (inst, _doer, actions) => {
      if (inst.hasTag('takeshelfitem')) {
        actions.push('TAKEITEM');
      }
    },
    sleepingbag: (inst, doer, actions) => {
      if (canSleepIn(inst, doer)) {
        actions.push('SLEEPIN');
      }
    },
    bundlemaker: (inst, _doer, actions, right) => {
      if (right && inst.components.bundlemaker !== undefined) {
        actions.push('BUNDLE');
      }
    },
    unwrappable: (inst, _doer, actions, right) => {
      if (right && inst.hasTag('unwrappable')) {
        actions.push('UNWRAP');
      }
    },
    // The readytocook / full-container COOK branch is the cook pot panel's.
    stewer: (inst, _doer, actions) => {
      if (!inst.hasTag('burnt') && inst.hasTag('donecooking')) {
        actions.push('HARVEST');
      }
    },
    // The climbable (CLIMB) and townportal / vault_teleporter (TELEPORT) branches belong to unported teleporters.
    teleporter: (inst, _doer, actions) => {
      if (inst.hasTag('teleporter')) {
        actions.push('JUMPIN');
      }
    },
    wardrobe: (inst, _doer, actions, right) => {
      if (inst.hasTag('wardrobe') && !inst.hasTag('fire') && (right || !inst.hasTag('dressable'))) {
        actions.push('CHANGEIN');
      }
    },
    worldmigrator: (inst, _doer, actions) => {
      if (inst.hasTag('migrator')) {
        actions.push('MIGRATE');
      }
    },
  },
  POINT: {
    inventoryitem: (inst, doer, _pos, actions, right) => {
      // GetLeftClickActions applies POINT.inventoryitem to the active item, not the equipped hand item.
      if (!right && doer.components?.inventory?.GetActiveItem?.() === inst) {
        actions.push('DROP');
      }
    },
    // GetPlatformAtPoint is not ported (no boats); IsTeleportingPermittedFromPointToPoint always permits.
    blinkstaff: (_inst, doer, pos, actions, right) => {
      if (
        right &&
        TheWorld.Map.IsLandTileAtPoint(pos.x, pos.y, pos.z) &&
        !TheWorld.Map.IsGroundTargetBlocked(pos) &&
        !doer.hasTag('steeringboat') &&
        !doer.hasTag('rotatingboat')
      ) {
        actions.push('BLINK');
      }
    },
    /**
     * Lua 2032-2039. Not ported: complexprojectile_showoceanaction, CanTossInWorld and ShouldPreventUnequipping; no
     * ported projectile has them.
     */
    complexprojectile: (inst, doer, pos, actions, right) => {
      if (
        right &&
        !TheWorld.Map.IsGroundTargetBlocked(pos) &&
        !doer.hasTag('steeringboat') &&
        !doer.hasTag('rotatingboat') &&
        !(doer && inst.components.equippable?.IsRestricted(doer)) &&
        !(inst.hasTag('special_action_toss') || inst.hasTag('deployable'))
      ) {
        actions.push('TOSS');
      }
    },
    deployable: (inst, doer, pos, actions, right) => {
      if (right && inst.components.inventoryitem && inst.components.deployable?.CanDeploy(pos, doer.Map, doer)) {
        actions.push(inst.hasTag('tile_deploy') ? 'DEPLOY_TILEARRIVE' : 'DEPLOY');
      }
    },
    oar: (_inst, doer, pos, actions, right) => {
      if (right) {
        Row(doer, pos, actions);
      }
    },
    farmtiller: (inst, _doer, pos, actions, right) => {
      if (right && inst.components.farmtiller && TheWorld.Map.CanTillSoilAtPoint(pos.x, pos.y, pos.z)) {
        actions.push('TILL');
      }
    },
    wateryprotection: (_inst, doer, pos, actions, right) => {
      if (right && doer.Map?.GetTileAtPoint?.(pos) === WORLD_TILES.FARMING_SOIL) {
        actions.push('POUR_WATER_GROUNDTILE');
      }
    },
    // The plow branch (CanPlowAtPoint) is not ported.
    terraformer: (inst, _doer, pos, actions, right) => {
      if (right && inst.components.terraformer && TheWorld.Map.CanTerraformAtPoint(pos.x, pos.y, pos.z)) {
        actions.push('TERRAFORM');
      }
    },
    // The SPELLTYPES (<type>_spellcaster / _spelluser) gate is not ported; spellcaster:CanCast stands in for the map's
    // IsAboveGroundAtPoint / IsOceanAtPoint and IsGroundTargetBlocked checks.
    spellcaster: (inst, doer, pos, actions, right) => {
      if (
        !right ||
        !(inst.hasTag('castonpoint') || inst.hasTag('castonpointwater')) ||
        doer.hasTag('steeringboat') ||
        doer.hasTag('rotatingboat')
      ) {
        return;
      }
      if (inst.components.spellcaster?.CanCast(doer, undefined, pos)) {
        actions.push('CASTSPELL');
      }
    },
  },
  EQUIPPED: {
    // Lua 2250-2254.
    batteryuser: (inst, _doer, target, actions, right) => {
      if (right && inst.hasTag('batteryuser') && target.hasTag('battery')) {
        actions.push('CHARGE_FROM');
      }
    },
    /**
     * Lua 2234-2255: so that an entity under the pointer does not block the toss. Not ported: a client controller,
     * CanTossInWorld and ShouldPreventUnequipping.
     */
    complexprojectile: (inst, doer, target, actions, right) => {
      if (
        right &&
        !target.hasTag('nohighlight') &&
        !TheWorld.Map.IsGroundTargetBlocked(target.getPosition()) &&
        !(doer && inst.components.equippable?.IsRestricted(doer)) &&
        !(inst.hasTag('special_action_toss') || inst.hasTag('deployable'))
      ) {
        actions.push('TOSS');
      }
    },
    // Only the mouse needs the ability to arbitrarily click on scene objects to row.
    oar: (_inst, doer, target, actions, right) => {
      if (right) {
        Row(doer, target.getPosition(), actions);
      }
    },
    fillable: (_inst, _doer, target, actions, right) => {
      if (right && target.hasTag('watersource')) {
        actions.push('FILL');
      }
    },
    wateryprotection: (_inst, _doer, target, actions, right) => {
      if (right && ['withered', 'fire', 'smolder', 'canpourwateron'].some(tag => target.hasTag(tag))) {
        actions.push('POUR_WATER');
      }
    },
    fishingrod: (inst, doer, target, actions) => {
      const rod = inst.components.fishingrod;
      if (!rod || !target.hasTag('fishable') || rod.HasCaughtFish()) {
        return;
      }
      // target ~= fishingrod.target: identity, between the picked entity and the rod's fishing target.
      if (!Object.is(target, rod.target)) {
        actions.push('FISH');
      } else if (!doer?.sg || doer.sg.hasStateTag('fishing')) {
        actions.push('REEL');
      }
    },
    lighter: (_inst, _doer, target, actions, right) => {
      if (
        right &&
        target.hasTag('canlight') &&
        !((target.hasTag('fueldepleted') && !target.hasTag('burnableignorefuel')) || target.hasTag('INLIMBO'))
      ) {
        actions.push('LIGHT');
      }
    },
    // The castonlocomotors and crushitemcast branches are not ported. TheNet:GetPVPEnabled() is false, so
    // castonlocomotorspvp reaches another player only when the doer is not one.
    spellcaster: (inst, doer, target, actions, right) => {
      if (
        right &&
        !target.hasTag('nomagic') &&
        (inst.hasTag('castontargets') ||
          (inst.hasTag('castonrecipes') && !!target.prefab && !!getDeconstructionRecipe(target)) ||
          (target.hasTag('locomotor') &&
            inst.hasTag('castonlocomotorspvp') &&
            (Object.is(target, doer) || !(target.hasTag('player') && doer?.hasTag('player')))) ||
          // Lua 2433
          (inst.hasTag('castonworkable') &&
            ['CHOP_workable', 'DIG_workable', 'HAMMER_workable', 'MINE_workable'].some(tag => target.hasTag(tag))) ||
          // Lua 2434
          (inst.hasTag('castoncombat') && doer?.components?.combat?.CanTarget(target) === true))
      ) {
        actions.push('CASTSPELL');
      }
    },
    // The rider gate, the item mimic, TargetForceAttackOnly and combat:IsAlly (no followers or allies) are not ported.
    weapon: (inst, doer, target, actions, right) => {
      const combat = doer?.components?.combat,
        weapon = inst;
      if (inst.hasTag('outofammo') || !combat) {
        return;
      }
      if (combat.CanExtinguishTarget(target, weapon) || (right && combat.CanLightTarget(target, weapon))) {
        actions.push('ATTACK');
      } else if (
        !right &&
        !(target.hasTag('wall') || target.hasTag('mustforceattack')) &&
        target.components.combat !== undefined &&
        combat.CanTarget(target) &&
        target.components.combat.CanBeAttacked(doer)
      ) {
        if (target.hasTag('mole') && inst.hasTag('hammer')) {
          actions.push('ATTACK');
        } else if (
          !(doer?.hasTag('player') && target.hasTag('player')) &&
          !(inst.hasTag('tranquilizer') && !target.hasTag('sleeper'))
        ) {
          actions.push('ATTACK');
        }
      }
    },
    tool: (inst, doer, target, actions, right) => {
      if (target.hasTag('INLIMBO') || (doer && inst.components.equippable?.IsRestricted(doer))) {
        return;
      }
      for (const action of TOOLACTIONS) {
        if (inst.hasTag(`${action}_tool`) && isActionValid(target, action, right)) {
          actions.push(action);
          return;
        }
      }
    },
  },
  ISVALID: {
    workable: (inst, action, right) => (right || action !== 'HAMMER') && inst.hasTag(`${action}_workable`),
  },
};

/** EntityScript:IsActionValid: an `rmb` action only on the right button, then any registered component's ISVALID. */
export function isActionValid(inst: ComponentActionTarget, action: string, right: boolean): boolean {
  if (getActionDef(action)?.rmb === true && !right) {
    return false;
  }
  return Object.keys(inst.components ?? {}).some(
    name => COMPONENT_ACTIONS.ISVALID[name]?.(inst, action, right) === true,
  );
}

/** EntityScript:CollectActions("SCENE", doer, actions, right): the actions an entity in the world offers the doer. */
export function collectSceneActions(inst: ComponentActionEntity, doer: SceneActionDoer, right: boolean): SceneAction[] {
  const actions: SceneAction[] = [];
  if (inst.isRemoved) {
    return actions;
  }
  for (const name of Object.keys(inst.components)) {
    COMPONENT_ACTIONS.SCENE[name]?.(inst, doer, actions, right);
  }
  return actions;
}

/** componentactions.lua CollectActions("USEITEM"): inspect the active inst's components and the actual target. */
export function collectUseItemActions(
  item: ComponentActionEntity,
  doer: SceneActionDoer,
  target: ComponentActionEntity,
  right: boolean,
): UseItemAction[] {
  const actions: UseItemAction[] = [];
  if (item.isRemoved || target.isRemoved) {
    return actions;
  }
  for (const name of Object.keys(item.components)) {
    COMPONENT_ACTIONS.USEITEM[name]?.(item, doer, target, actions, right);
  }
  return actions;
}

/** EntityScript:CollectActions("INVENTORY", doer, actions, right): what the item does used from its inventory slot. */
export function collectInventoryActions(
  item: ComponentActionEntity,
  doer: SceneActionDoer,
  right: boolean,
): InventoryAction[] {
  const actions: InventoryAction[] = [];
  if (item.isRemoved) {
    return actions;
  }
  for (const name of Object.keys(item.components)) {
    COMPONENT_ACTIONS.INVENTORY[name]?.(item, doer, actions, right);
  }
  return actions;
}

/** EntityScript:CollectActions("EQUIPPED", doer, target, actions, right) for the item in the doer's hands. */
export function collectEquippedItemActions(
  item: ComponentActionEntity | undefined,
  doer: EquippedActionDoer | undefined,
  target: ComponentActionTarget,
  right: boolean,
): EquippedAction[] {
  const actions: EquippedAction[] = [];
  if (!item || item.isRemoved || target.isRemoved) {
    return actions;
  }
  for (const name of Object.keys(item.components)) {
    COMPONENT_ACTIONS.EQUIPPED[name]?.(item, doer, target, actions, right);
  }
  return actions;
}

/** EntityScript:CollectActions("POINT", doer, pos, actions, right) for the item in the doer's hands. */
export function collectPointActions(
  item: ComponentActionEntity | undefined,
  doer: PointActionDoer,
  pos: Vector3,
  right: boolean,
): EquippedAction[] {
  const actions: EquippedAction[] = [];
  if (!item || item.isRemoved) {
    return actions;
  }
  for (const name of Object.keys(item.components)) {
    COMPONENT_ACTIONS.POINT[name]?.(item, doer, pos, actions, right);
  }
  return actions;
}

/** actions.lua LIGHT: the doer event precedes delegation to the lighter component. */
export function performLightAction(
  tool: ComponentActionEntity,
  target: ComponentActionEntity,
  doer: WorkInst,
): boolean {
  if (tool.isRemoved || target.isRemoved || !tool.components.lighter) {
    return false;
  }
  doer.PushEvent?.('onstartedfire', { target });
  tool.components.lighter.Light(target, doer);
  return true;
}

/** actions.lua revalidates the component at impact, after client tag-based selection. */
export function performToolWork(
  action: WorkAction,
  target: ComponentActionEntity,
  worker: Worker,
  tool?: ComponentActionEntity,
): boolean {
  const workable = target.components.workable;
  if (
    target.isRemoved ||
    !workable?.CanBeWorked() ||
    workable.GetWorkAction() !== action ||
    tool?.isRemoved ||
    tool?.components.equippable?.IsRestricted({ hasTag: tag => worker.hasTag?.(tag) === true })
  ) {
    return false;
  }
  const workTool = action === 'NET' ? undefined : tool?.components.tool;
  // actions.lua 1696-1711. Not ported (Lua 1716-1718): ResolveSpecialWorkAmount, wolfgang's.
  const numworks =
    (workTool?.GetEffectiveness(action) ?? worker.components?.worker?.GetEffectiveness(action) ?? 1) *
    (worker.components?.workmultiplier?.GetMultiplier(action) ?? 1);
  const worked = workable.WorkedBy(worker, numworks, workTool);
  // BufferedAction:Do → inst:OnUsedAsItem → finiteuses:OnUsedAsItem, after successful work.
  if (worked) {
    const uses = tool?.components.finiteuses;
    if (uses?.useForAction) {
      uses.useForAction(action);
    } else if (uses?.use) {
      uses.use(1);
    } else {
      uses?.Use?.(1);
    }
  }
  return worked;
}
