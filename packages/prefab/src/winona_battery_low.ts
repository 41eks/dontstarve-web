import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { CircuitNode } from '../../componets/src/circuitnode';
import { DeployHelper } from '../../componets/src/deployhelper';
import { Fueled } from '../../componets/src/fueled';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { Workable } from '../../componets/src/workable';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { AllPlayers } from './AllPlayers';
import { buildingPlacer, buildingPrefab, SaveBuilding } from './building';
import type { BuildingPlacerSpec } from './buildingPlacer';
import { addComponent, removeComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { WINONA_BATTERY_LOW_CONFIG as CONFIG } from './generated/winona_battery_low.schema';
import type * as Lua from './generated/winona_battery_low.schema';
import { WINONA_SPOTLIGHT_CONFIG } from './generated/winona_spotlight.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEventPath } from './sound';
import type { SoundEmitter } from './soundEmitter';
import { SpawnPrefab } from './SpawnPrefab';
import {
  DefaultBurntStructureFn,
  MakeHauntableWork,
  MakeMediumBurnable,
  MakeMediumPropagator,
} from './standardcomponents';
import { TheWorld } from './TheWorld';
import { GetPlatformAtPoint } from './walkablePlatformMap';
import type { PrefabWorldContext } from './worldContext';

/** Ported from prefabs/winona_battery_low.lua: Winona's Generator. Its folded item is not ported. */
export const WINONA_BATTERY_LOW_ID = CONFIG.prefab;
/** OnEnableHelper's CreateEntity(), which has no prefab name of its own. */
export const WINONA_BATTERY_LOW_HELPER_ID = 'winona_battery_low_helper';
export const WINONA_BATTERY_LOW_FUEL_MAX = CONFIG.fueled.maxFuel;

const { clips: CLIPS, build: BUILD } = CONFIG;
const RING = WINONA_SPOTLIGHT_CONFIG.batteryRing;
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(CLIPS).map(({ name, frames }) => [name, Math.round(frames / CONFIG.clipSeconds[name])]),
);
const declaration = definitions.animatedBuildings[WINONA_BATTERY_LOW_ID];

/** What its circuit powers: Winona's spotlight, whose AddBatteryPower DoAddBatteryPower calls. */
interface PoweredInst extends PrefabInstance {
  AddBatteryPower(power: number): void;
}

/** What OnSave adds to the building record. Its fuel is fueled.lua's. */
export interface WinonaBatteryLowSave {
  nightmare?: number;
  horror?: number;
  noidledrain?: true;
  efficiency?: number;
  engineerid?: string;
}

/** The fuel by type that the generator and its folded item both keep (Lua 492-496, 1087-1089). */
export interface FuelLevelsInst {
  _chemical_level: number;
  _nightmare_level: number;
  _horror_level: number;
  readonly components: { readonly fueled?: Fueled };
}

/** The folded generator: an item that keeps its fuel by type. */
export type WinonaBatteryLowItem = ItemEntity & FuelLevelsInst;

/** prefabs/winona_battery_low.lua `inst`. */
export class WinonaBatteryLowInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    deployhelper: DeployHelper<WinonaBatteryLowInstance>;
    inspectable: Inspectable;
    /** Gone once burnt. */
    fueled?: Fueled<WinonaBatteryLowInstance>;
    lootdropper: LootDropper;
    workable: Workable<WinonaBatteryLowInstance>;
    circuitnode: CircuitNode<WinonaBatteryLowInstance>;
  };
  declare SoundEmitter: SoundEmitter;
  _noidledrain = false;
  _efficiency = 0;
  _engineerid?: string;
  _chemical_level = 0;
  _nightmare_level = 0;
  _horror_level = 0;
  _batterytask?: EntityTask;
  _circuittask?: EntityTask;
  _inittask?: EntityTask;
  helper?: BatteryHelperInstance;
  /** RemoveEventCallback("animover", OnHitAnimOver) and OnBuilt3. */
  stopHitAnimOver?: () => void;
  stopBuilt3?: () => void;
}

/** OnEnableHelper's helper, which the placer that asked for it tints. */
export class BatteryHelperInstance extends PrefabInstance {
  placerinst?: PrefabInstance;
}

//--------------------------------------------------------------------------

const NUM_LEVELS = CONFIG.fueled.sections;
/** tuning.lua 7261-7266: SKILLS.WINONA.BATTERY_EFFICIENCY_RATE_MULT. */
const BATTERY_EFFICIENCY_RATE_MULT: readonly (number | undefined)[] = [
  undefined,
  1 / (1 + 0.25),
  1 / (1 + 0.5),
  1 / (1 + 1.0),
];

/** Lua 29-33: `local function CalcFuelRateRescale`. */
const CalcFuelRateRescale: Lua.CalcFuelRateRescale = inst =>
  inst._horror_level > 0 || inst._nightmare_level > 0 ? CONFIG.fueled.shadowRateMult : CONFIG.fueled.rateMult;

/** Lua 35-37: `local function CalcEfficiencyMult`. */
const CalcEfficiencyMult: Lua.CalcEfficiencyMult = (inst, override) =>
  BATTERY_EFFICIENCY_RATE_MULT[override ?? inst._efficiency] ?? 1;

/** Lua 39-46: `local function ApplyEfficiencyBonus`. */
const ApplyEfficiencyBonus: Lua.ApplyEfficiencyBonus = inst => {
  const mult = CalcEfficiencyMult(inst, undefined);
  const { rate_modifiers } = inst.components.fueled!;
  if (mult !== 1) {
    rate_modifiers.SetModifier(inst, mult, 'efficiency');
  } else {
    rate_modifiers.RemoveModifier(inst, 'efficiency');
  }
};

/** Lua 48-64: `local function IsEngineerOnline`. TheNet's client table is AllPlayers in the one simulation. */
const IsEngineerOnline: Lua.IsEngineerOnline = inst =>
  inst._engineerid !== undefined &&
  AllPlayers.some(v => (v as { userid?: string }).userid === inst._engineerid && v.prefab === 'winona');

/** Lua 66-84: `local function ConfigureSkillTreeUpgrades`. */
const ConfigureSkillTreeUpgrades: Lua.ConfigureSkillTreeUpgrades = (inst, builder) => {
  // Lua 67-69
  const skilltreeupdater = builder?.components.skilltreeupdater;
  const noidledrain = skilltreeupdater?.IsActivated('winona_battery_idledrain') ?? false;
  // Lua 71-75
  const efficiency = skilltreeupdater
    ? skilltreeupdater.IsActivated('winona_battery_efficiency_3')
      ? 3
      : skilltreeupdater.IsActivated('winona_battery_efficiency_2')
        ? 2
        : skilltreeupdater.IsActivated('winona_battery_efficiency_1')
          ? 1
          : 0
    : 0;
  // Lua 77-83
  const dirty = inst._noidledrain !== noidledrain || inst._efficiency !== efficiency;
  inst._noidledrain = noidledrain;
  inst._efficiency = efficiency;
  inst._engineerid = builder?.hasTag('handyperson') ? (builder as { userid?: string }).userid : undefined;
  return dirty;
};

//--------------------------------------------------------------------------

/** Lua 88. */
const PERIOD = 0.5;

/** Lua 90-92: `local function DoAddBatteryPower`. */
const DoAddBatteryPower: Lua.DoAddBatteryPower = (_inst, node) => {
  (node as PoweredInst).AddBatteryPower(PERIOD + (Math.floor(Math.random() * 5) + 2) * FRAMES);
};

/** Lua 94-96: `local function OnBatteryTask`. */
const OnBatteryTask: Lua.OnBatteryTask = inst => {
  inst.components.circuitnode.ForEachNode(DoAddBatteryPower);
};

/** Lua 98-102: `local function StartBattery`. */
const StartBattery: Lua.StartBattery = inst => {
  if (inst._batterytask === undefined) {
    inst._batterytask = inst.DoPeriodicTask(PERIOD, OnBatteryTask, 0);
  }
};

/** Lua 104-109: `local function StopBattery`. */
const StopBattery: Lua.StopBattery = inst => {
  if (inst._batterytask !== undefined) {
    inst._batterytask.Cancel();
    inst._batterytask = undefined;
  }
};

/** Lua 111-143: `local function UpdateCircuitPower`. */
const UpdateCircuitPower: Lua.UpdateCircuitPower = inst => {
  // Lua 112-115
  if (inst._circuittask) {
    inst._circuittask.Cancel();
    inst._circuittask = undefined;
  }
  // Lua 116
  const { fueled } = inst.components;
  if (fueled !== undefined) {
    if (fueled.consuming) {
      // Lua 118-137
      let total_load = 0;
      inst.components.circuitnode.ForEachNode((_inst, node) => {
        let _load = 1;
        const { powerload } = node.components;
        if (powerload) {
          if (inst._noidledrain && powerload.IsIdle()) {
            return;
          }
          _load = powerload.GetLoad();
          if (_load <= 0) {
            return;
          }
        }
        let batteries = 0;
        node.components.circuitnode!.ForEachNode((_node, battery) => {
          if (battery.components.fueled?.consuming) {
            batteries = batteries + 1;
          }
        });
        total_load = total_load + _load / batteries;
      });
      // Lua 138
      fueled.rate = inst._noidledrain ? total_load : Math.max(total_load, CONFIG.fueled.minLoad);
    } else {
      // Lua 140
      fueled.rate = 0;
    }
  }
};

/** Lua 145-149: `local function OnCircuitChanged`. */
const OnCircuitChanged: Lua.OnCircuitChanged = inst => {
  if (inst._circuittask === undefined) {
    inst._circuittask = inst.DoTaskInTime(0, UpdateCircuitPower);
  }
};

