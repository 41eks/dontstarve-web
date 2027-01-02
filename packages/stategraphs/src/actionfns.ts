import { GetActionFailString, GetDescription, GetString } from '../../componets/src/stringutil';
import type { MutatedSpider } from '../../componets/src/spidermutator';
import { PlayerInstance, hasPlayerInventory } from '../../prefab/src/player_common';
import type { ComplexProjectileAttacker } from '../../componets/src/complexprojectile';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { isBlinkCaster } from '../../componets/src/blinkstaff';
import { isWardrobeDoer } from '../../componets/src/wardrobe';
import { BufferedAction, type ActionResult } from './bufferedaction.ts';
import { Vector3 } from 'three';
import { GetPlatformAtPoint } from '../../prefab/src/walkablePlatformMap';
import { snapToTileCenter, TILE_SIZE, WORLD_SCALE } from '../../prefab/src/tile';
import {
  performLightAction,
  performToolWork,
  type ComponentActionEntity,
  type ComponentActionTarget,
  type ToolAction,
} from './componentactions.ts';
import { canPickUp, performPickupAction, refusesHeavyLifting, type PickupDoer } from './pickup.ts';
import { performRummageAction } from './rummage.ts';
import { performCookAction } from './cook.ts';
import { performWrapBundleAction } from './bundle.ts';
import { ItemEntity } from '../../inventory/src/entity';
import { PrefabInstance } from '../../prefab/src/prefabInstance';

/** act.target of the player's actions: a scene entity or an item, with the components actions.lua reaches on it. */
export type PlayerActionTarget = ComponentActionTarget & {
  /** EntityScript:GetDisplayName, for the action strings that name the item. */
  getDisplayName?(): string;
};

/** act.doer of the player's actions: the player, and the wortox.lua soul-hop functions it may have. */
export interface PlayerActionDoer extends PickupDoer {
  /** Transform:GetRotation in degrees, as UNWRAP reads it. */
  readonly rotation: number;
  /** EntityScript:ForceFacePoint. */
  ForceFacePoint?(point: Vector3): void;
  readonly components: PickupDoer['components'] & {
    builder?: Pick<import('../../componets/src/builder').Builder, 'MakeRecipeAtPoint' | 'DoBuild'>;
    playercontroller?: Pick<import('./playercontroller').PlayerController, 'DoAction'>;
    /** bundler.lua: the player's bundling, which BUNDLE starts and WRAPBUNDLE finishes. */
    bundler?: Pick<
      import('../../componets/src/bundler').Bundler<ItemEntity>,
      'CanStartBundling' | 'StartBundling' | 'IsBundling' | 'FinishBundling'
    >;
    talker?: { Say(script: string): void };
    batteryuser?: Pick<import('../../componets/src/batteryuser').BatteryUser, 'ChargeFrom'>;
  };
  CanSoulhop?(): boolean;
  CanBlinkTo?(pos: Vector3): boolean;
  CanBlinkFromWithMap?(pos: Vector3): boolean;
  /** SGwilson's portal_jumpin, reached through the doer's sg. */
  readonly sg?: PickupDoer['sg'] & {
    beginPortalJump?(pos: Vector3, fromMap?: boolean): boolean;
    /** INTERACT_WITH and the talker. */
    addStateTag?(tag: string): void;
    /** inst.sg.currentstate.name and inst.sg:GoToState(name, data), as ACTIONS.JUMPIN.fn drives them. */
    readonly stateName?: string;
    goToState?(name: 'jumpin', data: { teleporter: PrefabInstance }): void;
    goToState?(name: 'idle'): void;
  };
}

/** BufferedAction(player, target, action, invobject): the target, the inventory item it is done with, and the player. */
export type PlayerAction<Action extends string = string> = BufferedAction<
  Action,
  PlayerActionTarget,
  ItemEntity,
  PlayerActionDoer
>;

/** actions.lua ACTIONS.<id>.fn and validfn, for the actions the PlayerController buffers. */
interface ActionFns {
  fn(act: PlayerAction): ActionResult;
  validfn?(act: PlayerAction): boolean;
  /** actions.lua Action({ extra_arrive_dist }), added to the arrive distance when the walk starts. */
  extra_arrive_dist?(act: PlayerAction): number;
  /** actions.lua Action({ customarrivecheck }), replacing the locomotor's arrive distance. */
  customarrivecheck?(act: PlayerAction): boolean;
}

/** act.doer: every player action is made with its doer. */
function playerDoer(act: PlayerAction): PlayerActionDoer {
  if (!act.doer) {
    throw new Error(`${act.action} has no doer`);
  }
  return act.doer;
}
/** The components actions.lua reaches on act.target. */
const components = (act: PlayerAction): ComponentActionEntity['components'] => act.target?.components ?? {};

/** actions.lua ValidToolWork. */
function validToolWork(act: PlayerAction, action: ToolAction): boolean {
  const workable = act.target?.components.workable;
  return (
    !!workable?.CanBeWorked() &&
    workable.GetWorkAction() === action &&
    !(act.doer && act.invobject?.components.equippable?.IsRestricted(act.doer))
  );
}

/** actions.lua DoToolWork: the workable is worked by the doer with the tool's effectiveness. */
function toolWork(action: ToolAction): ActionFns {
  return {
    fn: act =>
      validToolWork(act, action) && !!act.target && performToolWork(action, act.target, playerDoer(act), act.invobject),
    validfn: act => validToolWork(act, action),
  };
}

/** actions.lua PICK.validfn: the pickable can be picked; SCENE.pickable already required the pickable tag. */
function canPick(act: PlayerAction): boolean {
  const target = act.target;
  return (
    !!target &&
    !!components(act).pickable?.canbepicked &&
    target.hasTag('pickable') &&
    !target.hasTag('fire') &&
    !target.hasTag('intense')
  );
}

