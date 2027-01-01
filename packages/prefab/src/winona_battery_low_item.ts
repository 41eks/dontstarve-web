import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type * as THREE from 'three';
import { Deployable, type Deployer } from '../../componets/src/deployable';
import { Hauntable } from '../../componets/src/hauntable';
import { AllPlayers } from './AllPlayers';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { WINONA_BATTERY_LOW_CONFIG } from './generated/winona_battery_low.schema';
import { WINONA_BATTERY_LOW_ITEM_CONFIG as CONFIG } from './generated/winona_battery_low_item.schema';
import type * as Lua from './generated/winona_battery_low_item.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabInstance } from './prefabInstance';
import { PlaySound } from './sound';
import {
  AdjustLevelsByPriority,
  CalcFuelMultiplier,
  CanAddFuelItem,
  OnAddFuelAdjustLevels,
  OnDeploy,
  type WinonaBatteryLowItem,
} from './winona_battery_low';

export const WINONA_BATTERY_LOW_ITEM_ID = CONFIG.prefab;

/** prefabs/winona_battery_low.lua 1035-1041: `local function CLIENT_PlayFuelSound`. */
const CLIENT_PlayFuelSound: Lua.CLIENT_PlayFuelSound = inst => {
  // Lua 1036-1037: entity:GetParent() of a held item is its owner.
  const parent = inst.components.inventoryitem.owner as unknown as PrefabInstance | null;
  const player = AllPlayers[0];
  // Lua 1038-1039: TheFocalPoint's sounds are heard without a place. A player's own inventory is always open.
  if (parent && player && (parent === player || parent.components.container?.IsOpenedBy(player))) {
    PlaySound('dontstarve/common/together/battery/up');
  }
};

/** Lua 1043-1053: `local function SERVER_PlayFuelSound`. */
const SERVER_PlayFuelSound: Lua.SERVER_PlayFuelSound = inst => {
  if (!inst.components.inventoryitem.IsHeld()) {
    inst.SoundEmitter!.PlaySound('dontstarve/common/together/battery/up');
  } else {
    // Lua 1047-1051: playfuelsound:push() is for the clients, which there are none of.
    CLIENT_PlayFuelSound(inst);
  }
};

/** Lua 1055-1058: `local function Item_OnSave`. */
const Item_OnSave: Lua.Item_OnSave = (inst, data) => {
  const saved = {
    ...(inst._nightmare_level > 0 ? { nightmare: inst._nightmare_level } : {}),
    ...(inst._horror_level > 0 ? { horror: inst._horror_level } : {}),
  };
  if (Object.keys(saved).length > 0) {
    data.winonaBatteryLow = saved;
  }
};

/** Lua 1060-1067: `local function Item_OnLoad`. */
const Item_OnLoad: Lua.Item_OnLoad = (inst, data) => {
  if (data) {
    inst._nightmare_level = data.winonaBatteryLow?.nightmare ?? 0;
    inst._horror_level = data.winonaBatteryLow?.horror ?? 0;
    inst._chemical_level = inst.components.fueled!.currentfuel;
    AdjustLevelsByPriority(inst, '_horror_level', '_nightmare_level', '_chemical_level');
  }
};

/** The tags, deployable and fuel of Lua 1084-1127. The art and inventoryitem are the catalog's. */
export function configureWinonaBatteryLowItemEntity(entity: ItemEntity): void {
  const inst = entity as WinonaBatteryLowItem;
  if (inst.components.deployable) {
    return;
  }
  // Lua 1084; `deployable` is the component's own tag.
  for (const tag of [...CONFIG.tags, 'deployable']) {
    inst.addTag(tag);
  }
  // Lua 1074: ChangeToItem plays the collapse on it.
  inst.AddSoundEmitter();
  // Lua 1101-1104. Its placer is WINONA_BATTERY_LOW_PLACER.
  const deployable = addComponent(
    inst,
    'deployable',
    Deployable,
    (pt: THREE.Vector3, deployer: Deployer) => OnDeploy(inst, pt, deployer as unknown as PrefabInstance),
    // DEPLOYSPACING_RADIUS[DEPLOYSPACING.PLACER_DEFAULT], half of which is the generator's SetDeploySmartRadius.
    { mode: 'DEFAULT', spacing: dstUnitsToWorld(WINONA_BATTERY_LOW_CONFIG.deployRadius * 2) },
  );
  deployable.restrictedtag = CONFIG.deployable.restrictedtag;

  // Lua 1106-1114
  const fueled = inst.AddFueled();
  fueled.SetCanTakeFuelItemFn((_, item, doer) => CanAddFuelItem(inst, item, doer as PrefabInstance | undefined));
  fueled.InitializeFuelLevel(WINONA_BATTERY_LOW_CONFIG.fueled.maxFuel);
  fueled.SetMultiplierFn((_, item) => CalcFuelMultiplier(inst, item));
  fueled.SetTakeFuelItemFn((_, item, fuelvalue, doer) =>
    OnAddFuelAdjustLevels(inst, item, fuelvalue, doer as PrefabInstance | undefined),
  );
  fueled.SetTakeFuelFn(() => SERVER_PlayFuelSound(inst));
  fueled.fueltype = WINONA_BATTERY_LOW_CONFIG.fueled.fueltype;
  fueled.secondaryfueltype = WINONA_BATTERY_LOW_CONFIG.fueled.secondaryfueltype;
  fueled.accepting = true;

  // Lua 1122-1127
  inst._chemical_level = fueled.currentfuel;
  inst._nightmare_level = 0;
  inst._horror_level = 0;
  inst.OnSave = (_, data) => Item_OnSave(inst, data);
  inst.OnLoad = (_, data) => Item_OnLoad(inst, data, undefined);
}

/** prefabs/winona_battery_low.lua 1069-1130: `local function itemfn`. */
export function winonaBatteryLowItemPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => {
      const inst = world.newItem(CONFIG.prefab);
      const clip = CONFIG.clips[CONFIG.idle].name;
      // Lua 1079-1081
      inst.sprite.resetPresentation({ name: clip, held: !CONFIG.loop, billboard: true });
      inst.AnimState.SetBank(CONFIG.bank);
      inst.AnimState.SetBuild(CONFIG.build);
      inst.AnimState.PlayAnimation(clip, CONFIG.loop);
      // Lua 1077, 1086: MakeInventoryPhysics and MakeInventoryFloatable
      bindItemWorld(inst, world, { floater: CONFIG.floater, effects: [] });
      configureWinonaBatteryLowItemEntity(inst);
      return inst;
    },
    assets: GROUND_ITEM_DEFINITIONS[CONFIG.prefab],
    onSpawned(inst) {
      world.configureItem(inst);
      // Lua 1116-1117
      addComponent(inst, 'hauntable', Hauntable).SetHauntValue(CONFIG.hauntValue);
      // Lua 1119-1120
      bindBurnableItem(inst);
    },
  };
}