/** Lua 151-153: `local function NotifyCircuitChanged`. */
const NotifyCircuitChanged: Lua.NotifyCircuitChanged = (_inst, node) => {
  node.PushEvent('engineeringcircuitchanged');
};

/** Lua 155-159: `local function BroadcastCircuitChanged`. */
const BroadcastCircuitChanged: Lua.BroadcastCircuitChanged = inst => {
  //Notify other connected nodes, so that they can notify their connected batteries
  inst.components.circuitnode.ForEachNode(NotifyCircuitChanged);
  UpdateCircuitPower(inst);
};

/** Lua 161-166: `local function OnConnectCircuit`. */
const OnConnectCircuit: Lua.OnConnectCircuit = inst => {
  if (inst.components.fueled?.consuming) {
    StartBattery(inst);
  }
  OnCircuitChanged(inst);
};

/** Lua 168-173: `local function OnDisconnectCircuit`. */
const OnDisconnectCircuit: Lua.OnDisconnectCircuit = inst => {
  if (!inst.components.circuitnode.IsConnected()) {
    StopBattery(inst);
  }
  OnCircuitChanged(inst);
};

//--------------------------------------------------------------------------

// Not ported (Lua 177-241): the battery component's callbacks, which charge WX-78 and nothing ported.
// /** Lua 177-198: `local function CalcActualFuel`. */
// export function CalcActualFuel(
//   inst: WinonaBatteryLowInstance,
//   user: PrefabInstance | undefined,
// ): CalcActualFuelTypeUnknown {
//   void [inst, user];
//   if (
//     // Lua 178: inst.components.fueled
//     inst.components.fueled !== undefined
//   ) {
//     // Lua 179: local efficiency_mult
//     let efficiency_mult: number | undefined;
//     void [efficiency_mult];
//     if (
//       // Lua 180: not (user and user:HasTag("handyperson")) and IsEngineerOnline(inst)
//       !(user && user.hasTag('handyperson')) &&
//       // JS draft: IsEngineerOnline(inst)
//       TODO<boolean>(180)
//     ) {
//       // Lua 181: efficiency_mult = CalcEfficiencyMult(inst)
//       // JS draft: efficiency_mult = CalcEfficiencyMult(inst);
//       efficiency_mult = TODO<number>(181);
//     } else {
//       // Lua 183: local skilltreeupdater = user and user.components.skilltreeupdater or nil
//       // JS draft: let skilltreeupdater = (user ? user.components.skilltreeupdater : undefined);
//       let skilltreeupdater = TODO<unknown>(183);
//       void [skilltreeupdater];
//       // Lua 184-188: local efficiency = skilltreeupdater and
//       //   (	(skilltreeupdater:IsActivated("winona_battery_efficiency_3") and 3) or
//       //   (skilltreeupdater:IsActivated("winona_battery_efficiency_2") and 2) or
//       //   (skilltreeupdater:IsActivated("winona_battery_efficiency_1") and 1)
//       //   ) or 0
//       // JS draft: let efficiency = ((skilltreeupdater ? (skilltreeupdater.IsActivated("winona_battery_efficiency_3") ? 3 : (skilltreeupdater.IsActivated("winona_battery_efficiency_2") ? 2 : (skilltreeupdater.IsActivated("winona_battery_efficiency_1") ? 1 : undefined))) : undefined) ?? 0);
//       let efficiency = TODO<number>(184);
//       void [efficiency];
//       // Lua 189: efficiency_mult = CalcEfficiencyMult(inst, efficiency)
//       // JS draft: efficiency_mult = CalcEfficiencyMult(inst, efficiency);
//       efficiency_mult = TODO<number>(189);
//     }
//     // Lua 192-194: local actual_fuel =
//     //   (inst._horror_level + inst._nightmare_level) / TUNING.WINONA_BATTERY_LOW_SHADOW_FUEL_RATE_MULT +
//     //   inst._chemical_level / TUNING.WINONA_BATTERY_LOW_FUEL_RATE_MULT
//     // JS draft: let actual_fuel = (((inst._horror_level + inst._nightmare_level) / TUNING.WINONA_BATTERY_LOW_SHADOW_FUEL_RATE_MULT) + (inst._chemical_level / TUNING.WINONA_BATTERY_LOW_FUEL_RATE_MULT));
//     let actual_fuel = TODO<number>(193) / 0.1875 + TODO<number>(194) / 0.375;
//     void [actual_fuel];
//     // Lua 196: return actual_fuel, efficiency_mult
//     return TODO<CalcActualFuelTypeUnknown>(196);
//   }
//   // Lua 198: fill the fallthrough return.
//   return TODO<CalcActualFuelTypeUnknown>(198);
// }

// /** Lua 200-222: `local function CanBeUsedAsBattery`. */
// export function CanBeUsedAsBattery(
//   inst: WinonaBatteryLowInstance,
//   user: PrefabInstance,
//   mult: number | undefined,
// ): CanBeUsedAsBatteryTypeUnknown {
//   void [inst, user, mult];
//   // Lua 201: local actual_fuel, efficiency_mult = CalcActualFuel(inst, user)
//   let [actual_fuel, efficiency_mult] = TODO<[number | undefined, number | undefined]>(201);
//   if (
//     // Lua 202: actual_fuel
//     actual_fuel !== undefined
//   ) {
//     // Lua 203: local fuel_cost = TUNING.WINONA_WXBATTERY_COST.fuel
//     let fuel_cost = 160.00001;
//     if (
//       // Lua 204: mult
//       mult !== undefined
//     ) {
//       if (
//         // Lua 205: actual_fuel >= fuel_cost * mult * efficiency_mult
//         actual_fuel >=
//         fuel_cost * mult * efficiency_mult!
//       ) {
//         // Lua 206: return true
//         return true;
//       }
//     } else {
//       // Lua 209: local fuelperbar = TUNING.WINONA_BATTERY_LOW_MAX_FUEL_TIME / TUNING.WINONA_BATTERY_LOW_FUEL_RATE_MULT / NUM_LEVELS
//       // JS draft: let fuelperbar = ((TUNING.WINONA_BATTERY_LOW_MAX_FUEL_TIME / TUNING.WINONA_BATTERY_LOW_FUEL_RATE_MULT) / NUM_LEVELS);
//       let fuelperbar = 180 / 0.375 / TODO<number>(209);
//       // Lua 210: local numbars = math.floor(fuel_cost * efficiency_mult / fuelperbar + 0.5)
//       let numbars = Math.floor((fuel_cost * efficiency_mult!) / fuelperbar + 0.5);
//       // Lua 215: fuel_cost = math.max(0, numbars - 1) * fuelperbar
//       fuel_cost = Math.max(0, numbars - 1) * fuelperbar;
//       if (
//         // Lua 216: actual_fuel > 0 and actual_fuel >= fuel_cost * efficiency_mult
//         actual_fuel > 0 &&
//         actual_fuel >= fuel_cost * efficiency_mult!
//       ) {
//         // Lua 217: return true
//         return true;
//       }
//     }
//   }
//   // Lua 221: return false, "NOT_ENOUGH_CHARGE"
//   return TODO<CanBeUsedAsBatteryTypeUnknown>(221);
// }

// /** Lua 224-236: `local function UseAsBattery`. */
// export function UseAsBattery(
//   inst: WinonaBatteryLowInstance,
//   user: PrefabInstance | undefined,
//   mult: number | undefined,
// ): void {
//   void [inst, user, mult];
//   if (
//     // Lua 225: not (user and user:HasTag("handyperson")) and IsEngineerOnline(inst)
//     !(user && user.hasTag('handyperson')) &&
//     // JS draft: IsEngineerOnline(inst)
//     TODO<boolean>(225)
//   ) {
//   } else if (
//     // Lua 227: ConfigureSkillTreeUpgrades(inst, user)
//     // JS draft: ConfigureSkillTreeUpgrades(inst, user)
//     TODO<boolean>(227)
//   ) {
//     // Lua 228: ApplyEfficiencyBonus(inst)
//     // JS draft: ApplyEfficiencyBonus(inst);
//     TODO<void>(228);
//     // Lua 229: UpdateCircuitPower(inst)
//     // JS draft: UpdateCircuitPower(inst);
//     TODO<void>(229);
//   }
//   // Lua 231: local cost = TUNING.WINONA_WXBATTERY_COST
//   // JS draft: let cost = TUNING.WINONA_WXBATTERY_COST;
//   let cost = TODO<unknown>(231);
//   if (
//     // Lua 232: mult and mult ~= 1
//     mult !== undefined &&
//     mult !== 1
//   ) {
//     // Lua 233: cost = { fuel = cost.fuel * mult, shard = cost.shard * mult }
//     cost = TODO<unknown>(233);
//   }
//   // Lua 235: inst:ConsumeBatteryAmount(cost, 1, user)
//   inst.ConsumeBatteryAmount!(inst, cost, 1, user);
// }

// /** Lua 238-241: `local function ResolvePartialChargeMult`. */
// export function ResolvePartialChargeMult(inst: WinonaBatteryLowInstance, user: PrefabInstance, mult: number): number {
//   void [inst, user, mult];
//   // Lua 239: local actual_fuel, efficiency_mult = CalcActualFuel(inst, user)
//   let [actual_fuel, efficiency_mult] = TODO<[number | undefined, number | undefined]>(239);
//   void [actual_fuel, efficiency_mult];
//   // Lua 240: return actual_fuel and math.min(mult, actual_fuel / (TUNING.WINONA_WXBATTERY_COST.fuel * efficiency_mult)) or mult
//   // JS draft: return ((actual_fuel !== undefined) ? Math.min(mult, (actual_fuel / (TUNING.WINONA_WXBATTERY_COST.fuel * efficiency_mult))) : mult);
//   return TODO<number>(240);
// }