/** BufferedAction:GetActionPoint: the action's pos, else its target's position. */
function actionPoint(act: PlayerAction): Vector3 {
  const pos = act.pos;
  if (pos) {
    return new Vector3(pos.x, pos.y, pos.z);
  }
  if (!act.target) {
    throw new Error(`${act.action} has neither a point nor a target`);
  }
  return act.target.getPosition();
}

/** BufferedAction:Do after a successful fn: invobject:OnUsedAsItem → finiteuses:OnUsedAsItem(action). */
function onUsedAsItem(act: PlayerAction): void {
  act.invobject?.components.finiteuses.useForAction?.(act.action);
}

/** act.doer of a stroke, whose platform it moves. */
function rower(act: PlayerAction): PrefabInstance {
  const doer: unknown = act.doer;
  if (!(doer instanceof PrefabInstance)) {
    throw new Error(`${act.action} needs an entity to row`);
  }
  return doer;
}

/** actions.lua 1351-1375 row. The oar in the doer's hand is the action's invobject; crewmember is not ported. */
function row(act: PlayerAction): boolean {
  const oar = act.invobject?.components.oar;
  if (!oar) {
    return false;
  }
  const doer = rower(act);
  oar.Row(doer, actionPoint(act));
  // it's not actually doing work, but it can fall out of your hand when wet.
  doer.PushEvent('working', {});
  onUsedAsItem(act);
  return true;
}

/** actions.lua 85-97 CheckRowRange: a quarter of a unit past the doer, towards the point, there is no platform. */
function CheckRowRange(act: PlayerAction): boolean {
  const doer = rower(act);
  // Lua 86-88
  const doer_pos = doer.getPosition();
  const dir = actionPoint(act).sub(doer_pos).normalize();
  // Lua 90-96
  const test_pt = dir.multiplyScalar(doer.getPhysicsRadius(0) + dstUnitsToWorld(0.25)).add(doer_pos);
  return GetPlatformAtPoint(test_pt.x, test_pt.z) === undefined;
}

/** actions.lua ACTIONS.DEPLOY.fn, which DEPLOY_TILEARRIVE shares. */
function deploy(act: PlayerAction): boolean {
  const item = act.invobject,
    doer = playerDoer(act),
    map = doer.Map;
  const point = actionPoint(act);
  if (!item || !map || !item.components.deployable?.CanDeploy(point, map, doer)) {
    return false;
  }
  const inventory = doer.components.inventory;
  const origin = item.components.inventoryitem.slot?.address;
  const obj = inventory.RemoveItem(item);
  if (!obj) {
    return false;
  }
  let deployed = false;
  try {
    deployed = obj.components.deployable?.Deploy(point, doer, map, act.rotation) ?? false;
    return deployed;
  } finally {
    if (!deployed && !obj.isRemoved && (!origin || !inventory.receiveAt(origin, obj))) {
      inventory.GiveItem(obj);
    }
  }
}

// actions.lua:1594.
function callback_L1594C19(act: PlayerAction): boolean {
  const trap = components(act).trap;
  // Lua 1595–1597.
  if (trap && act.invobject) {
    const bait = playerDoer(act).components.inventory.RemoveItem(act.invobject);
    if (bait) {
      trap.SetBait(bait);
      return true;
    }
  }
  return false;
}

// actions.lua:1680.
function callback_L1680C24(act: PlayerAction): boolean {
  const trap = components(act).trap;
  // Lua 1681–1683.
  if (trap) {
    trap.Harvest(playerDoer(act));
    return true;
  }
  return false;
}

// actions.lua:2277, the trader, moontrader and furnituredecortaker branches of ACTIONS.GIVE.
function callback_L2277C19(act: PlayerAction): ActionResult {
  const item = act.invobject,
    trader = act.target?.components.trader;
  // Lua 2317-2318, after the trader branch. Use the actual giver and held inst.
  if (item && !trader && act.target?.components.moontrader) {
    const giver = playerDoer(act);
    if (!(giver instanceof PlayerInstance) || !hasPlayerInventory(giver)) {
      return false;
    }
    const [success, reason] = act.target.components.moontrader.AcceptOffering(giver, item);
    if (!success && reason) {
      const line = GetActionFailString(giver, 'GIVE', reason);
      if (line) {
        giver.components.talker?.Say(line);
      }
    }
    return success;
  }
  // Lua 2320-2326
  const furnituredecortaker = act.target?.components.furnituredecortaker;
  if (item && !trader && furnituredecortaker) {
    const giver = playerDoer(act);
    if (!(giver instanceof PrefabInstance)) {
      return false;
    }
    const [able, reason] = furnituredecortaker.AbleToAcceptDecor(item, giver);
    if (!able) {
      return { success: false, reason };
    }
    return furnituredecortaker.AcceptDecor(item, giver);
  }
  if (!item || !trader) {
    return false;
  }
  const giver = playerDoer(act);
  // Lua 2291: local count
  let count: number | undefined;
  // Lua 2293: act.target.components.trader:IsAcceptingStacks()
  if (trader.IsAcceptingStacks()) {
    // Lua 2294-2301: inventory:CanAcceptCount(act.invobject) or stackable.stacksize or 1
    count = trader.inst.components?.inventory?.CanAcceptCount?.(item) ?? item.components.stackable.stacksize;
    // Lua 2303-2304
    if (count <= 0) {
      return false;
    }
  }
  // Lua 2308-2310: an inability to accept fails GIVE. A refusal still completes the interaction.
  const able = trader.AbleToAccept(item, giver, count);
  if (!able.ok || !giver.components.inventory.CanAccessItem(item)) {
    return false;
  }
  // Lua 2313-2315
  trader.AcceptGift(giver, item, count);
  return true;
}

export const ACTION_FNS = {
  BUILD: {
    fn: act =>
      !!act.recipe &&
      (playerDoer(act).components.builder?.DoBuild(act.recipe, actionPoint(act), act.rotation, act.skin) ?? false),
  },
  BAIT: {
    validfn: act => !!act.invobject?.components.bait && components(act).trap?.AcceptingBait() === true,
    fn: callback_L1594C19,
  },
  CHECKTRAP: {
    validfn: act => components(act).trap?.IsSprung() === true,
    fn: callback_L1680C24,
  },
  GIVE: { fn: callback_L2277C19 },
  // The rider, quagmire and doer's fertilizable branches are not ported, nor CHEVO_fertilized.
  FERTILIZE: {
    fn: act => {
      const item = act.invobject,
        fertilizer = item?.components.fertilizer,
        target = act.target,
        { crop, grower, pickable } = components(act);
      if (!item || !fertilizer || !target) {
        return false;
      }
      let applied = false;
      if (crop && !(crop.IsReadyForHarvest() || target.hasTag('withered'))) {
        applied = crop.Fertilize(item, playerDoer(act)) === true;
      } else if (grower?.IsEmpty()) {
        applied = grower.Fertilize(item, playerDoer(act));
      } else if (pickable?.CanBeFertilized()) {
        applied = pickable.Fertilize(item, act.doer);
      }
      if (applied) {
        fertilizer.OnApplied(act.doer, target);
      }
      return applied;
    },
  },
  BATHBOMB: {
    fn: act => {
      const item = act.invobject,
        bathbombable = act.target?.components.bathbombable,
        bathbomb = item?.components.bathbomb;
      if (!item || !bathbomb || !bathbombable?.can_be_bathbombed) {
        return false;
      }
      bathbombable.OnBathBombed(item, act.doer);
      playerDoer(act).components.inventory.RemoveItem(item)?.remove();
      return true;
    },
  },
  // actions.lua 3338-3350; canselftarget is not ported.
  USEITEMON: {
    fn: act => {
      const { target } = act;
      const useabletargeteditem = act.invobject?.components.useabletargeteditem;
      if (target instanceof PrefabInstance && useabletargeteditem?.CanInteract()) {
        const [success, reason] = useabletargeteditem.StartUsingItem(target, act.doer);
        return { success, reason };
      }
      return false;
    },
  },
  // actions.lua 3357-3362
  STOPUSINGITEM: {
    fn: act => {
      const useabletargeteditem = act.invobject?.components.useabletargeteditem;
      if (useabletargeteditem === undefined) {
        return false;
      }
      useabletargeteditem.StopUsingItem();
      return true;
    },
  },
  // actions.lua 3133-3138
  CAST_POCKETWATCH: {
    fn: act => {
      const caster = act.doer;
      const pocketwatch = act.invobject?.components.pocketwatch;
      if (pocketwatch === undefined || !caster?.hasTag('pocketwatchcaster')) {
        return false;
      }
      const result = pocketwatch.CastSpell(
        caster as PlayerInstance,
        act.target,
        act.pos || act.target ? actionPoint(act) : undefined,
      );
      return typeof result === 'boolean' ? result : { success: false, reason: result.reason };
    },
  },
  // actions.lua: ACTIONS.TACKLE.fn
  TACKLE: {
    fn: act => (act.doer as PlayerInstance | undefined)?.components.tackler?.StartTackle() === true,
  },
  // actions.lua 5668-5676
  DISMANTLE_POCKETWATCH: {
    fn: act => {
      const { target } = act;
      const dismantler = act.invobject?.components.pocketwatch_dismantler;
      if (dismantler === undefined || !(target instanceof ItemEntity)) {
        return false;
      }
      const can_dismantle = dismantler.CanDismantle(target, playerDoer(act));
      if (can_dismantle === true) {
        dismantler.Dismantle(target, playerDoer(act) as unknown as PlayerInstance);
        return true;
      }
      return can_dismantle === false ? false : { success: false, reason: can_dismantle.reason };
    },
  },
  // The mounted branch is not ported: no doer has a mount.
  REPAIR: {
    fn: act => {
      const repairable = act.target?.components.repairable;
      if (repairable) {
        const inventory = act.doer?.components.inventory;
        const material = inventory?.IsHeavyLifting() ? inventory.GetEquippedItem('body') : act.invobject;
        return !!material?.components.repairer && repairable.Repair(act.doer, material);
      }
      const forgerepairable = act.target?.components.forgerepairable;
      const material = act.invobject;
      return (
        !!forgerepairable && !!material?.components.forgerepair && forgerepairable.Repair(playerDoer(act), material)
      );
    },
  },
  SHAVE: {
    fn: act => {
      const implement = act.invobject,
        doer = act.doer,
        shavee = act.target?.components ?? (doer instanceof PrefabInstance ? doer.components : undefined);
      if (!implement?.components.shaver || !doer || !shavee) {
        return false;
      }
      if (shavee.beard) {
        return shavee.beard.Shave(doer).ok;
      }
      return shavee.shaveable?.Shave(doer, implement).ok ?? false;
    },
  },
  // Only the occupier branch is ported; container stores go through the container panels.
  STORE: {
    fn: act => {
      const item = act.invobject,
        occupiable = act.target?.components.occupiable;
      if (!item?.components.occupier || !occupiable?.CanOccupy(item)) {
        return false;
      }
      // inventoryitem:RemoveFromOwner(): the same inst leaves the doer's inventory.
      return occupiable.Occupy(playerDoer(act).components.inventory.RemoveItem(item) ?? undefined);
    },
  },
  FEED: {
    fn: act => {
      const item = act.invobject,
        eater = act.target?.components.eater;
      return !!item && !!eater && eater.CanEat(item) && eater.Eat(item, act.doer);
    },
  },
  ADDFUEL: { fn: addFuel },
  COOK: { fn: cook },
  ADDWETFUEL: { fn: addFuel },
  DROP: {
    fn: act => {
      const item = act.invobject,
        inventory = playerDoer(act).components.inventory;
      if (
        !item ||
        !act.pos ||
        !inventory.CanAccessItem(item) ||
        item.components.equippable?.IsRestricted(playerDoer(act))
      ) {
        return false;
      }
      inventory.DropItem(item, true, undefined, act.pos);
      return !inventory.CanAccessItem(item);
    },
  },
  DEPLOY: {
    // actions.lua ExtraDeployDist: a doer on land reaches a target it cannot walk onto. The projectile and
    // void branches and inst.extra_deploy_distance have no ported user.
    extra_arrive_dist: act => {
      const map = playerDoer(act).Map,
        item = act.invobject,
        target = actionPoint(act);
      if (!map || !item || !map.isPassableAtPoint(playerDoer(act).position)) {
        return 0;
      }
      if (!map.isOceanTileAtPoint(target) || map.isPassableAtPoint(target)) {
        return 0;
      }
      return (item.hasTag('usedeployspacingasoffset') ? (item.components.deployable?.spacing ?? 0) : 0) + WORLD_SCALE;
    },
    fn: deploy,
  },
  DEPLOY_TILEARRIVE: { fn: deploy, customarrivecheck: checkTileWithinRange },
  // The ocean point (FILL_OCEAN) and the filledprefab source check are not ported: no ported fillable has either.
  FILL: {
    fn: act => {
      const target = act.target,
        item = act.invobject;
      const [source, filled] = target?.hasTag('watersource')
        ? [target, item]
        : item?.hasTag('watersource')
          ? [item, target]
          : [undefined, undefined];
      return !!source && !!filled?.components.fillable?.Fill(source);
    },
  },
  // actions.lua ExtraPourWaterDist.
  POUR_WATER: { fn: pourWater, extra_arrive_dist: () => 1.5 * WORLD_SCALE },
  POUR_WATER_GROUNDTILE: { fn: pourWater, customarrivecheck: checkTileWithinRange },
  // The winter_treestand branch (plantwintertreeseed) is not ported: no tree stand exists.
  PLANT: {
    fn: act => {
      const inventory = playerDoer(act).components.inventory;
      const grower = act.target?.components.grower;
      if (!act.invobject) {
        return false;
      }
      const seed = inventory.RemoveItem(act.invobject);
      if (!seed) {
        return false;
      }
      if (grower?.PlantItem(seed, act.doer)) {
        return true;
      }
      inventory.GiveItem(seed);
      return false;
    },
  },
  PLANTSOIL: {
    fn: act => {
      const inventory = playerDoer(act).components.inventory;
      const soil = act.target;
      if (!act.invobject || !(soil instanceof PrefabInstance) || !soil.hasTag('soil')) {
        return false;
      }
      const seed = inventory.RemoveItem(act.invobject);
      if (!seed) {
        return false;
      }
      if (seed.components.farmplantable?.Plant(soil, act.doer)) {
        return true;
      }
      inventory.GiveItem(seed);
      return false;
    },
  },
  CHOP: toolWork('CHOP'),
  MINE: toolWork('MINE'),
  HAMMER: toolWork('HAMMER'),
  DIG: toolWork('DIG'),
  NET: toolWork('NET'),
  PICK: {
    // Lua 1934-1946. Not ported: pickable:IsStuck, which only atrium_gate sets, and searchable.
    fn: act => {
      const pickable = components(act).pickable;
      if (!pickable) {
        return false;
      }
      pickable.Pick(playerDoer(act));
      return true;
    },
    validfn: canPick,
  },
  PICKUP: {
    fn: act => {
      const inst = act.target;
      if (!(inst instanceof ItemEntity)) {
        return false;
      }
      if (refusesHeavyLifting(inst, playerDoer(act))) {
        return { success: false, reason: 'NO_HEAVY_LIFTING' };
      }
      return performPickupAction(inst, playerDoer(act));
    },
    validfn: act => {
      const inst = act.target;
      return inst instanceof ItemEntity && canPickUp(inst);
    },
  },
  HARVEST: {
    // The harvestable, dryer, dryingrack and quagmire_tappable branches are not ported.
    fn: act => {
      const { crop, stewer, occupiable } = components(act);
      if (crop) {
        return crop.Harvest(playerDoer(act))?.[0] === true;
      }
      if (stewer) {
        return stewer.Harvest(playerDoer(act));
      }
      const item = occupiable?.Harvest();
      if (item === undefined) {
        return false;
      }
      playerDoer(act).components.inventory.GiveItem(item, actionPoint(act));
      return true;
    },
    validfn: act => {
      const { crop, stewer, occupiable } = components(act);
      if (crop) {
        return crop.IsReadyForHarvest() || act.target?.hasTag('withered') === true;
      }
      return stewer ? stewer.IsDone() && !act.target?.hasTag('burnt') : occupiable?.IsOccupied() === true;
    },
  },
  TAKEITEM: {
    fn: act => {
      const shelf = components(act).shelf,
        source = actionPoint(act);
      if (!shelf?.cantakeitem) {
        return false;
      }
      shelf.TakeItem({ GiveItem: (item: ItemEntity) => playerDoer(act).components.inventory.GiveItem(item, source) });
      return true;
    },
  },
  /** actions.lua ACTIVATE.fn: a smouldering or burning target is not activated; nil from DoActivate is success. */
  ACTIVATE: {
    fn: act => {
      const { activatable, burnable } = components(act);
      if (!activatable || burnable?.IsSmoldering() || burnable?.IsBurning()) {
        return false;
      }
      if (activatable.CanActivate(act.doer).success === false) {
        return false;
      }
      return activatable.DoActivate(act.doer).success !== false;
    },
  },
  // yotb_stager's sibling branches live in other actions; theme_music_fn's farming music is not ported.
  INTERACT_WITH: {
    fn: act => {
      const doer = playerDoer(act);
      if (components(act).farmplanttendable?.TendTo(doer)) {
        if (doer.components.talker !== undefined) {
          doer.sg?.addStateTag?.('idle'); // allow talker state to take over
          doer.components.talker.Say(GetString(doer, 'ANNOUNCE_TALK_TO_PLANTS')!);
        }
        return true;
      }
      return false;
    },
  },
  TURNON: {
    fn: act => {
      const machine = components(act).machine;
      if (!machine || machine.IsOn()) {
        return false;
      }
      machine.TurnOn();
      return true;
    },
  },
  TURNOFF: {
    fn: act => {
      const machine = components(act).machine;
      if (!machine?.IsOn()) {
        return false;
      }
      machine.TurnOff();
      return true;
    },
  },
  // Lua 4577-4600.
  DISMANTLE: {
    fn: act => {
      const { target } = act;
      const { portablestructure, burnable } = components(act);
      if (!target || !portablestructure || (burnable?.IsBurning() && !target.hasTag('campfire'))) {
        return false;
      }
      // Not ported (Lua 4582-4592): a container that is open, full or cooking, and a sleepingbag in use; no portable
      // structure with either is ported.
      // Lua 4594-4596
      if (target.candismantle && !target.candismantle(target, act.doer)) {
        return false;
      }
      // Lua 4598-4599
      portablestructure.Dismantle(act.doer);
      return true;
    },
  },
  // Lua 5866-5882.
  CHARGE_FROM: {
    fn: act => {
      const { target } = act;
      if (!target || components(act).battery === undefined) {
        return false;
      }
      // Lua 5871-5879: the item, else the doer itself.
      const batteryuser = act.invobject?.components.batteryuser ?? act.doer?.components.batteryuser;
      if (batteryuser === undefined) {
        return false;
      }
      const [success, reason] = batteryuser.ChargeFrom(target);
      return { success, reason };
    },
  },
  // Lua 5097-5117.
  OCEAN_TRAWLER_LOWER: {
    fn: act => {
      components(act).oceantrawler?.Lower();
      return true;
    },
  },
  OCEAN_TRAWLER_RAISE: {
    fn: act => {
      components(act).oceantrawler?.Raise();
      return true;
    },
  },
  OCEAN_TRAWLER_FIX: {
    fn: act => {
      const oceantrawler = components(act).oceantrawler;
      if (oceantrawler !== undefined) {
        const doer = playerDoer(act);
        doer.components.talker?.Say(GetDescription(doer, oceantrawler.inst, 'FIXED'));
        oceantrawler.Fix();
      }
      return true;
    },
  },
  RUMMAGE: { fn: act => !!act.target && performRummageAction(act.target, playerDoer(act)) },
  // ACTIONS.INCINERATE.fn: the target's incinerator burns what its container holds.
  // ACTIONS.CHANGEIN.fn. The groomer's branch is not ported.
  CHANGEIN: {
    fn: act => {
      const component = components(act).wardrobe;
      const doer = act.doer;
      if (component === undefined || !doer || !isWardrobeDoer(doer)) {
        return false;
      }
      // Lua 2800-2803
      const { success, reason } = component.CanBeginChanging(doer);
      if (!success) {
        return { success, reason };
      }
      // Lua 2805-2808. Not ported: CanEntitySeeTarget(act.doer, act.target)'s silent fail in the dark; its light query is
      // not ported.
      component.BeginChanging(doer);
      return true;
    },
  },
  INCINERATE: { fn: act => act.target?.components.incinerator?.Incinerate(playerDoer(act)) ?? false },
  LOOKAT: {
    // ACTIONS.LOOKAT.fn without closeinspector, which has no port.
    fn: act => {
      const doer = playerDoer(act),
        inspectable = (act.target ?? act.invobject)?.components.inspectable;
      const desc = inspectable?.GetDescription(doer);
      if (desc === undefined) {
        return false;
      }
      doer.components.talker?.Say(desc, undefined, inspectable?.noanim);
      return true;
    },
  },
  SLEEPIN: {
    // The bag is the inventory item slept on (a bedroll), else the target (a tent); sleepingbag:DoSleep(act.doer) hands
    // it to the doer's sleepingbaguser.
    fn: act => {
      const bag = act.invobject?.components.sleepingbag ?? components(act).sleepingbag,
        sleeper = playerDoer(act).components.sleepingbaguser;
      if (!bag || !sleeper) {
        return false;
      }
      bag.DoSleep(sleeper);
      return true;
    },
    validfn: act => {
      const bedroll = act.invobject?.components.sleepingbag;
      if (bedroll) {
        return !bedroll.InUse();
      }
      const { sleepingbag, finiteuses } = components(act);
      return (
        !!sleepingbag && !sleepingbag.InUse() && !act.target?.hasTag('burnt') && (finiteuses?.GetUses?.() ?? 1) > 0
      );
    },
  },
  /** actions.lua UNWRAP.fn: the target, or the inventory object, that can be unwrapped is opened by the doer. */
  UNWRAP: {
    fn: act => {
      const unwrappable = act.target?.components.unwrappable ?? act.invobject?.components.unwrappable;
      if (unwrappable === undefined || !unwrappable.canbeunwrapped) {
        return false;
      }
      unwrappable.Unwrap(playerDoer(act));
      return true;
    },
  },
  /** Lua 3226-3234: `ACTIONS.USEKLAUSSACKKEY.fn`. */
  USEKLAUSSACKKEY: {
    fn: act => {
      const { klaussacklock } = components(act);
      if (klaussacklock !== undefined) {
        const [able, reason] = klaussacklock.UseKey(act.invobject, playerDoer(act));
        return able ? true : { success: false, reason };
      }
      return false;
    },
  },
  /** actions.lua BUNDLE.fn: in the bundle state, the wrap starts the doer's bundling. */
  BUNDLE: {
    fn: act => {
      const target = act.invobject ?? act.target;
      const bundler = act.doer?.components.bundler;
      if (target !== undefined && bundler !== undefined && bundler.CanStartBundling()) {
        // Not ported (Lua 4334-4338): CanEntitySeeTarget(act.doer, act.doer)'s silent fail in the dark; its light query
        // is not ported.
        return bundler.StartBundling(target as ItemEntity) ?? false;
      }
      return false;
    },
  },
  /**
   * actions.lua WRAPBUNDLE.fn: the bundling container's button. A container with items finishes the bundling; an empty
   * one has the doer say ACTIONFAIL.WRAPBUNDLE.EMPTY.
   */
  WRAPBUNDLE: {
    fn: act => performWrapBundleAction(act.target, playerDoer(act)),
  },
  // In jumpin_pre, an active teleporter sends the doer into jumpin; anything else back to idle.
  JUMPIN: {
    fn: act => {
      const sg = act.doer?.sg;
      if (sg?.stateName !== 'jumpin_pre') {
        return false;
      }
      const target = act.target;
      if (target instanceof PrefabInstance && target.components.teleporter?.IsActive()) {
        sg.goToState!('jumpin', { teleporter: target });
        return true;
      }
      sg.goToState!('idle');
      return false;
    },
  },
  MIGRATE: {
    fn: act => components(act).worldmigrator?.Activate(playerDoer(act)) ?? false,
    validfn: act => !!act.target?.hasTag('migrator'),
  },
  ATTACK: {
    // The propattack, thrusting and helmsplitting branches are not ported; combat:DoAttack uses the equipped weapon.
    fn: act => {
      if (act.target) {
        playerDoer(act).components.combat?.DoAttack(act.target);
      }
      return true;
    },
    validfn: act => {
      const combat = playerDoer(act).components.combat,
        target = act.target;
      return (
        !!combat &&
        !!target &&
        !target.hasTag('stealth') &&
        (combat.CanTarget(target) ||
          combat.CanExtinguishTarget(target, act.invobject) ||
          combat.CanLightTarget(target, act.invobject))
      );
    },
  },
  /**
   * Lua 3934-3980. Not ported: the special_action_toss item in hand (Lua 3945-3951), which every TOSS here names as its
   * invobject, and the item mimic check (Lua 3963-3965).
   */
  TOSS: {
    fn: act => {
      // Lua 3935-3942
      const doer = playerDoer(act),
        doer_inventory = doer.components.inventory;
      // Lua 3944
      let projectile = act.invobject;
      // Lua 3953
      if (!projectile) {
        // Lua 3954
        return false;
      }
      // Lua 3957-3961. Not ported: ShouldPreventUnequipping; no ported equippable prevents it.
      if (!projectile.components.complexprojectile || projectile.components.equippable?.IsRestricted(doer)) {
        return false;
      }
      // Lua 3967
      projectile = doer_inventory.DropItem(projectile, false);
      // Lua 3968
      if (!projectile?.components.complexprojectile) {
        return false;
      }
      // Lua 3969
      let pos: Vector3;
      // Lua 3970
      if (act.target) {
        // Lua 3971
        pos = act.target.getPosition();
        // Lua 3972
        projectile.components.complexprojectile.targetoffset = new Vector3(0, dstUnitsToWorld(1.5), 0);
      } else {
        // Lua 3974
        pos = actionPoint(act);
      }
      // Lua 3977
      projectile.components.complexprojectile.Launch(pos, doer as PlayerActionDoer & ComplexProjectileAttacker);
      // Lua 3979
      return true;
    },
  },
  CASTSPELL: {
    // spellcaster:CanCast, then CastSpell at the action point; the item mimic and crushitemcast checks are not ported.
    fn: act => {
      // A cast from the inventory has neither a point nor a target: GetActionPoint() is nil.
      const spellcaster = act.invobject?.components.spellcaster,
        point = act.pos || act.target ? actionPoint(act) : undefined;
      if (!spellcaster?.CanCast(playerDoer(act), act.target, point)) {
        return false;
      }
      spellcaster.CastSpell(act.target, point, playerDoer(act));
      return true;
    },
    validfn: act => !act.target?.hasTag('nomagic'),
  },
  LIGHT: {
    fn: act => !!act.invobject && !!act.target && performLightAction(act.invobject, act.target, playerDoer(act)),
  },
  FISH: {
    fn: act => {
      if (act.target) {
        act.invobject?.components.fishingrod?.StartFishing(act.target, playerDoer(act));
      }
      return true;
    },
  },
  REEL: {
    fn: act => {
      const rod = act.invobject?.components.fishingrod;
      if (rod?.IsFishing()) {
        if (rod.HasHookedFish()) {
          rod.Reel();
        } else if (rod.FishIsBiting()) {
          rod.Hook();
        } else {
          rod.StopFishing();
        }
      }
      return true;
    },
  },
  TERRAFORM: {
    fn: act => act.invobject?.components.terraformer?.Terraform(actionPoint(act), playerDoer(act)) ?? false,
  },
  ROW: { fn: row, customarrivecheck: CheckRowRange },
  ROW_FAIL: {
    // Lua 1335-1349: it succeeds, as only a success wears the oar down.
    fn: act => {
      const doer = rower(act);
      const oar = act.invobject?.components.oar;
      if (!oar) {
        return false;
      }
      const fail_string_id = oar.RowFail(doer);
      const line = GetActionFailString(doer, 'ROW_FAIL', fail_string_id);
      if (line !== undefined) {
        playerDoer(act).components.talker?.Say(line);
      }
      // it's not actually doing work, but it can fall out of your hand when wet.
      doer.PushEvent('working', {});
      onUsedAsItem(act);
      return true;
    },
  },
  TILL: {
    fn: act => act.invobject?.components.farmtiller?.Till(actionPoint(act), playerDoer(act)) ?? false,
  },
  // The invobject's blinkstaff:Blink; otherwise TryToSoulhop: in portal_jumpin_pre the doer's TryToPortalHop spends
  // its souls and the stategraph enters portal_jumpin. The item mimic check is not ported.
  BLINK: {
    fn: act => {
      const blinkstaff = act.invobject?.components.blinkstaff;
      const doer = playerDoer(act);
      if (act.invobject) {
        return !!blinkstaff && isBlinkCaster(doer) && blinkstaff.Blink(actionPoint(act), doer);
      }
      return act.doer?.sg?.beginPortalJump?.(actionPoint(act)) ?? false;
    },
    validfn: act => !!act.invobject || (!!act.doer?.CanSoulhop?.() && !!act.doer.CanBlinkTo?.(actionPoint(act))),
  },
  BLINK_MAP: {
    fn: act => act.doer?.sg?.beginPortalJump?.(actionPoint(act), true) ?? false,
    validfn: act => !!act.doer?.CanSoulhop?.() && !!act.doer.CanBlinkFromWithMap?.(actionPoint(act)),
  },
  /**
   * actions.lua HEAL: the target, or the doer itself, alive and not a ghost, healed by the item. The maxhealer branch
   * and extra_arrive_dist ExtraHealRange (a target whose physics radius exceeds its body) are not ported.
   */
  HEAL: {
    fn: act => {
      const target = act.target ?? playerDoer(act),
        health = target.components.health,
        healer = act.invobject?.components.healer;
      if (health === undefined || health.IsDead() || target.hasTag('playerghost') || healer === undefined) {
        return false;
      }
      return healer.Heal(target, playerDoer(act))[0];
    },
  },
  /** actions.lua 5622-5628: the mutator in hand on a spider of another kind; the same kind fails as SAMETYPE. */
  MUTATE_SPIDER: {
    fn: act => {
      const target = act.target as (MutatedSpider<ReturnType<typeof playerDoer>> & PlayerAction['target']) | undefined,
        spidermutator = act.invobject?.components.spidermutator;
      if (!target || !spidermutator) {
        return false;
      }
      if (spidermutator.CanMutate(target)) {
        spidermutator.Mutate(target, false, playerDoer(act));
        return true;
      } else {
        // return false, "SAMETYPE": the doer announces the action's failure string.
        const doer = playerDoer(act),
          line = GetActionFailString(doer, 'MUTATE_SPIDER', 'SAMETYPE');
        if (line) {
          doer.components.talker?.Say(line);
        }
        return false;
      }
    },
  },
  // The souleater and oceanfishable branches are not ported.
  EAT: {
    fn: act => {
      const obj = act.target ?? act.invobject,
        eater = act.doer?.components.eater;
      return !!obj?.components.edible && !!eater && eater.Eat(obj, act.doer);
    },
  },
  PLAY: {
    fn: act => {
      const instrument = act.invobject?.components.instrument;
      if (!instrument?.Play(act.doer)) {
        return false;
      }
      onUsedAsItem(act);
      return true;
    },
  },
  // actions.lua 3247-3270. Not ported (Lua 3250-3251, 3254-3269): scrapbookable, maprecorder, mapspotrevealer and
  // recipescanner.
  TEACH: {
    fn: act => {
      // Lua 3249
      const target = act.target ?? act.doer;
      const teacher = act.invobject?.components.teacher;
      // Lua 3252-3253
      if (teacher !== undefined && target instanceof PrefabInstance) {
        const [success, reason] = teacher.Teach(target);
        return { success, reason };
      }
      return false;
    },
  },
  // The simplebook branch is not ported.
  READ: {
    fn: act => {
      const targ = act.target ?? act.invobject,
        reader = act.doer?.components.reader;
      return !!targ?.components.book && !!reader && (reader.Read(targ)?.[0] ?? false);
    },
  },
  // actions.lua 4082-4088
  ATTUNE: {
    fn: act => {
      const doer = act.doer,
        attunable = act.target instanceof PrefabInstance ? act.target.components.attunable : undefined;
      if (!(doer instanceof PlayerInstance) || !attunable) {
        return false;
      }
      const [success, reason] = attunable.LinkToPlayer(doer);
      if (!success && reason) {
        const line = GetActionFailString(doer, 'ATTUNE', reason);
        if (line) {
          doer.components.talker?.Say(line);
        }
      }
      return success;
    },
  },
  // actions.lua 4098-4110
  REMOTERESURRECT: {
    fn: act => {
      const doer = act.doer;
      if (!(doer instanceof PlayerInstance) || !doer.components.attuner || !doer.hasTag('playerghost')) {
        return false;
      }
      const target =
        doer.components.attuner.GetAttunedTarget('remoteresurrector') ??
        doer.components.attuner.GetAttunedTarget('gravestoneresurrector');
      if (target === undefined) {
        return false;
      }
      doer.PushEvent('respawnfromghost', { source: target });
      return true;
    },
  },
  HAUNT: {
    fn: act => {
      const target = act.target,
        hauntable = components(act).hauntable;
      if (
        !target ||
        !hauntable ||
        target.components.inventoryitem?.owner ||
        target.hasTag('haunted') ||
        target.hasTag('catchable') ||
        target.hasTag('INLIMBO')
      ) {
        return false;
      }
      playerDoer(act).PushEvent('haunt', { target });
      hauntable.DoHaunt(playerDoer(act));
      return true;
    },
    validfn: act => !components(act).hauntable?.IsHaunted(),
  },
} satisfies Readonly<Record<string, ActionFns>>;