//--------------------------------------------------------------------------

/** Lua 245-249: `local function UpdateSoundLoop`. */
const UpdateSoundLoop: Lua.UpdateSoundLoop = (inst, level) => {
  if (inst.SoundEmitter.PlayingSound('loop')) {
    inst.SoundEmitter.SetParameter('loop', 'intensity', 1 - level / NUM_LEVELS);
  }
};

/** Lua 251-259: `local function StartSoundLoop`. */
const StartSoundLoop: Lua.StartSoundLoop = inst => {
  if (!inst.SoundEmitter.PlayingSound('loop')) {
    inst.SoundEmitter.PlaySound('dontstarve/common/together/battery/on_LP', 'loop');
    UpdateSoundLoop(inst, inst.components.fueled!.GetCurrentSection());
  }
  if (inst._horror_level > 0 && !inst.SoundEmitter.PlayingSound('nm_loop')) {
    inst.SoundEmitter.PlaySound('meta4/winona_battery/nightmarefuel_powered', 'nm_loop');
  }
};

/** Lua 261-264: `local function StopSoundLoop`. */
const StopSoundLoop: Lua.StopSoundLoop = inst => {
  inst.SoundEmitter.KillSound('loop');
  inst.SoundEmitter.KillSound('nm_loop');
};

/** Lua 266-270: `local function OnEntityWake`. */
const OnEntityWake: Lua.OnEntityWake = inst => {
  if (inst.components.fueled?.consuming) {
    StartSoundLoop(inst);
  }
};

/** Lua 272-304: `local function RefreshFuelTypeEffects`. */
const RefreshFuelTypeEffects: Lua.RefreshFuelTypeEffects = inst => {
  // Lua 273-274
  const fueled = inst.components.fueled!;
  const section = fueled.GetCurrentSection();
  let horror_sections: number;
  let nightmare_sections: number;
  // Lua 275-287
  if (inst._horror_level > 0) {
    inst.AnimState.Hide('CHEMICAL');
    inst.AnimState.Show('HORROR');
    horror_sections = Math.min(Math.ceil((inst._horror_level / fueled.maxfuel) * NUM_LEVELS), section);
    if (inst.SoundEmitter.PlayingSound('loop') && !inst.SoundEmitter.PlayingSound('nm_loop')) {
      inst.SoundEmitter.PlaySound('meta4/winona_battery/nightmarefuel_powered', 'nm_loop');
    }
  } else {
    inst.AnimState.Hide('HORROR');
    inst.AnimState.Show('CHEMICAL');
    horror_sections = 0;
    inst.SoundEmitter.KillSound('nm_loop');
  }
  // Lua 288-292
  if (inst._nightmare_level > 0) {
    nightmare_sections = Math.min(
      Math.ceil((inst._nightmare_level / fueled.maxfuel) * NUM_LEVELS),
      section - horror_sections,
    );
  } else {
    nightmare_sections = 0;
  }
  // Lua 293-301
  for (let i = 1; i <= section - horror_sections - nightmare_sections; i++) {
    inst.AnimState.SetSymbolMultColour(`m${i}`, 1, 1, 1, 1);
  }
  for (let i = section - horror_sections - nightmare_sections + 1; i <= section - horror_sections; i++) {
    inst.AnimState.SetSymbolMultColour(`m${i}`, 1, 0.5, 0, 1);
  }
  for (let i = section - horror_sections + 1; i <= section; i++) {
    inst.AnimState.SetSymbolMultColour(`m${i}`, 1, 0, 0, 1);
  }
  // Lua 303
  fueled.rate_modifiers.SetModifier(inst, CalcFuelRateRescale(inst), 'rescale');
};

/** Lua 306-311: `local function ClearAllFuelLevels`. */
const ClearAllFuelLevels: Lua.ClearAllFuelLevels = inst => {
  inst._chemical_level = 0;
  inst._nightmare_level = 0;
  inst._horror_level = 0;
  RefreshFuelTypeEffects(inst);
};

/** Lua 314-326: `local function AdjustLevelsByPriority`. */
const AdjustLevelsByPriority: Lua.AdjustLevelsByPriority = (inst, hi, mid, low) => {
  const max = inst.components.fueled!.currentfuel;
  if (inst[hi] >= max) {
    inst[hi] = max;
    inst[mid] = 0;
    inst[low] = 0;
  } else if (inst[hi] + inst[mid] >= max) {
    inst[mid] = max - inst[hi];
    inst[low] = 0;
  } else if (inst[hi] + inst[mid] + inst[low] >= max) {
    inst[low] = max - inst[hi] - inst[mid];
  }
};

// Not ported (Lua 328-350): what folding into winona_battery_low_item and the elements of the catapult's shots need.
// /** Lua 328-332: `local function CopyAllProperties`. */
// export function CopyAllProperties(src: PrefabInstance, dest: PrefabInstance): void {
//   void [src, dest];
//   // Lua 329: dest._chemical_level = src._chemical_level
//   // JS draft: dest._chemical_level = src._chemical_level;
//   TODO<void>(329);
//   // Lua 330: dest._nightmare_level = src._nightmare_level
//   // JS draft: dest._nightmare_level = src._nightmare_level;
//   TODO<void>(330);
//   // Lua 331: dest._horror_level = src._horror_level
//   // JS draft: dest._horror_level = src._horror_level;
//   TODO<void>(331);
// }

// /** Lua 334-338: `local function CheckElementalBattery`. */
// export function CheckElementalBattery(inst: WinonaBatteryLowInstance): string | undefined {
//   void [inst];
//   // Lua 335-337: return (inst._horror_level > 0 and "horror")
//   //   or (inst._nightmare_level > 0 and "nightmare")
//   //   or nil
//   // JS draft: return ((inst._horror_level > 0) ? "horror" : ((inst._nightmare_level > 0) ? "nightmare" : undefined));
//   return TODO<string | undefined>(335);
// }

// /** Lua 342-350: `local function ChangeToItem`. */
// export function ChangeToItem(inst: WinonaBatteryLowInstance): void {
//   void [inst];
//   // Lua 343: local item = SpawnPrefab("winona_battery_low_item", inst:GetSkinBuild(), inst.skin_id)
//   // JS draft: let item = SpawnPrefab("winona_battery_low_item", inst.GetSkinBuild(), inst.skin_id);
//   let item = TODO<PrefabInstance>(343);
//   // Lua 344: item.Transform:SetPosition(inst.Transform:GetWorldPosition())
//   item.copyPosition(inst.getPosition());
//   // Lua 345: item.AnimState:PlayAnimation("collapse")
//   item.AnimState.PlayAnimation('collapse');
//   // Lua 346: item.AnimState:PushAnimation("idle_ground", false)
//   item.AnimState.PushAnimation('idle_ground', false);
//   // Lua 347: item.SoundEmitter:PlaySound("meta4/winona_battery/battery_low_collapse")
//   // JS draft: item.SoundEmitter!.PlaySound("meta4/winona_battery/battery_low_collapse");
//   item.SoundEmitter!.PlaySound(TODO<SoundEventPath>(347));
//   // Lua 348: item.components.fueled:SetPercent(inst.components.fueled:GetPercent())
//   // JS draft: item.components.fueled!.SetPercent(inst.components.fueled!.GetPercent());
//   TODO<void>(348);
//   // Lua 349: CopyAllProperties(inst, item)
//   // JS draft: CopyAllProperties(inst, item);
//   TODO<void>(349);
// }

//--------------------------------------------------------------------------

/** Lua 352-361: `local function OnHitAnimOver`. */
const OnHitAnimOver: Lua.OnHitAnimOver = inst => {
  inst.stopHitAnimOver?.();
  inst.stopHitAnimOver = undefined;
  if (inst.AnimState.IsCurrentAnimation(CLIPS.hit.name)) {
    if (inst.components.fueled!.IsEmpty()) {
      inst.AnimState.PlayAnimation(CLIPS.idle_empty.name);
    } else {
      inst.AnimState.PlayAnimation(CLIPS.idle_charge.name, true);
    }
  }
};

/** Lua 363-367: `local function PlayHitAnim`. */
const PlayHitAnim: Lua.PlayHitAnim = inst => {
  inst.stopHitAnimOver?.();
  inst.stopHitAnimOver = inst.ListenForEvent('animover', () => OnHitAnimOver(inst));
  inst.AnimState.PlayAnimation(CLIPS.hit.name);
};

/** Lua 369-374: `local function OnWorked`. */
const OnWorked: Lua.OnWorked = inst => {
  if (inst.components.fueled!.accepting) {
    PlayHitAnim(inst);
  }
  inst.SoundEmitter.PlaySound('dontstarve/common/together/catapult/hit');
};