/** The actions.lua actions whose fn is ported, which the player's controller can buffer. */
export type PlayerActionId = keyof typeof ACTION_FNS;

/** actions.lua CheckTileWithinRange: anywhere on the target's tile. */
function checkTileWithinRange(act: PlayerAction): boolean {
  const center = snapToTileCenter(actionPoint(act)),
    doer = playerDoer(act).position;
  return Math.abs(center.x - doer.x) <= TILE_SIZE / 2 && Math.abs(center.z - doer.z) <= TILE_SIZE / 2;
}

/**
 * actions.lua POUR_WATER: an empty can fails (its OUT_OF_WATER reason is not announced); otherwise the water spreads
 * around the target, or the point. The item mimic check is not ported.
 */
function pourWater(act: PlayerAction): boolean {
  const item = act.invobject,
    wateryprotection = item?.components.wateryprotection;
  if (!item || item.isRemoved || !wateryprotection) {
    return false;
  }
  if (item.components.finiteuses.GetUses() <= 0) {
    return false;
  }
  if (act.target && !act.target.isRemoved) {
    wateryprotection.SpreadProtection(act.target);
  } else {
    wateryprotection.SpreadProtectionAtPoint(actionPoint(act));
  }
  return true;
}

/**
 * actions.lua COOK. On a cooker one ingredient leaves the doer's inventory for the cooker's position; a refused or
 * uncooked ingredient comes back, and the product is given from that position. On a stewer it starts the pot, as the
 * cook pot panel's button does. The branch for a cookable target cooked with a held cooker (such as the lighter) is not
 * ported: no held cooker is.
 */
function cook(act: PlayerAction): boolean {
  const target = act.target;
  const cooker = target?.components.cooker;
  if (!cooker) {
    return target?.components.stewer ? performCookAction(target, playerDoer(act)) : false;
  }
  const source = act.invobject;
  if (!source) {
    return false;
  }
  const doer = playerDoer(act);
  const cook_pos = target.getPosition();
  const inventory = doer.components.inventory;
  const ingredient = inventory.RemoveItem(source);
  if (!ingredient) {
    return false;
  }
  // V2C: position usually matters for listeners of the "killed" event.
  ingredient.setPosition(cook_pos.x, cook_pos.y, cook_pos.z);

  if (!cooker.CanCook(ingredient, doer)) {
    inventory.GiveItem(ingredient, cook_pos);
    return false;
  }
  if (ingredient.components.health) {
    // NOTES(JBK): cooking something alive.
    doer.PushEvent('murdered', { victim: ingredient, stackmult: 1 });
    if (ingredient.components.combat) {
      doer.PushEvent('killed', { victim: ingredient });
    }
  }
  const product = cooker.CookItem(ingredient, doer);
  if (product instanceof ItemEntity) {
    inventory.GiveItem(product, cook_pos);
    return true;
  } else if (!ingredient.isRemoved) {
    inventory.GiveItem(ingredient, cook_pos);
  }
  return false;
}