/** Lua 376-385: `local function OnWorkFinished`. */
const OnWorkFinished: Lua.OnWorkFinished = inst => {
  if (inst.components.burnable?.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  inst.components.lootdropper.DropLoot();
  SpawnPrefab('collapse_small', inst.getPosition())?.SetMaterial('wood');
  inst.remove();
};

/** Lua 387-393: `local function OnWorkedBurnt`. */
const OnWorkedBurnt: Lua.OnWorkedBurnt = inst => {
  inst.components.lootdropper.DropLoot();
  SpawnPrefab('collapse_small', inst.getPosition())?.SetMaterial('wood');
  inst.remove();
};

/** Lua 395-411: `local function OnBurnt`. */
const OnBurnt: Lua.OnBurnt = inst => {
  // Lua 396-397
  DefaultBurntStructureFn(inst);
  StopSoundLoop(inst);
  // Lua 398-401
  if (inst.components.fueled !== undefined) {
    ClearAllFuelLevels(inst);
    removeComponent(inst, 'fueled');
  }
  // Not ported (Lua 402): it has no portablestructure.
  // Lua 403-405
  inst.components.workable.SetOnWorkCallback(undefined);
  inst.components.workable.SetOnFinishCallback(OnWorkedBurnt);
  inst.removeTag('NOCLICK');
  // Lua 406-409
  if (inst._inittask !== undefined) {
    inst._inittask.Cancel();
    inst._inittask = undefined;
  }
  // Lua 410
  inst.components.circuitnode.Disconnect();
  // DefaultBurntStructureFn's last step.
  removeComponent(inst, 'burnable');
};

// /** Lua 413-416: `local function OnDismantle`. */
// export function OnDismantle(inst: WinonaBatteryLowInstance): void {
//   void [inst];
//   // Lua 414: ChangeToItem(inst)
//   // JS draft: ChangeToItem(inst);
//   TODO<void>(414);
//   // Lua 415: inst:Remove()
//   inst.remove();
// }

//--------------------------------------------------------------------------

/** Lua 420-432: `local function GetStatus`. */
const GetStatus: Lua.GetStatus = inst => {
  if (inst.hasTag('burnt')) {
    return 'BURNT';
  } else if (inst.components.burnable?.IsBurning()) {
    return 'BURNING';
  }
  const level = inst.components.fueled?.GetCurrentSection();
  return level === undefined ? undefined : level <= 0 ? 'OFF' : level <= 1 ? 'LOWPOWER' : undefined;
};

/** Lua 434-455: `local function SetFuelEmpty`. */
const SetFuelEmpty: Lua.SetFuelEmpty = (inst, silent) => {
  // Lua 435
  ClearAllFuelLevels(inst);

  // Lua 437
  const fueled = inst.components.fueled!;
  if (fueled.accepting) {
    // Lua 438-441
    fueled.StopConsuming();
    BroadcastCircuitChanged(inst);
    StopBattery(inst);
    StopSoundLoop(inst);
    // Lua 442-447
    for (let i = 1; i <= NUM_LEVELS; i++) {
      inst.AnimState.Hide(`m${i}`);
    }
    inst.AnimState.SetSymbolLightOverride('meter_bar', 0);
    inst.AnimState.ClearSymbolBloom('meter_bar');
    inst.AnimState.OverrideSymbol('plug', BUILD, 'plug_off');
    // Lua 448-450
    if (inst.AnimState.IsCurrentAnimation(CLIPS.idle_charge.name)) {
      inst.AnimState.PlayAnimation(CLIPS.idle_empty.name);
    }
    // Lua 451-453
    if (!silent) {
      inst.SoundEmitter.PlaySound('dontstarve/common/together/battery/down');
    }
  }
};

/** Lua 457-459: `local function OnFuelEmpty`. */
const OnFuelEmpty: Lua.OnFuelEmpty = inst => {
  SetFuelEmpty(inst, false);
};

/** Lua 462-467: `local function CanAddFuelItem`. No character has skills yet, so the shadows' fuels are refused. */
const CanAddFuelItem: Lua.CanAddFuelItem = (_inst, item, doer) =>
  item?.components.fuel?.fueltype !== 'NIGHTMARE' ||
  (doer?.components.skilltreeupdater?.IsActivated(
    item.prefab === 'horrorfuel' ? 'winona_shadow_2' : 'winona_shadow_1',
  ) ??
    false);

/** Lua 470-484: `local function OnAddFuelAdjustLevels`. */
const OnAddFuelAdjustLevels: Lua.OnAddFuelAdjustLevels = (inst, item, fuelvalue) => {
  //normally, horror > nightmare > chem,
  //except the item we JUST added jumps to highest priority
  if (item.components.fuel?.fueltype !== 'NIGHTMARE') {
    inst._chemical_level = inst._chemical_level + fuelvalue;
    AdjustLevelsByPriority(inst, '_chemical_level', '_horror_level', '_nightmare_level');
  } else if (item.prefab === 'horrorfuel') {
    inst._horror_level = inst._horror_level + fuelvalue;
    AdjustLevelsByPriority(inst, '_horror_level', '_nightmare_level', '_chemical_level');
  } else {
    inst._nightmare_level = inst._nightmare_level + fuelvalue;
    AdjustLevelsByPriority(inst, '_nightmare_level', '_horror_level', '_chemical_level');
  }
};

//V2C: this is newly supported callback, that happens earlier, just before the fuel item is destroyed
/** Lua 487-515: `local function OnAddFuelItem`. */
const OnAddFuelItem: Lua.OnAddFuelItem = (inst, item, fuelvalue, doer) => {
  // Lua 488-497
  let dirty: boolean;
  if (!doer?.hasTag('handyperson') && IsEngineerOnline(inst)) {
    //original winona still online, don't de-level
    dirty = false;
  } else {
    dirty = ConfigureSkillTreeUpgrades(inst, doer);
    if (dirty) {
      ApplyEfficiencyBonus(inst);
    }
  }

  // Lua 499-510
  const fueled = inst.components.fueled!;
  const hadhorror = inst._horror_level > 0;
  OnAddFuelAdjustLevels(inst, item, fuelvalue, undefined);
  RefreshFuelTypeEffects(inst);
  if (hadhorror !== inst._horror_level > 0) {
    if (fueled.accepting && !fueled.IsEmpty()) {
      //don't broadcast now if we're gonna broadcast below in OnAddFuel again
      if (fueled.consuming) {
        BroadcastCircuitChanged(inst);
      }
      dirty = false; //BroadcastCircuitChanged here or below, so don't need to UpdateCircuitPower
    }
  }

  // Lua 512-514
  if (dirty) {
    UpdateCircuitPower(inst);
  }
};

/** Lua 517-532: `local function OnAddFuel`. */
const OnAddFuel: Lua.OnAddFuel = inst => {
  const fueled = inst.components.fueled!;
  if (fueled.accepting && !fueled.IsEmpty()) {
    if (!fueled.consuming) {
      fueled.StartConsuming();
      BroadcastCircuitChanged(inst);
      if (inst.components.circuitnode.IsConnected()) {
        StartBattery(inst);
      }
      if (!inst.IsAsleep()) {
        StartSoundLoop(inst);
      }
    }
    PlayHitAnim(inst);
    inst.SoundEmitter.PlaySound('dontstarve/common/together/battery/up');
  }
};

/** Lua 534-542: `local function OnUpdateFueled`. */
const OnUpdateFueled: Lua.OnUpdateFueled = inst => {
  const hadhorror = inst._horror_level > 0;
  //reversed priority so we consume strongest fuel first
  AdjustLevelsByPriority(inst, '_chemical_level', '_nightmare_level', '_horror_level');
  RefreshFuelTypeEffects(inst);
  if (hadhorror !== inst._horror_level > 0) {
    BroadcastCircuitChanged(inst);
  }
};

/** Lua 550-554 and 724-728: the plug of the build or of the skin, `symbol` in it. */
function ShowPlug(inst: WinonaBatteryLowInstance): void {
  inst.AnimState.ClearOverrideSymbol('plug');
  // inst:GetSkinBuild(), which here is the skin's name
  const skin_build = inst.skinId;
  if (skin_build !== undefined) {
    inst.AnimState.OverrideItemSkinSymbol('plug', skin_build, 'plug', inst.entityId ?? '', BUILD);
  }
}

/** Lua 544-561: `local function OnFuelSectionChange`. */
const OnFuelSectionChange: Lua.OnFuelSectionChange = (_new, _old, inst) => {
  if (inst.components.fueled!.accepting) {
    // Lua 546-553
    for (let i = 1; i <= _new; i++) {
      inst.AnimState.Show(`m${i}`);
    }
    for (let i = _new + 1; i <= NUM_LEVELS; i++) {
      inst.AnimState.Hide(`m${i}`);
    }
    inst.AnimState.SetSymbolLightOverride('meter_bar', CONFIG.lightOverrides.meter_bar);
    inst.AnimState.SetSymbolBloom('meter_bar');
    // Lua 554-558
    ShowPlug(inst);
    // Lua 559
    UpdateSoundLoop(inst, _new);
  }
};

// /** Lua 563-577: `local function ConsumeBatteryAmount`. */
// export function ConsumeBatteryAmount<CostTypeUnknown, DoerTypeUnknown>(
//   inst: WinonaBatteryLowInstance,
//   cost: CostTypeUnknown,
//   share: number | undefined,
//   doer: DoerTypeUnknown,
// ): void {
//   void [inst, cost, share, doer];
//   // Lua 564: local efficiency_mult = CalcEfficiencyMult(inst)
//   // JS draft: let efficiency_mult = CalcEfficiencyMult(inst);
//   let efficiency_mult = TODO<number>(564);
//   // Lua 565: local fuelrate_mult = CalcFuelRateRescale(inst)
//   // JS draft: let fuelrate_mult = CalcFuelRateRescale(inst);
//   let fuelrate_mult = TODO<number>(565);
//   // Lua 566: local amt = cost.fuel / (share or 1) * fuelrate_mult * efficiency_mult
//   // JS draft: let amt = (((cost.fuel / (share ?? 1)) * fuelrate_mult) * efficiency_mult);
//   let amt = (TODO<number>(566) / (share ?? 1)) * fuelrate_mult * efficiency_mult;
//   // Lua 567: local shadow_levels = inst._horror_level + inst._nightmare_level
//   // JS draft: let shadow_levels = (inst._horror_level + inst._nightmare_level);
//   let shadow_levels = TODO<number>(567);
//   if (
//     // Lua 568: shadow_levels > 0 and amt > shadow_levels
//     shadow_levels > 0 &&
//     amt > shadow_levels
//   ) {
//     // Lua 569: inst.components.fueled:DoDelta(-shadow_levels, doer)
//     // JS draft: inst.components.fueled!.DoDelta(-shadow_levels, doer);
//     inst.components.fueled.DoDelta(
//       -shadow_levels,
//       TODO<Parameters<WinonaBatteryLowInstance['components']['fueled']['DoDelta']>[1]>(569),
//     );
//     // Lua 570: inst._horror_level = 0
//     inst._horror_level = 0;
//     // Lua 571: inst._nightmare_level = 0
//     inst._nightmare_level = 0;
//     // Lua 572: inst._chemical_level = inst.components.fueled.currentfuel
//     inst._chemical_level = inst.components.fueled.currentfuel;
//     // Lua 573: amt = (amt - shadow_levels) / fuelrate_mult * CalcFuelRateRescale(inst)
//     // JS draft: amt = (((amt - shadow_levels) / fuelrate_mult) * CalcFuelRateRescale(inst));
//     amt = ((amt - shadow_levels) / fuelrate_mult) * TODO<number>(573);
//   }
//   // Lua 575: inst.components.fueled:DoDelta(-amt, doer)
//   // JS draft: inst.components.fueled!.DoDelta(-amt, doer);
//   inst.components.fueled.DoDelta(
//     -amt,
//     TODO<Parameters<WinonaBatteryLowInstance['components']['fueled']['DoDelta']>[1]>(575),
//   );
//   // Lua 576: OnUpdateFueled(inst)
//   // JS draft: OnUpdateFueled(inst);
//   TODO<void>(576);
// }

/** Lua 579-581: `local function CalcFuelMultiplier`. */
const CalcFuelMultiplier: Lua.CalcFuelMultiplier = (_inst, fuel_obj) =>
  fuel_obj.components.fuel?.fueltype === 'NIGHTMARE' ? 0.5 : 1;

// /** Lua 583-597: `local function OnUsedIndirectly`. */
// export function OnUsedIndirectly(inst: WinonaBatteryLowInstance, doer: PrefabInstance | undefined): void {
//   void [inst, doer];
//   if (
//     // Lua 584: doer and doer.userid == inst._engineerid
//     doer &&
//     // JS draft: (doer.userid === inst._engineerid)
//     TODO<unknown>(584) === TODO<unknown>(584)
//   ) {
//     if (
//       // Lua 585: doer:HasTag("handyperson")
//       doer.hasTag('handyperson')
//     ) {
//       // Lua 587: return
//       return;
//     }
//   } else if (
//     // Lua 589: IsEngineerOnline(inst)
//     // JS draft: IsEngineerOnline(inst)
//     TODO<boolean>(589)
//   ) {
//     // Lua 591: return
//     return;
//   }
//   if (
//     // Lua 593: ConfigureSkillTreeUpgrades(inst, doer)
//     // JS draft: ConfigureSkillTreeUpgrades(inst, doer)
//     TODO<boolean>(593)
//   ) {
//     // Lua 594: ApplyEfficiencyBonus(inst)
//     // JS draft: ApplyEfficiencyBonus(inst);
//     TODO<void>(594);
//     // Lua 595: UpdateCircuitPower(inst)
//     // JS draft: UpdateCircuitPower(inst);
//     TODO<void>(595);
//   }
// }

/** Lua 599-611: `local function OnSave`, after the building save shape. */
const OnSave: Lua.OnSave = (inst, data) => {
  SaveBuilding(inst, data);
  if (inst.components.burnable?.IsBurning() || inst.hasTag('burnt')) {
    (data.building ??= {}).burnt = true;
  } else {
    const saved: WinonaBatteryLowSave = {
      ...(inst._nightmare_level > 0 ? { nightmare: inst._nightmare_level } : {}),
      ...(inst._horror_level > 0 ? { horror: inst._horror_level } : {}),
      //skilltree
      ...(inst._noidledrain ? { noidledrain: true } : {}),
      ...(inst._efficiency > 0 ? { efficiency: inst._efficiency } : {}),
      ...(inst._engineerid !== undefined ? { engineerid: inst._engineerid } : {}),
    };
    if (Object.keys(saved).length > 0) {
      data.winonaBatteryLow = saved;
    }
  }
};

/** Lua 613-641: `local function OnLoad`. */
const OnLoad: Lua.OnLoad = (inst, data) => {
  if (data.building?.burnt) {
    // Lua 615
    inst.components.burnable!.onburnt!(inst);
  } else {
    const saved = data.winonaBatteryLow;
    const fueled = inst.components.fueled!;
    // Lua 617
    inst._noidledrain = saved?.noidledrain ?? false;
    if (fueled.IsEmpty()) {
      // Lua 619
      SetFuelEmpty(inst, true);
    } else {
      // Lua 621-625
      inst._nightmare_level = saved?.nightmare ?? 0;
      inst._horror_level = saved?.horror ?? 0;
      inst._chemical_level = fueled.currentfuel;
      AdjustLevelsByPriority(inst, '_horror_level', '_nightmare_level', '_chemical_level');
      RefreshFuelTypeEffects(inst);

      // Lua 627-630
      UpdateSoundLoop(inst, fueled.GetCurrentSection());
      if (inst.AnimState.IsCurrentAnimation(CLIPS.idle_charge.name)) {
        inst.AnimState.SetFrame(Math.floor(Math.random() * inst.AnimState.GetCurrentAnimationNumFrames()));
      }
    }

    //skilltree
    // Lua 634-639
    inst._efficiency = saved?.efficiency ?? 0;
    inst._engineerid = saved?.engineerid;
    ApplyEfficiencyBonus(inst);
  }
};

/** Lua 643-646: `local function OnInit`. */
const OnInit: Lua.OnInit = inst => {
  inst._inittask = undefined;
  inst.components.circuitnode.ConnectTo('engineeringbatterypowered');
};

/** Lua 648-653: `local function OnLoadPostPass`. */
const OnLoadPostPass: Lua.OnLoadPostPass = inst => {
  if (inst._inittask !== undefined) {
    inst._inittask.Cancel();
    OnInit(inst);
  }
};

//--------------------------------------------------------------------------

/** Whether the building is still going up: its clip is Lua's "deploy" or "place". */
const IsBeingPlaced = (inst: WinonaBatteryLowInstance): boolean =>
  inst.AnimState.IsCurrentAnimation(CLIPS.deploy.name) || inst.AnimState.IsCurrentAnimation(CLIPS.place.name);

/** Lua 657-680: `local function OnBuilt3`. */
const OnBuilt3: Lua.OnBuilt3 = inst => {
  // Lua 658
  inst.stopBuilt3?.();
  inst.stopBuilt3 = undefined;
  // Lua 659
  if (IsBeingPlaced(inst)) {
    // Lua 660-661
    const fueled = inst.components.fueled!;
    inst.removeTag('NOCLICK');
    fueled.accepting = true;
    if (fueled.IsEmpty()) {
      // Lua 663-664
      inst.AnimState.PlayAnimation(CLIPS.idle_empty.name);
      SetFuelEmpty(inst, true);
    } else {
      // Lua 666-677
      OnFuelSectionChange(fueled.GetCurrentSection(), undefined, inst);
      inst.AnimState.PlayAnimation(CLIPS.idle_charge.name, true);
      if (!fueled.consuming) {
        fueled.StartConsuming();
        BroadcastCircuitChanged(inst);
      }
      if (inst.components.circuitnode.IsConnected()) {
        StartBattery(inst);
      }
      if (!inst.IsAsleep()) {
        StartSoundLoop(inst);
      }
    }
  }
};

/** Lua 682-697: `local function OnBuilt2`. */
const OnBuilt2: Lua.OnBuilt2 = inst => {
  if (IsBeingPlaced(inst)) {
    const fueled = inst.components.fueled!;
    if (fueled.IsEmpty()) {
      StopSoundLoop(inst);
    } else {
      if (!fueled.consuming) {
        fueled.StartConsuming();
        BroadcastCircuitChanged(inst);
      }
      if (!inst.IsAsleep()) {
        StartSoundLoop(inst);
      }
    }
    inst.components.circuitnode.ConnectTo('engineeringbatterypowered');
  }
};

/** Lua 699-712: `local function OnBuilt1`. */
const OnBuilt1: Lua.OnBuilt1 = (inst, _section) => {
  if (inst.components.fueled?.IsEmpty() !== false || inst.IsAsleep()) {
    return;
  }
  // Not ported (Lua 702-707): the "deploy" clip, which only an unfolded winona_battery_low_item plays.
  //   elseif inst.AnimState:IsCurrentAnimation("deploy") then
  //     if section > 0 then
  //       --NOTE: these sounds match section and not (section + 1)
  //       inst.SoundEmitter:PlaySound("meta4/winona_battery/battery_level_"..tostring(section).."_f19")
  //     end
  //     StartSoundLoop(inst)
  if (inst.AnimState.IsCurrentAnimation(CLIPS.place.name)) {
    // Lua 709-710
    inst.SoundEmitter.PlaySound('dontstarve/common/together/battery/up');
    StartSoundLoop(inst);
  }
};

/** Lua 714-756: `local function DoBuiltOrDeployed`. */
const DoBuiltOrDeployed: Lua.DoBuiltOrDeployed = (inst, doer, anim, sound, powerupframe, connectframe) => {
  // Lua 715-716
  ConfigureSkillTreeUpgrades(inst, doer);
  ApplyEfficiencyBonus(inst);

  // Lua 718-721
  if (inst._inittask !== undefined) {
    inst._inittask.Cancel();
    inst._inittask = undefined;
  }
  // Lua 722-729
  const fueled = inst.components.fueled!;
  inst.components.circuitnode.Disconnect();
  inst.stopBuilt3?.();
  inst.stopBuilt3 = inst.ListenForEvent('animover', () => OnBuilt3(inst));
  inst.AnimState.PlayAnimation(anim);
  ShowPlug(inst);
  // Lua 730-735
  inst.SoundEmitter.PlaySound(sound as SoundEventPath);
  inst.addTag('NOCLICK');
  fueled.accepting = false;
  fueled.StopConsuming();
  BroadcastCircuitChanged(inst);
  StopSoundLoop(inst);

  // Lua 737-739
  const section = fueled.GetCurrentSection();
  inst.DoTaskInTime(powerupframe * FRAMES, inst => OnBuilt1(inst, section));
  inst.DoTaskInTime(connectframe * FRAMES, OnBuilt2);

  // Lua 741-749
  if (fueled.IsEmpty()) {
    const skin_build = inst.skinId;
    if (skin_build !== undefined) {
      inst.AnimState.OverrideItemSkinSymbol('plug', skin_build, 'plug_off', inst.entityId ?? '', BUILD);
    } else {
      inst.AnimState.OverrideSymbol('plug', BUILD, 'plug_off');
    }
    inst.AnimState.SetSymbolLightOverride('meter_bar', 0);
    inst.AnimState.ClearSymbolBloom('meter_bar');
  }
  // Lua 750-755. The Lua's maxsymbol is never read.
  for (let i = section + 1; i <= NUM_LEVELS; i++) {
    inst.AnimState.Hide(`m${i}`);
  }
};

/** Lua 758-760: `local function OnBuilt`. */
const OnBuilt: Lua.OnBuilt = (inst, data) => {
  DoBuiltOrDeployed(inst, data?.builder, CLIPS.place.name, 'dontstarve/common/together/battery/place', 60, 66);
};

// /** Lua 762-771: `local function OnDeployed`. */
// export function OnDeployed(inst: PrefabInstance, item: PrefabInstance, deployer: PrefabInstance): void {
//   void [inst, item, deployer];
//   // Lua 763: inst.components.fueled:SetDepletedFn(nil)
//   // JS draft: inst.components.fueled!.SetDepletedFn(undefined);
//   TODO<void>(763);
//   // Lua 764: inst.components.fueled:SetSectionCallback(nil)
//   // JS draft: inst.components.fueled!.SetSectionCallback(undefined);
//   TODO<void>(764);
//   // Lua 765: inst.components.fueled:SetPercent(item.components.fueled:GetPercent())
//   // JS draft: inst.components.fueled!.SetPercent(item.components.fueled!.GetPercent());
//   TODO<void>(765);
//   // Lua 766: inst.components.fueled:SetDepletedFn(OnFuelEmpty)
//   // JS draft: inst.components.fueled!.SetDepletedFn(OnFuelEmpty);
//   TODO<void>(766);
//   // Lua 767: inst.components.fueled:SetSectionCallback(OnFuelSectionChange)
//   // JS draft: inst.components.fueled!.SetSectionCallback(OnFuelSectionChange);
//   TODO<void>(767);
//   // Lua 768: CopyAllProperties(item, inst)
//   // JS draft: CopyAllProperties(item, inst);
//   TODO<void>(768);
//   // Lua 769: RefreshFuelTypeEffects(inst)
//   // JS draft: RefreshFuelTypeEffects(inst);
//   TODO<void>(769);
//   // Lua 770: DoBuiltOrDeployed(inst, deployer, "deploy", "meta4/winona_battery/battery_low_deploy", 16, 22)
//   // JS draft: DoBuiltOrDeployed(inst, deployer, "deploy", "meta4/winona_battery/battery_low_deploy", 16, 22);
//   TODO<void>(770);
// }

//--------------------------------------------------------------------------

/** Lua 775. */
const PLACER_SCALE = RING.scale[0];

/**
 * Lua 777-793: `local function OnUpdatePlacerHelper`. Not ported (Lua 782): engineering_footprint_override, which no
 * script sets.
 */
export const OnUpdatePlacerHelper: Lua.OnUpdatePlacerHelper = inst => {
  const helperinst = inst as BatteryHelperInstance & { components: { updatelooper: UpdateLooper } };
  const placerinst = helperinst.placerinst!;
  if (!placerinst.isValid()) {
    // Lua 779-780
    helperinst.components.updatelooper.RemoveOnUpdateFn(OnUpdatePlacerHelper);
    helperinst.AnimState.SetAddColour(0, 0, 0, 0);
  } else {
    // Lua 782-791
    const range = dstUnitsToWorld(CONFIG.circuitnode.range - CONFIG.circuitnode.footprint);
    const position = helperinst.getPosition();
    const placerposition = placerinst.getPosition();
    //<= match circuitnode FindEntities range tests
    if (
      position.distanceToSquared(placerposition) <= range * range &&
      GetPlatformAtPoint(position.x, position.z) === GetPlatformAtPoint(placerposition.x, placerposition.z)
    ) {
      // AnimState:GetAddColour(), what the placer component tints it with
      const [r, g, b] = placerinst.sprite.sprite.value.tint?.add ?? [0, 0, 0];
      helperinst.AnimState.SetAddColour(r, g, b, 0);
    } else {
      helperinst.AnimState.SetAddColour(0, 0, 0, 0);
    }
  }
};

/** Lua 798-821: the CreateEntity() of OnEnableHelper, the ring of its range on the ground. */
function CreateHelper(): BatteryHelperInstance {
  // Lua 801-806. SetCanSleep(false) is alwaysActive in its definition.
  const inst = new BatteryHelperInstance(
    WINONA_BATTERY_LOW_HELPER_ID,
    new SpriteState({ name: RING.clips.idle.name, held: true }),
  );
  inst.persists = false;
  // Lua 808-810
  for (const tag of WINONA_SPOTLIGHT_CONFIG.helper.tags) {
    inst.addTag(tag);
  }
  // Lua 812-819
  inst.AnimState.PlayAnimation(RING.clips.idle.name);
  inst.sprite.setLightOverride(1);
  inst.sprite.setGround(0);
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(-0.5);
  inst.AnimState.SetScale(PLACER_SCALE, PLACER_SCALE);
  return inst;
}

/** Lua 795-838: `local function OnEnableHelper`. */
const OnEnableHelper: Lua.OnEnableHelper = (inst, enabled, recipename, placerinst) => {
  if (enabled) {
    if (inst.helper === undefined && inst.hasTag('HAMMER_workable') && !inst.hasTag('burnt')) {
      // Lua 798-821
      inst.helper = SpawnPrefab(WINONA_BATTERY_LOW_HELPER_ID, inst.getPosition()) as BatteryHelperInstance;
      inst.helper.entityParent = inst;
      // Lua 823-832. A generator's own placer has no other generator to connect to.
      if (
        placerinst &&
        placerinst.prefab !== 'winona_battery_low_item_placer' &&
        placerinst.prefab !== 'winona_battery_high_item_placer' &&
        recipename !== 'winona_battery_low' &&
        recipename !== 'winona_battery_high'
      ) {
        addComponent(inst.helper, 'updatelooper', UpdateLooper).AddOnUpdateFn(OnUpdatePlacerHelper);
        inst.helper.placerinst = placerinst;
        OnUpdatePlacerHelper(inst.helper);
      }
    }
  } else if (inst.helper !== undefined) {
    // Lua 835-836
    inst.helper.remove();
    inst.helper = undefined;
  }
};

/** Lua 840-844: `local function OnStartHelper`. */
const OnStartHelper: Lua.OnStartHelper = inst => {
  if (IsBeingPlaced(inst)) {
    inst.components.deployhelper.StopHelper();
  }
};

//--------------------------------------------------------------------------

/** Lua 848-987: `local function fn`. */
function fn(world: PrefabWorldContext, sprites: SpriteResources): WinonaBatteryLowInstance {
  // Lua 849-855
  const inst = new WinonaBatteryLowInstance(
    WINONA_BATTERY_LOW_ID,
    new SpriteState({ name: CONFIG.initialClip, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  // Lua 857-858: MakeObstaclePhysics is the definition's.
  // Lua 860
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);

  // Lua 862-864
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 866-880
  const playback = new AnimPlayback(LENGTHS, event => inst.PushEvent(event), FRAME_RATES);
  inst.onRemove(() => playback.dispose());
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.AnimState.BindPlayback(playback);
  inst.AnimState.PlayAnimation(CONFIG.initialClip, true);
  for (const [symbol, value] of Object.entries(CONFIG.lightOverrides)) {
    inst.AnimState.SetSymbolLightOverride(symbol, value);
  }
  for (const symbol of CONFIG.bloom) {
    inst.AnimState.SetSymbolBloom(symbol);
  }
  for (const layer of CONFIG.hidden) {
    inst.AnimState.Hide(layer);
  }

  // Lua 882: the icon is the definition's.

  // Lua 886-893
  const deployhelper = addComponent(inst, 'deployhelper', DeployHelper<WinonaBatteryLowInstance>);
  for (const recipe of CONFIG.deployhelper.recipes) {
    deployhelper.AddRecipeFilter(recipe);
  }
  for (const key of CONFIG.deployhelper.keys) {
    deployhelper.AddKeyFilter(key);
  }
  deployhelper.onenablehelper = (inst, enabled, recipename, placerinst) =>
    OnEnableHelper(inst, enabled, recipename, placerinst as PrefabInstance | undefined);
  deployhelper.onstarthelper = OnStartHelper;

  // Not ported (Lua 896-898): scrapbook_anim, scrapbook_specialinfo and scrapbook_fueled_max, the scrapbook's.

  // Not ported (Lua 906-907): it folds into winona_battery_low_item, which is not ported.
  //   inst:AddComponent("portablestructure")
  //   inst.components.portablestructure:SetOnDismantleFn(OnDismantle)

  // Lua 909-910
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  // Lua 912-927
  const fueled = addComponent(inst, 'fueled', Fueled<WinonaBatteryLowInstance>);
  fueled.SetDepletedFn(OnFuelEmpty);
  fueled.SetCanTakeFuelItemFn((inst, item, doer) => CanAddFuelItem(inst, item, doer as PrefabInstance | undefined));
  fueled.SetTakeFuelItemFn((inst, item, fuelvalue, doer) =>
    OnAddFuelItem(inst, item, fuelvalue, doer as PrefabInstance | undefined),
  );
  fueled.SetTakeFuelFn(OnAddFuel);
  fueled.SetUpdateFn(OnUpdateFueled);
  fueled.SetSections(NUM_LEVELS);
  fueled.SetSectionCallback(OnFuelSectionChange);
  fueled.SetMultiplierFn(CalcFuelMultiplier);
  fueled.InitializeFuelLevel(CONFIG.fueled.maxFuel);
  fueled.rate = CONFIG.fueled.minLoad;
  fueled.rate_modifiers.SetModifier(inst, CONFIG.fueled.rateMult, 'rescale');
  fueled.fueltype = CONFIG.fueled.fueltype;
  fueled.secondaryfueltype = CONFIG.fueled.secondaryfueltype;
  fueled.accepting = true;
  fueled.StartConsuming();

  // Lua 929-934
  addComponent(inst, 'lootdropper', LootDropper);
  const workable = addComponent(inst, 'workable', Workable<WinonaBatteryLowInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnWorkCallback(OnWorked);
  workable.SetOnFinishCallback(OnWorkFinished);

  // Lua 936-942
  const circuitnode = addComponent(inst, 'circuitnode', CircuitNode<WinonaBatteryLowInstance>);
  circuitnode.SetRange(CONFIG.circuitnode.range);
  circuitnode.SetFootprint(CONFIG.circuitnode.footprint);
  circuitnode.SetOnConnectFn(OnConnectCircuit);
  circuitnode.SetOnDisconnectFn(OnDisconnectCircuit);
  circuitnode.connectsacrossplatforms = CONFIG.circuitnode.connectsacrossplatforms;
  circuitnode.rangeincludesfootprint = CONFIG.circuitnode.rangeincludesfootprint;

  // Not ported (Lua 944-947): the battery component, which charges WX-78.
  //   inst:AddComponent("battery")
  //   inst.components.battery:SetCanBeUsedFn(CanBeUsedAsBattery)
  //   inst.components.battery:SetOnUsedFn(UseAsBattery)
  //   inst.components.battery:SetResolvePartialChargeMultFn(ResolvePartialChargeMult)

  // Lua 949-958
  inst.ListenForEvent('onbuilt', (_, data) => OnBuilt(inst, data as { builder?: PrefabInstance } | undefined));
  inst.ListenForEvent('engineeringcircuitchanged', () => OnCircuitChanged(inst));
  inst.onRemove(
    TheWorld.ListenForEvent('winona_batteryskillchanged', user => {
      if (user.userid === inst._engineerid && !inst.hasTag('burnt')) {
        if (ConfigureSkillTreeUpgrades(inst, user)) {
          ApplyEfficiencyBonus(inst);
          UpdateCircuitPower(inst);
        }
      }
    }),
  );

  // Lua 960-964
  MakeHauntableWork(inst);
  MakeMediumBurnable(inst, undefined, undefined, true);
  MakeMediumPropagator(inst);
  const burnable = inst.components.burnable!;
  burnable.SetOnBurntFn(() => OnBurnt(inst));
  burnable.ignorefuel = true; //igniting/extinguishing should not start/stop fuel consumption

  // Lua 966-970
  inst.OnSave = OnSave;
  inst.OnLoad = (_, data) => OnLoad(inst, data, undefined);
  inst.OnLoadPostPass = () => OnLoadPostPass(inst);
  inst.OnEntitySleep = StopSoundLoop;
  inst.OnEntityWake = OnEntityWake;
  // Not ported (Lua 971-973): inst.CheckElementalBattery, inst.ConsumeBatteryAmount and inst.OnUsedIndirectly.

  // Lua 976-985
  inst._chemical_level = fueled.currentfuel;
  inst._inittask = inst.DoTaskInTime(0, OnInit);
  UpdateCircuitPower(inst);

  return inst;
}

//--------------------------------------------------------------------------

/**
 * Lua 991-1019 `placer_postinit_fn` and the MakePlacer of Lua 1134, "winona_battery_low_item_placer", which the recipe
 * uses as well: the ring of its range, and the generator linked on top of it.
 */
const GENERATOR_PLACER = buildingPlacer(declaration, CONFIG.bank);
export const WINONA_BATTERY_LOW_PLACER: BuildingPlacerSpec = {
  buildLabel: declaration.buildLabel,
  name: declaration.name,
  animation: RING.clips.idle.name,
  art: () => ({
    archive: { animationArchive: RING.archive, buildArchives: [RING.archive], bank: RING.bank },
  }),
  onground: true,
  // Lua 1016: AnimState:SetScale, which leaves what is linked its own size.
  animScale: PLACER_SCALE,
  // Lua 1018
  deployhelper_key: WINONA_SPOTLIGHT_CONFIG.helper.key,
  linked: [{ animation: CLIPS.idle_placer.name, art: GENERATOR_PLACER.art }],
};

// /** Lua 1023-1033: `local function OnDeploy`. */
// export function OnDeploy<PtTypeUnknown>(
//   inst: WinonaBatteryLowItemInstance,
//   pt: PtTypeUnknown,
//   deployer: PrefabInstance,
// ): void {
//   void [inst, pt, deployer];
//   // Lua 1024: local obj = SpawnPrefab("winona_battery_low", inst:GetSkinBuild(), inst.skin_id)
//   // JS draft: let obj = SpawnPrefab("winona_battery_low", inst.GetSkinBuild(), inst.skin_id);
//   let obj = TODO<PrefabInstance | undefined>(1024);
//   if (
//     // Lua 1025: obj
//     obj
//   ) {
//     // Lua 1026: obj.Physics:SetCollides(false)
//     // JS draft: obj.Physics.SetCollides(false);
//     TODO<void>(1026);
//     // Lua 1027: obj.Physics:Teleport(pt.x, 0, pt.z)
//     // JS draft: obj.Physics.Teleport(pt.x, 0, pt.z);
//     TODO<void>(1027);
//     // Lua 1028: obj.Physics:SetCollides(true)
//     // JS draft: obj.Physics.SetCollides(true);
//     TODO<void>(1028);
//     // Lua 1029: OnDeployed(obj, inst, deployer)
//     // JS draft: OnDeployed(obj, inst, deployer);
//     TODO<void>(1029);
//     // Lua 1030: PreventCharacterCollisionsWithPlacedObjects(obj)
//     // JS draft: PreventCharacterCollisionsWithPlacedObjects(obj);
//     TODO<void>(1030);
//   }
//   // Lua 1032: inst:Remove()
//   inst.remove();
// }

// /** Lua 1035-1041: `local function CLIENT_PlayFuelSound`. */
// export function CLIENT_PlayFuelSound(inst: WinonaBatteryLowItemInstance): void {
//   void [inst];
//   // Lua 1036: local parent = inst.entity:GetParent()
//   let parent = inst.entityParent as PrefabInstance | undefined;
//   void [parent];
//   // Lua 1037: local container = parent ~= nil and (parent.replica.inventory or parent.replica.container) or nil
//   // JS draft: let container = ((parent !== undefined) ? (parent.replica.inventory ?? parent.replica.container) : undefined);
//   let container = TODO<unknown>(1037);
//   if (
//     // Lua 1038: container ~= nil and container:IsOpenedBy(ThePlayer)
//     container !== undefined &&
//     // JS draft: container.IsOpenedBy(ThePlayer)
//     TODO<boolean>(1038)
//   ) {
//     // Lua 1039: TheFocalPoint.SoundEmitter:PlaySound("dontstarve/common/together/battery/up")
//     // JS draft: TheFocalPoint.SoundEmitter!.PlaySound("dontstarve/common/together/battery/up");
//     TODO<void>(1039);
//   }
// }

// /** Lua 1043-1053: `local function SERVER_PlayFuelSound`. */
// export function SERVER_PlayFuelSound(inst: WinonaBatteryLowItemInstance): void {
//   void [inst];
//   if (
//     // Lua 1044: not inst.components.inventoryitem:IsHeld()
//     !inst.components.inventoryitem.IsHeld()
//   ) {
//     // Lua 1045: inst.SoundEmitter:PlaySound("dontstarve/common/together/battery/up")
//     // JS draft: inst.SoundEmitter!.PlaySound("dontstarve/common/together/battery/up");
//     inst.SoundEmitter!.PlaySound(TODO<SoundEventPath>(1045));
//   } else {
//     // Lua 1047: inst.playfuelsound:push()
//     // JS draft: inst.playfuelsound.push();
//     TODO<void>(1047);
//     if (
//       // Lua 1049: not TheNet:IsDedicated()
//       !(
//         // JS draft: TheNet.IsDedicated()
//         TODO<boolean>(1049)
//       )
//     ) {
//       // Lua 1050: CLIENT_PlayFuelSound(inst)
//       // JS draft: CLIENT_PlayFuelSound(inst);
//       TODO<void>(1050);
//     }
//   }
// }

// /** Lua 1055-1058: `local function Item_OnSave`. */
// export function Item_OnSave(
//   inst: WinonaBatteryLowItemInstance,
//   data: EntityPersistData & WinonaBatteryLowItemSaveData,
// ): void {
//   void [inst, data];
//   // Lua 1056: data.nightmare = inst._nightmare_level > 0 and inst._nightmare_level or nil
//   // JS draft: data.nightmare = ((inst._nightmare_level > 0) ? inst._nightmare_level : undefined);
//   TODO<void>(1056);
//   // Lua 1057: data.horror = inst._horror_level > 0 and inst._horror_level or nil
//   // JS draft: data.horror = ((inst._horror_level > 0) ? inst._horror_level : undefined);
//   TODO<void>(1057);
// }

// /** Lua 1060-1067: `local function Item_OnLoad`. */
// export function Item_OnLoad<EntsTypeUnknown>(
//   inst: WinonaBatteryLowItemInstance,
//   data: EntityPersistData & WinonaBatteryLowItemSaveData,
//   ents: EntsTypeUnknown,
// ): void {
//   void [inst, data, ents];
//   if (
//     // Lua 1061: data
//     data
//   ) {
//     // Lua 1062: inst._nightmare_level = data.nightmare or 0
//     // JS draft: inst._nightmare_level = (data.nightmare ?? 0);
//     TODO<void>(1062);
//     // Lua 1063: inst._horror_level = data.horror or 0
//     // JS draft: inst._horror_level = (data.horror ?? 0);
//     TODO<void>(1063);
//     // Lua 1064: inst._chemical_level = inst.components.fueled.currentfuel
//     inst._chemical_level = inst.components.fueled.currentfuel;
//     // Lua 1065: AdjustLevelsByPriority(inst, "_horror_level", "_nightmare_level", "_chemical_level")
//     // JS draft: AdjustLevelsByPriority(inst, "_horror_level", "_nightmare_level", "_chemical_level");
//     TODO<void>(1065);
//   }
// }

// /** Lua 1069-1130: `local function itemfn`. `world` is TheWorld, a global in the Lua. */
// export function itemfn(world: PrefabWorld): WinonaBatteryLowItemInstance {
//   // Lua 1070: local inst = CreateEntity()
//   let inst = TODO<WinonaBatteryLowItemInstance>(1070);
//   inst.BindWorld(world);
//   // Lua 1072: inst.entity:AddTransform()
//   inst.AddTransform();
//   // Lua 1073: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   inst.AddAnimState();
//   // Lua 1074: inst.entity:AddSoundEmitter()
//   inst.AddSoundEmitter();
//   // Lua 1075: inst.entity:AddNetwork()
//   // JS draft: inst.entity.AddNetwork();
//   TODO<void>(1075);
//   // Lua 1077: MakeInventoryPhysics(inst)
//   MakeInventoryPhysics(inst);
//   // Lua 1079: inst.AnimState:SetBank("winona_battery_low")
//   inst.AnimState.SetBank('winona_battery_low');
//   // Lua 1080: inst.AnimState:SetBuild("winona_battery_low")
//   inst.AnimState.SetBuild('winona_battery_low');
//   // Lua 1081: inst.AnimState:PlayAnimation("idle_ground")
//   inst.AnimState.PlayAnimation('idle_ground');
//   // Lua 1082: inst.scrapbook_anim = "idle_ground"
//   inst.scrapbook_anim = 'idle_ground';
//   // Lua 1084: inst:AddTag("portableitem")
//   inst.addTag('portableitem');
//   // Lua 1086: MakeInventoryFloatable(inst, "large", 0.4, { 0.6, 0.95, 1 })
//   MakeInventoryFloatable(inst, 'large', 0.4, [0.6, 0.95, 1]);
//   // Lua 1088: inst.playfuelsound = net_event(inst.GUID, "winona_battery_low_item.playfuelsound")
//   // JS draft: inst.playfuelsound = net_event(inst.GUID, "winona_battery_low_item.playfuelsound");
//   TODO<void>(1088);
//   // Lua 1090: inst:SetPrefabNameOverride("winona_battery_low")
//   // JS draft: inst.SetPrefabNameOverride("winona_battery_low");
//   TODO<void>(1090);
//   // Lua 1092: inst.entity:SetPristine()
//   // JS draft: inst.entity.SetPristine();
//   TODO<void>(1092);
//   if (
//     // Lua 1094: not TheWorld.ismastersim
//     !(
//       // JS draft: TheWorld.ismastersim
//       TODO<boolean>(1094)
//     )
//   ) {
//     // Lua 1095: return inst
//     return inst;
//   }
//   // Lua 1098: inst:AddComponent("inspectable")
//   addComponent(inst, 'inspectable', Inspectable);
//   // Lua 1099: inst:AddComponent("inventoryitem")
//   addComponent(inst, 'inventoryitem', InventoryItem);
//   // Lua 1101: inst:AddComponent("deployable")
//   // JS draft: inst.AddComponent("deployable");
//   // API map: TS constructs Deployable(inst, ondeploy, options?).
//   addComponent(inst, 'deployable', Deployable, TODO<ConstructorParameters<typeof Deployable>[1]>(1101));
//   // Lua 1102: inst.components.deployable.restrictedtag = "handyperson"
//   inst.components.deployable.restrictedtag = 'handyperson';
//   // Lua 1103: inst.components.deployable.ondeploy = OnDeploy
//   // JS draft: inst.components.deployable!.ondeploy = OnDeploy;
//   TODO<void>(1103);
//   // Lua 1104: inst.components.deployable:SetDeploySpacing(DEPLOYSPACING.PLACER_DEFAULT)
//   // JS draft: inst.components.deployable!.SetDeploySpacing(DEPLOYSPACING.PLACER_DEFAULT);
//   TODO<void>(1104);
//   // Lua 1106: inst:AddComponent("fueled")
//   inst.AddFueled();
//   // Lua 1107: inst.components.fueled:SetCanTakeFuelItemFn(CanAddFuelItem)
//   // JS draft: inst.components.fueled!.SetCanTakeFuelItemFn(CanAddFuelItem);
//   inst.components.fueled.SetCanTakeFuelItemFn(
//     TODO<Parameters<WinonaBatteryLowItemInstance['components']['fueled']['SetCanTakeFuelItemFn']>[0]>(1107),
//   );
//   // Lua 1108: inst.components.fueled:InitializeFuelLevel(TUNING.WINONA_BATTERY_LOW_MAX_FUEL_TIME)
//   inst.components.fueled.InitializeFuelLevel(180);
//   // Lua 1109: inst.components.fueled:SetMultiplierFn(CalcFuelMultiplier)
//   inst.components.fueled.SetMultiplierFn(CalcFuelMultiplier);
//   // Lua 1110: inst.components.fueled:SetTakeFuelItemFn(OnAddFuelAdjustLevels)
//   inst.components.fueled.SetTakeFuelItemFn(OnAddFuelAdjustLevels);
//   // Lua 1111: inst.components.fueled:SetTakeFuelFn(SERVER_PlayFuelSound)
//   inst.components.fueled.SetTakeFuelFn(SERVER_PlayFuelSound);
//   // Lua 1112: inst.components.fueled.fueltype = FUELTYPE.CHEMICAL
//   inst.components.fueled.fueltype = 'CHEMICAL';
//   // Lua 1113: inst.components.fueled.secondaryfueltype = FUELTYPE.NIGHTMARE
//   inst.components.fueled.secondaryfueltype = 'NIGHTMARE';
//   // Lua 1114: inst.components.fueled.accepting = true
//   inst.components.fueled.accepting = true;
//   // Lua 1116: inst:AddComponent("hauntable")
//   addComponent(inst, 'hauntable', Hauntable);
//   // Lua 1117: inst.components.hauntable:SetHauntValue(TUNING.HAUNT_TINY)
//   inst.components.hauntable.SetHauntValue(1);
//   // Lua 1119: MakeMediumBurnable(inst)
//   MakeMediumBurnable(inst);
//   // Lua 1120: MakeMediumPropagator(inst)
//   MakeMediumPropagator(inst);
//   // Lua 1122: inst._chemical_level = inst.components.fueled.currentfuel
//   inst._chemical_level = inst.components.fueled.currentfuel;
//   // Lua 1123: inst._nightmare_level = 0
//   inst._nightmare_level = 0;
//   // Lua 1124: inst._horror_level = 0
//   inst._horror_level = 0;
//   // Lua 1126: inst.OnSave = Item_OnSave
//   inst.OnSave = Item_OnSave;
//   // Lua 1127: inst.OnLoad = Item_OnLoad
//   // JS draft: inst.OnLoad = Item_OnLoad;
//   TODO<void>(1127);
//   // Lua 1129: return inst
//   return inst;
// }

/** Lua 1133, and the range ring its deployhelper shows. */
export function winonaBatteryLowPrefabs(world: PrefabWorldContext) {
  const helperDefinition: PrefabEntityDefinition<BatteryHelperInstance> = {
    fn: CreateHelper,
    assets: { animationArchive: RING.archive, buildArchives: [RING.archive], bank: RING.bank },
    targetable: false,
    alwaysActive: true,
  };
  return {
    [WINONA_BATTERY_LOW_ID]: {
      ...buildingPrefab(
        { ...declaration, skinSymbols: CONFIG.skinSymbols },
        CONFIG.bank,
        CONFIG.physics.radius,
        (_, sprites) => fn(world, sprites),
      ),
      minimapIcon: CONFIG.minimap.icon,
    },
    [WINONA_BATTERY_LOW_HELPER_ID]: helperDefinition,
  };
}