/** actions.lua ADDFUEL: detach one live item; return rejected fuel to the active stack or inventory. */
function addFuel(act: PlayerAction): boolean {
  const source = act.invobject;
  if (!source) {
    return false;
  }
  const inventory = playerDoer(act).components.inventory;
  const fuel = inventory.RemoveItem(source);
  if (!fuel) {
    return false;
  }
  if (act.target?.components.fueled?.TakeFuelItem(fuel, act.doer)) {
    return true;
  }
  const held = source.components.inventoryitem.slot;
  if (fuel === source || inventory.GetActiveItem() !== source || !held || !inventory.receiveAt(held.address, fuel)) {
    inventory.GiveItem(fuel);
  }
  return false;
}

export function hasActionFn(action: string): action is PlayerActionId {
  return Object.hasOwn(ACTION_FNS, action);
}

function actionFns(action: string): ActionFns | undefined {
  return hasActionFn(action) ? ACTION_FNS[action] : undefined;
}

/** locomotor.lua: action.extra_arrive_dist(doer, dest, bufferedaction). */
/** locomotor.lua OnUpdate: action.customarrivecheck(doer, dest, bufferedaction), when the action has one. */
export function customArriveCheck(act: PlayerAction): (() => boolean) | undefined {
  const check = actionFns(act.action)?.customarrivecheck;
  return check && (() => check(act));
}

export function extraArriveDist(act: PlayerAction): number {
  return actionFns(act.action)?.extra_arrive_dist?.(act) ?? 0;
}

/**
 * bufferedaction.lua BufferedAction(doer, target, action, invobject): Do runs ACTIONS[action].fn, and IsValid
 * requires the invobject and target to be valid, then the caller's validfn and the action's validfn.
 */
export function createBufferedAction<Action extends string>(
  action: Action,
  objects: {
    readonly doer: PlayerActionDoer;
    readonly pos?: { readonly x: number; readonly y: number; readonly z: number };
    readonly target?: PlayerActionTarget;
    readonly invobject?: ItemEntity;
    readonly recipe?: string;
    readonly rotation?: number;
    readonly skin?: string;
    readonly distance?: number;
  },
  validfn: () => boolean = () => true,
): PlayerAction<Action> {
  const fns = actionFns(action);
  if (!fns && action !== 'WALKTO') {
    throw new Error(`No actions.lua fn ported for ${action}`);
  }
  const buffered: PlayerAction<Action> = new BufferedAction(
    action,
    () => fns?.fn(buffered) ?? false,
    () =>
      !objects.doer.isRemoved &&
      !objects.invobject?.isRemoved &&
      !objects.target?.isRemoved &&
      validfn() &&
      (fns?.validfn?.(buffered) ?? true),
    objects,
  );
  return buffered;
}
