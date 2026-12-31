import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import {
  createEffect,
  createRenderEffect,
  createSignal,
  readonlySignal,
  type ReadonlySignal,
} from '@dontstarve-web/signals';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { CircuitNode } from '../../componets/src/circuitnode';
import { ColourAdder } from '../../componets/src/colouradder';
import { DeployHelper } from '../../componets/src/deployhelper';
import { Heater } from '../../componets/src/heater';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { PortableStructure } from '../../componets/src/portablestructure';
import { PowerLoad } from '../../componets/src/powerload';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { Workable } from '../../componets/src/workable';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { AllPlayers } from './AllPlayers';
import { buildingPlacer, buildingPrefab, SaveBuilding } from './building';
import type { BuildingPlacerSpec } from './buildingPlacer';
import { addComponent, removeComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { WINONA_SPOTLIGHT_CONFIG as CONFIG } from './generated/winona_spotlight.schema';
import type * as Lua from './generated/winona_spotlight.schema';
import { WINONA_SPOTLIGHT_ITEM_CONFIG } from './generated/winona_spotlight_item.schema';
import {
  createArchiveEntity,
  GetTaskRemaining,
  POPULATING,
  PrefabInstance,
  type EntityTask,
  type PrefabEntityDefinition,
} from './prefabInstance';
import { ErodeAway } from './simutil';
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
import type { ReadonlyVector3 } from './transform';
import { BatteryHelperInstance, OnUpdatePlacerHelper } from './winona_battery_low';
import { WINONA_BATTERY_SPARKS_ID } from './winona_battery_sparks';
import type { PrefabWorldContext } from './worldContext';

/**
 * Ported from prefabs/winona_spotlight.lua: Winona's Spotlight, its head with the shaft of light, and the light it casts.
 * Its folded item is winona_spotlight_item.ts. _lightdist, _curlightdist, RADIUS, MIN_RANGE and MAX_RANGE are in DST
 * units, as saved and as the tilt's constants are; they are scaled where they meet the world.
 */
export const WINONA_SPOTLIGHT_ID = CONFIG.prefab;
export const WINONA_SPOTLIGHT_HEAD_ID = CONFIG.head.prefab;
/** CreateLight's, CreatePlacerBatteryRing's and CreatePlacerRing's CreateEntity(), which have no prefab name of their own. */
export const WINONA_SPOTLIGHT_LIGHT_ID = 'winona_spotlight_light';
export const WINONA_SPOTLIGHT_BATTERY_RING_ID = 'winona_spotlight_battery_ring';
export const WINONA_SPOTLIGHT_HELPER_ID = 'winona_spotlight_helper';
const SHAFT_ID = 'winona_spotlight_light_shaft';

const { clips: CLIPS, build: BUILD, batteryRing: BATTERY_RING, helper: RING } = CONFIG;
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(CLIPS).map(({ name, frames }) => [name, Math.round(frames / CONFIG.clipSeconds[name])]),
);
const declaration = definitions.animatedBuildings[WINONA_SPOTLIGHT_ID];
const DEGREES = Math.PI / 180;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** What OnSave adds to the building record; `power` is in milliseconds. */
export interface WinonaSpotlightSave {
  lightdist?: number;
  lightdir?: number;
  power?: number;
  heated?: true;
  ranged?: true;
  engineerid?: string;
  destroyed?: true;
}

/** CreateLight's inst. */
export class WinonaSpotlightLightInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { heater?: Heater };
  _heated = false;
  /** inst.Light's settings and whether it is enabled. */
  radius: number = CONFIG.range.radius;
  intensity: number = CONFIG.light.intensity;
  enabled = false;
}

/** headfn's inst. */
export class WinonaSpotlightHeadInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { colouradder: ColourAdder };
  _tilt = 1;
  lightshaft!: PrefabInstance;
}

/** prefabs/winona_spotlight.lua `inst`. Its net variables are plain fields: there is one simulation. */
export class WinonaSpotlightInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    deployhelper: DeployHelper<WinonaSpotlightInstance>;
    /** Gone once burnt, as is its portablestructure. */
    updatelooper?: UpdateLooper;
    portablestructure?: PortableStructure<WinonaSpotlightInstance>;
    inspectable: Inspectable;
    colouradder: ColourAdder;
    lootdropper: LootDropper;
    workable: Workable<WinonaSpotlightInstance>;
    circuitnode: CircuitNode<WinonaSpotlightInstance>;
    powerload: PowerLoad;
  };
  declare SoundEmitter: SoundEmitter;
  _lightinst!: WinonaSpotlightLightInstance;
  _headinst!: WinonaSpotlightHeadInstance;
  _lightdir = 0;
  _lightdist = 0;
  _lightoffset = 0;
  _curlightdir?: number;
  _curlightdist?: number;
  RADIUS: number = CONFIG.range.radius;
  MIN_RANGE: number = CONFIG.range.min;
  MAX_RANGE: number = CONFIG.range.max;
  _heated = false;
  _ranged = false;
  _engineerid?: string;
  /** inst:StopWatchingWorldState("issummer", OnIsSummer) while inst._heatwatcher. */
  _heatwatcher?: () => void;
  /** inst:StopWatchingWorldState of what OnIsDarkOrCold watches. */
  stopWatchingDark?: () => void;
  helper?: PrefabInstance;
  _ledblinkdelay?: number;
  _updatedelay?: number;
  _target?: PrefabInstance;
  _humtask?: EntityTask;
  _turnofftask?: EntityTask;
  _powertask?: EntityTask;
  _inittask?: EntityTask;
  _wired?: true;
  _flash?: number;
  destroyed?: true;
  /** RemoveEventCallback("animover", OnBuilt3) and OnDeath2. */
  stopBuilt3?: () => void;
  stopDeath2?: () => void;

  /** Lua 892-894: `local function AddBatteryPower`, which the generators of its circuit call. */
  // conventions-allow instance-method: inst.AddBatteryPower, which winona_battery_low.lua calls on any node.
  AddBatteryPower(power: number): void {
    AddBatteryPower(this, power);
  }
}

/** inst:WatchWorldState(var, fn): `fn` runs when the value changes, until the returned stop or the entity's removal. */
function WatchWorldState<T>(inst: PrefabInstance, state: ReadonlySignal<T>, fn: (value: T) => void): () => void {
  let last = state.value;
  const stop = createEffect(() => {
    const value = state.get();
    if (value !== last) {
      last = value;
      fn(value);
    }
  });
  inst.onRemove(stop);
  return stop;
}

//--------------------------------------------------------------------------

/** Lua 33-48: `local function OnIsSummer`. */
const OnIsSummer: Lua.OnIsSummer = (inst, issummer) => {
  if (issummer) {
    Light_RemoveHeat(inst._lightinst);
    Head_SetHeated(inst._headinst, false);
  } else {
    Light_AddHeat(inst._lightinst);
    Head_SetHeated(inst._headinst, true);
  }
};

/** Lua 51-57: `local function StartHeatWatcher`. */
const StartHeatWatcher: Lua.StartHeatWatcher = inst => {
  if (!inst._heatwatcher) {
    inst._heatwatcher = WatchWorldState(inst, TheWorld.state.issummer, issummer => OnIsSummer(inst, issummer));
    OnIsSummer(inst, TheWorld.state.issummer.value);
  }
};

/** Lua 60-66: `local function StopHeatWatcher`. */
const StopHeatWatcher: Lua.StopHeatWatcher = inst => {
  if (inst._heatwatcher) {
    inst._heatwatcher();
    inst._heatwatcher = undefined;
    OnIsSummer(inst, true); //force disable heat
  }
};

/** Lua 69-85: `local function ApplySkillBonuses`. */
const ApplySkillBonuses: Lua.ApplySkillBonuses = inst => {
  // Lua 70-74
  if (inst._heated) {
    StartHeatWatcher(inst);
  } else {
    StopHeatWatcher(inst);
  }
  // Lua 76-84
  const range = inst._ranged ? CONFIG.rangeUpgraded : CONFIG.range;
  inst.RADIUS = range.radius;
  inst.MIN_RANGE = range.min;
  inst.MAX_RANGE = range.max;
  Light_SetRadius(inst._lightinst, inst.RADIUS);
};

/** Lua 87-100: `local function ConfigureSkillTreeUpgrades`. */
const ConfigureSkillTreeUpgrades: Lua.ConfigureSkillTreeUpgrades = (inst, builder) => {
  const skilltreeupdater = builder?.components.skilltreeupdater;

  const heated = skilltreeupdater?.IsActivated('winona_spotlight_heated') ?? false;
  const ranged = skilltreeupdater?.IsActivated('winona_spotlight_range') ?? false;

  const dirty = inst._heated !== heated || inst._ranged !== ranged;

  inst._heated = heated;
  inst._ranged = ranged;
  inst._engineerid = builder?.hasTag('handyperson') ? (builder as { userid?: string }).userid : undefined;

  return dirty;
};

//--------------------------------------------------------------------------

/** Lua 104. */
const PLACER_SCALE = RING.scale[0];

/** What CreatePlacerBatteryRing and CreatePlacerRing share. SetCanSleep(false) is alwaysActive in their definitions. */
function declareRing(inst: PrefabInstance): void {
  inst.persists = false;
  for (const tag of RING.tags) {
    inst.addTag(tag);
  }
  inst.sprite.setLightOverride(1);
  inst.sprite.setGround(0);
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(-0.5);
  inst.AnimState.SetScale(PLACER_SCALE, PLACER_SCALE);
}

/** Lua 123-147: `local function CreatePlacerBatteryRing`. OnUpdatePlacerHelper (Lua 106-121) is the generator's. */
const CreatePlacerBatteryRing: Lua.CreatePlacerBatteryRing = () => {
  const { name } = BATTERY_RING.clips.idle_small;
  const inst = new BatteryHelperInstance(WINONA_SPOTLIGHT_BATTERY_RING_ID, new SpriteState({ name, held: true }));
  inst.AnimState.PlayAnimation(name);
  declareRing(inst);
  return inst;
};

/** Lua 149-176: `local function CreatePlacerRing`. */
const CreatePlacerRing = (position: ReadonlyVector3): PrefabInstance => {
  const { name } = RING.clips.idle;
  const inst = new PrefabInstance(WINONA_SPOTLIGHT_HELPER_ID, new SpriteState({ name, held: true }));
  inst.AnimState.PlayAnimation(name);
  inst.AnimState.SetAddColour(0, 0.2, 0.5, 0);
  declareRing(inst);
  // Lua 173
  SpawnPrefab(WINONA_SPOTLIGHT_BATTERY_RING_ID, position)!.entityParent = inst;
  return inst;
};

/** Lua 178-204: `local function OnEnableHelper`. */
const OnEnableHelper: Lua.OnEnableHelper = (inst, enabled, recipename, placerinst) => {
  if (enabled) {
    if (inst.helper === undefined && inst.hasTag('HAMMER_workable') && !inst.hasTag('burnt')) {
      if (recipename === 'winona_spotlight' || placerinst?.prefab === 'winona_spotlight_item_placer') {
        // Lua 182-183
        inst.helper = SpawnPrefab(WINONA_SPOTLIGHT_HELPER_ID, inst.getPosition())!;
        inst.helper.entityParent = inst;
      } else {
        // Lua 185-186
        const helper = SpawnPrefab(WINONA_SPOTLIGHT_BATTERY_RING_ID, inst.getPosition()) as BatteryHelperInstance;
        inst.helper = helper;
        helper.entityParent = inst;
        // Lua 187-197
        if (
          placerinst &&
          (placerinst.prefab === 'winona_battery_low_item_placer' ||
            placerinst.prefab === 'winona_battery_high_item_placer' ||
            recipename === 'winona_battery_low' ||
            recipename === 'winona_battery_high')
        ) {
          addComponent(helper, 'updatelooper', UpdateLooper).AddOnUpdateFn(OnUpdatePlacerHelper);
          helper.placerinst = placerinst;
          OnUpdatePlacerHelper(helper);
        }
      }
    }
  } else if (inst.helper !== undefined) {
    // Lua 201-202
    inst.helper.remove();
    inst.helper = undefined;
  }
};

/** Lua 206-210: `local function OnStartHelper`. */
const OnStartHelper: Lua.OnStartHelper = inst => {
  if (inst.AnimState.IsCurrentAnimation(CLIPS.place.name)) {
    inst.components.deployhelper.StopHelper();
  }
};

//--------------------------------------------------------------------------

/** Lua 214. */
const TILTS = ['', '_tilt1', '_tilt2'];

/** Lua 216-231: `local function SetHeadTilt`. */
const SetHeadTilt: Lua.SetHeadTilt = (headinst, tilt, lightenabled) => {
  headinst._tilt = tilt;
  TILTS.forEach((v, i) => {
    if (i + 1 === tilt) {
      headinst.AnimState.Show(`light${v}`);
      if (lightenabled) {
        headinst.AnimState.Show(`light_shaft${v}`);
      } else {
        headinst.AnimState.Hide(`light_shaft${v}`);
      }
    } else {
      headinst.AnimState.Hide(`light${v}`);
      headinst.AnimState.Hide(`light_shaft${v}`);
    }
  });
};

/** Lua 233-234. */
const LED_BLINK_DELAY = 1.5;
const LED_BLINK_TIME = 0.75;

/** Lua 236-254: `local function SetLedEnabled`. */
const SetLedEnabled: Lua.SetLedEnabled = (inst, enabled) => {
  const { AnimState } = inst._headinst;
  if (enabled) {
    AnimState.OverrideSymbol('led_off', BUILD, 'led_on');
    AnimState.SetSymbolBloom('led_off');
    AnimState.SetSymbolLightOverride('led_off', 0.5);
    AnimState.SetSymbolLightOverride('led_parts', 0.24);
    AnimState.SetSymbolLightOverride('light_base', 0.08);
    AnimState.SetSymbolLightOverride('bracket1', 0.04);
    AnimState.SetSymbolLightOverride('bracket2', 0.04);
  } else {
    AnimState.ClearOverrideSymbol('led_off');
    AnimState.ClearSymbolBloom('led_off');
    AnimState.SetSymbolLightOverride('led_off', 0);
    AnimState.SetSymbolLightOverride('led_parts', 0);
    AnimState.SetSymbolLightOverride('light_base', 0);
    AnimState.SetSymbolLightOverride('bracket1', 0);
    AnimState.SetSymbolLightOverride('bracket2', 0);
  }
};

/** Lua 256-259: `local function SetLedStatusOn`. */
const SetLedStatusOn: Lua.SetLedStatusOn = inst => {
  inst._ledblinkdelay = undefined;
  SetLedEnabled(inst, true);
};

/** Lua 261-264: `local function SetLedStatusOff`. */
const SetLedStatusOff: Lua.SetLedStatusOff = inst => {
  inst._ledblinkdelay = undefined;
  SetLedEnabled(inst, false);
};

/** Lua 266-271: `local function SetLedStatusBlink`. */
const SetLedStatusBlink: Lua.SetLedStatusBlink = (inst, initialon) => {
  if (inst._ledblinkdelay === undefined) {
    inst._ledblinkdelay = initialon ? -LED_BLINK_TIME : LED_BLINK_DELAY;
    SetLedEnabled(inst, initialon);
  }
};

//--------------------------------------------------------------------------

/** tuning.lua 7284: SKILLS.WINONA.SPOTLIGHT_HEAT_VALUE. */
const SPOTLIGHT_HEAT_VALUE = 60;

/** Lua 275-287: `local function _DoEnableHeat_Server`. */
const _DoEnableHeat_Server: Lua._DoEnableHeat_Server = (inst, enable) => {
  if (enable) {
    if (inst.components.heater === undefined) {
      const heater = addComponent(inst, 'heater', Heater);
      heater.SetHeat(SPOTLIGHT_HEAT_VALUE);
      heater.SetShouldFalloff(false);
      // The Lua reads inst.RADIUS, which the light never has: no cutoff until Light_SetRadius gives one.
      heater.SetHeatRadiusCutoff(undefined);
    }
  } else if (inst.components.heater !== undefined) {
    removeComponent(inst, 'heater');
  }
};

// Not ported (Lua 289-295): _DoEnableHeat_Client, the client's copy of the heater's tag; there is no client.
// const _DoEnableHeat_Client: Lua._DoEnableHeat_Client = (inst, enable) => {
//   if (enable) {
//     inst.addTag('HASHEATER');
//   } else {
//     inst.removeTag('HASHEATER');
//   }
// };

/** inst.Light as declared now. */
function applyLight(inst: WinonaSpotlightLightInstance): void {
  const { falloff, colour } = CONFIG.light;
  inst.light.set(
    inst.enabled ? { radius: dstUnitsToWorld(inst.radius), intensity: inst.intensity, falloff, colour } : null,
  );
}

/** Lua 297-300: `local function Light_TurnOn`. */
const Light_TurnOn: Lua.Light_TurnOn = inst => {
  inst.enabled = true;
  applyLight(inst);
  _DoEnableHeat_Server(inst, inst._heated);
};

/** Lua 302-305: `local function Light_TurnOff`. */
const Light_TurnOff: Lua.Light_TurnOff = inst => {
  inst.enabled = false;
  applyLight(inst);
  _DoEnableHeat_Server(inst, false);
};

/** Lua 307-310: `local function Light_AddHeat`. */
const Light_AddHeat: Lua.Light_AddHeat = inst => {
  inst._heated = true;
  _DoEnableHeat_Server(inst, inst.enabled);
};

/** Lua 312-315: `local function Light_RemoveHeat`. */
const Light_RemoveHeat: Lua.Light_RemoveHeat = inst => {
  inst._heated = false;
  _DoEnableHeat_Server(inst, false);
};

/** Lua 317-322: `local function Light_SetRadius`. */
const Light_SetRadius: Lua.Light_SetRadius = (inst, radius) => {
  inst.radius = radius;
  applyLight(inst);
  inst.components.heater?.SetHeatRadiusCutoff(radius);
};

/** Lua 324-330. */
const LIGHT_EASING = 0.2;
const UPDATE_TARGET_PERIOD = 0.5;
const LIGHT_INTENSITY_MAX = CONFIG.light.intensity;
const LIGHT_INTENSITY_DELTA = -0.1;
const LIGHT_OVERRIDE_LIGHTSHAFT = CONFIG.head.shaft.lightOverride;
const LIGHT_OVERRIDE_HEAD = 0.3;
const LIGHT_OVERRIDE_BASE = 0.25;

/** Lua 332-359: `local function CreateLight`. Its settings are the fields it starts with; SetCanSleep(false) is alwaysActive. */
const CreateLight: Lua.CreateLight = () => {
  const inst = new WinonaSpotlightLightInstance(WINONA_SPOTLIGHT_LIGHT_ID, new SpriteState({ name: '' }));
  for (const tag of CONFIG.light.tags) {
    inst.addTag(tag);
  }
  inst.persists = false;
  return inst;
};

/** Lua 361. */
const GLOBAL_TARGETS = new WeakMap<PrefabInstance, { count: number; readonly lights: Set<WinonaSpotlightInstance> }>();

/** Lua 363-385: `local function SetTarget`. */
const SetTarget: Lua.SetTarget = (inst, target) => {
  if (inst._target !== target) {
    if (inst._target !== undefined) {
      const t = GLOBAL_TARGETS.get(inst._target)!;
      if (t.count > 1) {
        t.count = t.count - 1;
        t.lights.delete(inst);
      } else {
        GLOBAL_TARGETS.delete(inst._target);
      }
    }
    inst._target = target;
    if (target !== undefined) {
      const t = GLOBAL_TARGETS.get(target);
      if (t === undefined) {
        GLOBAL_TARGETS.set(target, { count: 1, lights: new Set([inst]) });
      } else {
        t.lights.add(inst);
        t.count = t.count + 1;
      }
    }
  }
};

/** Lua 387-390: `local function HasOtherLight`. */
const HasOtherLight: Lua.HasOtherLight = (inst, target) => {
  const t = GLOBAL_TARGETS.get(target);
  return t !== undefined && (t.lights.has(inst) ? t.count - 1 : t.count) > 0;
};

/** GetDistanceSqToPoint, in DST units. */
const distsqTo = (inst: WinonaSpotlightInstance, target: PrefabInstance): number =>
  target.GetDistanceSqToInst(inst) / dstUnitsToWorld(1) ** 2;

const IsAlive = (v: PrefabInstance): boolean => !(v.components.health!.IsDead() || v.hasTag('playerghost'));

/** Lua 392-450: `local function UpdateTarget`. */
const UpdateTarget: Lua.UpdateTarget = inst => {
  // Lua 393-398
  const maxrangesq = inst.MAX_RANGE * inst.MAX_RANGE;
  const startrange = inst.MAX_RANGE + inst.RADIUS + 4;
  let rangesq = startrange * startrange;
  let targetIsAlive: boolean | undefined;
  let targetHasOtherLight: boolean | undefined;
  // Lua 399-416
  if (inst._target !== undefined) {
    if (!(inst._target.isValid() && inst._target.IsVisible())) {
      SetTarget(inst, undefined);
    } else {
      rangesq = distsqTo(inst, inst._target);
      const limit = inst.MAX_RANGE + inst.RADIUS + 16;
      if (rangesq >= limit * limit) {
        SetTarget(inst, undefined);
        rangesq = startrange * startrange;
      } else {
        targetIsAlive = IsAlive(inst._target);
        targetHasOtherLight = HasOtherLight(inst, inst._target);
        if (targetIsAlive && !targetHasOtherLight && rangesq < maxrangesq) {
          return;
        }
      }
    }
  }
  // Lua 417-449
  for (const v of AllPlayers) {
    if (v !== inst._target && v.IsVisible()) {
      const isalive = IsAlive(v);
      const hasotherlight = HasOtherLight(inst, v);
      let maxdistsq: number | undefined;
      if (inst._target === undefined) {
        maxdistsq = rangesq;
      } else if (!hasotherlight) {
        if ((isalive && !targetIsAlive) || targetHasOtherLight) {
          maxdistsq = maxrangesq;
        } else if (isalive || !targetIsAlive) {
          maxdistsq = rangesq;
        }
      }
      if (maxdistsq !== undefined) {
        const distsq = distsqTo(inst, v);
        if (distsq < maxdistsq) {
          rangesq = distsq;
          SetTarget(inst, v);
          targetIsAlive = isalive;
          targetHasOtherLight = hasotherlight;
        }
      }
    }
  }
};

/** Lua 452-460: `local function UpdateLightValues`. The light is an entity at its own world position. */
const UpdateLightValues: Lua.UpdateLightValues = (inst, dir, dist) => {
  const offs = (inst._lightoffset * inst._lightoffset) / 49;
  dir = dir + offs * 15;
  dist = dist + offs;
  const theta = (dir + 90) * DEGREES;
  const { x, y, z } = inst.getPosition();
  const reach = dstUnitsToWorld(dist);
  inst._lightinst.setPosition(x + Math.sin(theta) * reach, y, z + Math.cos(theta) * reach);
  const k = clamp((dist - inst.MIN_RANGE) / (inst.MAX_RANGE - inst.MIN_RANGE), 0, 1);
  inst._lightinst.intensity = LIGHT_INTENSITY_MAX + k * k * LIGHT_INTENSITY_DELTA;
  applyLight(inst._lightinst);
};

/** Lua 462-511: `local function OnUpdateLightCommon`. */
const OnUpdateLightCommon: Lua.OnUpdateLightCommon = inst => {
  // Lua 463-465
  if (inst._lightoffset > 0) {
    inst._lightoffset = inst._lightoffset - 1;
  }

  // Lua 467
  const lightenabled = inst._lightdist > 0;

  // Lua 469-500
  if (inst._curlightdir === undefined) {
    if (!lightenabled) {
      return;
    }
    inst._curlightdir = inst._lightdir;
  } else {
    // Not ported (Lua 475-487): the client's prediction of the turn, corrected by _clientheadinst.
    // Lua 488-499
    let drot = inst._lightdir - inst._curlightdir;
    if (drot > 180) {
      drot = drot - 360;
    } else if (drot < -180) {
      drot = drot + 360;
    }
    inst._curlightdir = inst._curlightdir + drot * LIGHT_EASING;
    if (inst._curlightdir > 180) {
      inst._curlightdir = inst._curlightdir - 360;
    } else if (inst._curlightdir < -180) {
      inst._curlightdir = inst._curlightdir + 360;
    }
  }

  // Lua 502-506
  if (inst._curlightdist === undefined) {
    inst._curlightdist = Math.max(inst.MIN_RANGE, inst._lightdist);
  } else {
    inst._curlightdist =
      inst._curlightdist * (1 - LIGHT_EASING) + Math.max(inst.MIN_RANGE, inst._lightdist) * LIGHT_EASING;
  }

  // Lua 508-510
  if (lightenabled) {
    UpdateLightValues(inst, inst._curlightdir, inst._curlightdist);
  }
};

// Not ported (Lua 513-532): the client's update and its answer to the "lightdistdirty" net event; there is no client.
// /** Lua 513-521: `local function OnUpdateLightClient`. */
// export function OnUpdateLightClient(inst: PrefabInstance): void {
//   void [inst];
//   if (
//     // Lua 514: inst.components.updatelooper ~= nil
//     inst.components.updatelooper !== undefined
//   ) {
//     if (
//       // Lua 515: inst:HasTag("burnt")
//       inst.hasTag('burnt')
//     ) {
//       // Lua 516: inst:RemoveComponent("updatelooper")
//       removeComponent(inst, 'updatelooper');
//     } else {
//       // Lua 518: OnUpdateLightCommon(inst)
//       // JS draft: OnUpdateLightCommon(inst);
//       TODO<void>(518);
//     }
//   }
// }

// /** Lua 523-532: `local function OnLightDistDirty`. */
// export function OnLightDistDirty(inst: PrefabInstance): void {
//   void [inst];
//   if (
//     // Lua 524: inst._lightdist:value() > 0
//     // JS draft: (inst._lightdist.value() > 0)
//     TODO<number>(524) > 0
//   ) {
//     // Lua 525: inst._lightinst:TurnOn()
//     // JS draft: inst._lightinst.TurnOn();
//     TODO<void>(525);
//     if (
//       // Lua 526: inst._curlightdir == nil
//       // JS draft: (inst._curlightdir === undefined)
//       TODO<unknown>(526) === undefined
//     ) {
//       // Lua 527: OnUpdateLightClient(inst)
//       // JS draft: OnUpdateLightClient(inst);
//       TODO<void>(527);
//     }
//   } else {
//     // Lua 530: inst._lightinst:TurnOff()
//     // JS draft: inst._lightinst.TurnOff();
//     TODO<void>(530);
//   }
// }

/** Lua 534-537: `local function OnStartHum`. */
const OnStartHum: Lua.OnStartHum = inst => {
  inst._humtask = undefined;
  inst.SoundEmitter.PlaySound('dontstarve/common/together/spot_light/on_hum_LP', 'humloop');
};

/** Lua 539-550: `local function EnableHum`. */
const EnableHum: Lua.EnableHum = (inst, enable) => {
  if (enable) {
    if (inst._humtask === undefined) {
      inst._humtask = inst.DoTaskInTime(0, OnStartHum);
    }
  } else if (inst._humtask !== undefined) {
    inst._humtask.Cancel();
    inst._humtask = undefined;
  } else {
    inst.SoundEmitter.KillSound('humloop');
  }
};

/** Lua 552-554: `local function NotifyCircuitChanged`. */
const NotifyCircuitChanged: Lua.NotifyCircuitChanged = (_inst, node) => {
  node.PushEvent('engineeringcircuitchanged');
};

/** Lua 556-559: `local function OnCircuitChanged`. */
const OnCircuitChanged: Lua.OnCircuitChanged = inst => {
  //Notify other connected batteries
  inst.components.circuitnode.ForEachNode(NotifyCircuitChanged);
};

/** Lua 561-595: `local function EnableLight`. */
const EnableLight: Lua.EnableLight = (inst, enable) => {
  if (!enable) {
    if (inst._lightdist > 0) {
      // Lua 564-568
      SetHeadTilt(inst._headinst, inst._headinst._tilt, false);
      inst._headinst.AnimState.ClearBloomEffectHandle();
      inst._headinst.sprite.setLightOverride(0);
      inst.sprite.setLightOverride(0);
      Light_TurnOff(inst._lightinst);
      inst._lightdist = 0;
      // Lua 570-572
      if (!inst.hasTag('NOCLICK')) {
        inst.SoundEmitter.PlaySound('dontstarve/common/together/spot_light/electricity');
      }
      // Lua 573-576
      EnableHum(inst, false);
      SetLedStatusBlink(inst, false);
      inst.components.powerload.SetLoad(CONFIG.powerload.off, true);
      OnCircuitChanged(inst);
    }
  } else if (inst._lightdist <= 0) {
    // Lua 579-582
    if (inst.AnimState.IsCurrentAnimation(CLIPS.place.name)) {
      inst.AnimState.PlayAnimation(CLIPS.idle.name, true);
      inst._headinst.AnimState.PlayAnimation(CLIPS.idle.name, true);
    }
    // Lua 583-593
    SetHeadTilt(inst._headinst, inst._headinst._tilt, true);
    inst._headinst.AnimState.SetBloomEffectHandle();
    inst._headinst.sprite.setLightOverride(LIGHT_OVERRIDE_HEAD);
    inst.sprite.setLightOverride(LIGHT_OVERRIDE_BASE);
    Light_TurnOn(inst._lightinst);
    inst._lightdist = inst.MIN_RANGE;
    inst.SoundEmitter.PlaySound('dontstarve/common/together/spot_light/on');
    EnableHum(inst, true);
    SetLedStatusOn(inst);
    inst.components.powerload.SetLoad(CONFIG.powerload.on);
    OnCircuitChanged(inst);
  }
};

/** Lua 597-644: `local function OnUpdateLightServer`. */
const OnUpdateLightServer: Lua.OnUpdateLightServer = (inst, dt) => {
  // Lua 598-612
  if (inst._ledblinkdelay !== undefined) {
    if (inst._ledblinkdelay >= 0) {
      if (inst._ledblinkdelay > dt) {
        inst._ledblinkdelay = inst._ledblinkdelay - dt;
      } else {
        inst._ledblinkdelay = -LED_BLINK_TIME;
        SetLedEnabled(inst, true);
      }
    } else if (inst._ledblinkdelay < -dt) {
      inst._ledblinkdelay = inst._ledblinkdelay + dt;
    } else {
      inst._ledblinkdelay = LED_BLINK_DELAY;
      SetLedEnabled(inst, false);
    }
  }

  // Lua 614-622
  if (inst._updatedelay !== undefined) {
    if (inst._updatedelay > 0) {
      inst._updatedelay = inst._updatedelay - dt;
    } else {
      UpdateTarget(inst);
      inst._updatedelay = UPDATE_TARGET_PERIOD;
      EnableLight(inst, inst._target !== undefined);
    }
  }

  // Lua 624-633
  const lightenabled = inst._lightdist > 0;
  if (lightenabled && inst._target) {
    if (inst._target.isValid()) {
      inst._lightdir = inst.GetAngleToPoint(inst._target.getPosition());
      inst._lightdist = clamp(Math.sqrt(distsqTo(inst, inst._target)), inst.MIN_RANGE, inst.MAX_RANGE);
    } else {
      SetTarget(inst, undefined);
      EnableLight(inst, false);
    }
  }
  // Lua 634-643
  OnUpdateLightCommon(inst);
  if (inst._curlightdir !== undefined) {
    const { _headinst } = inst;
    _headinst.SetEightFaced();
    _headinst.setRotation(inst._curlightdir);
    const range = inst.MAX_RANGE - inst.MIN_RANGE;
    const tilt = (inst._curlightdist! - inst.MIN_RANGE) / range;
    const t1 = _headinst._tilt > 1 ? 0.3 + 3 / range : 0.3;
    const t2 = _headinst._tilt > 2 ? 0.003 + 1.5 / range : 0.003;
    SetHeadTilt(_headinst, tilt > t1 ? 1 : tilt > t2 ? 2 : 3, lightenabled);
  }
};

/** Lua 646-662: `local function EnableTargetSearch`. */
const EnableTargetSearch: Lua.EnableTargetSearch = (inst, enable) => {
  if (inst._turnofftask) {
    inst._turnofftask.Cancel();
    inst._turnofftask = undefined;
  }
  if (!enable) {
    inst._updatedelay = undefined;
    SetTarget(inst, undefined);
    EnableLight(inst, false);
  } else if (inst._updatedelay === undefined) {
    if (!inst.IsAsleep()) {
      inst._updatedelay = 0;
      OnUpdateLightServer(inst, 0);
    }
    inst._updatedelay = Math.random() * UPDATE_TARGET_PERIOD;
  }
};

/** Lua 664-672: `local function OnIsDarkOrCold`. */
const OnIsDarkOrCold: Lua.OnIsDarkOrCold = inst => {
  const { state } = TheWorld;
  if ((state.isnight.value && !state.isfullmoon.value) || (inst._heated && state.iswinter.value)) {
    EnableTargetSearch(inst, true);
  } else if (inst._turnofftask === undefined) {
    inst._turnofftask = inst.DoTaskInTime(2 + Math.random() * 0.5, inst => EnableTargetSearch(inst, false));
  }
};

/** Lua 674-702: `local function SetPowered`. */
const SetPowered: Lua.SetPowered = (inst, powered, duration) => {
  if (!powered) {
    // Lua 676-682
    if (inst._powertask) {
      inst._powertask.Cancel();
      inst._powertask = undefined;
      inst.stopWatchingDark?.();
      inst.stopWatchingDark = undefined;
    }
    // Lua 683-684
    EnableTargetSearch(inst, false);
    SetLedStatusOff(inst);
  } else {
    // Lua 686-700
    const waspowered = inst._powertask !== undefined;
    const remaining = waspowered ? GetTaskRemaining(inst._powertask) : 0;
    if (duration! > remaining) {
      inst._powertask?.Cancel();
      inst._powertask = inst.DoTaskInTime(duration!, inst => SetPowered(inst, false, undefined));
      if (!waspowered) {
        const { state } = TheWorld;
        const stops = [state.isnight, state.isfullmoon, state.iswinter].map(watched =>
          WatchWorldState(inst, watched, () => OnIsDarkOrCold(inst)),
        );
        inst.stopWatchingDark = () => stops.forEach(stop => stop());
        SetLedStatusBlink(inst, true);
        OnIsDarkOrCold(inst);
      }
    }
  }
};

/** Lua 704-708: `local function OnEntitySleep`. */
const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.components.updatelooper!.RemoveOnUpdateFn(OnUpdateLightServer);
  SetTarget(inst, undefined);
  EnableLight(inst, false);
};

/** Lua 710-712: `local function OnEntityWake`. */
const OnEntityWake: Lua.OnEntityWake = inst => {
  inst.components.updatelooper!.AddOnUpdateFn(OnUpdateLightServer);
};

/** Lua 714-716: `local function OnRemoveEntity`. */
const OnRemoveEntity: Lua.OnRemoveEntity = inst => {
  SetTarget(inst, undefined);
};

//--------------------------------------------------------------------------

/** Lua 720-732: `local function OnBuilt2`. */
const OnBuilt2: Lua.OnBuilt2 = inst => {
  if (inst.components.workable.CanBeWorked()) {
    inst.removeTag('NOCLICK');
    if (!inst.hasTag('burnt')) {
      inst.components.circuitnode.ConnectTo('engineeringbattery');
      // Not ported (Lua 725-729): node:OnUsedIndirectly(doer), which spends the skills' elemental fuel of the generators.
      //   if doer and doer:IsValid() then
      //     inst.components.circuitnode:ForEachNode(function(inst, node)
      //       node:OnUsedIndirectly(doer)
      //     end)
      //   end
    }
  }
};

/** Lua 734-740: `local function OnBuilt3`. */
const OnBuilt3: Lua.OnBuilt3 = inst => {
  inst.stopBuilt3?.();
  inst.stopBuilt3 = undefined;
  if (inst.AnimState.IsCurrentAnimation(CLIPS.place.name)) {
    inst.AnimState.PlayAnimation(CLIPS.idle.name, true);
    inst._headinst.AnimState.PlayAnimation(CLIPS.idle.name, true);
  }
};

/** Lua 742-763: `local function DoBuiltOrDeployed`. */
export const DoBuiltOrDeployed: Lua.DoBuiltOrDeployed = (inst, doer, fastforward, sound) => {
  // Lua 743-744
  ConfigureSkillTreeUpgrades(inst, doer);
  ApplySkillBonuses(inst);

  // Lua 746-749
  if (inst._inittask !== undefined) {
    inst._inittask.Cancel();
    inst._inittask = undefined;
  }
  // Lua 750-759
  inst.components.circuitnode.Disconnect();
  inst.addTag('NOCLICK');
  SetPowered(inst, false, undefined);
  inst._headinst.SetTwoFaced();
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst._headinst.AnimState.PlayAnimation(CLIPS.place.name);
  if (fastforward > 0) {
    inst.AnimState.SetFrame(fastforward);
    inst._headinst.AnimState.SetFrame(fastforward);
  }
  // Lua 760-762
  inst.SoundEmitter.PlaySound(sound as SoundEventPath);
  inst.DoTaskInTime((37 - fastforward) * FRAMES, inst => OnBuilt2(inst, doer));
  inst.stopBuilt3?.();
  inst.stopBuilt3 = inst.ListenForEvent('animover', () => OnBuilt3(inst));
};

/** Lua 765-767: `local function OnBuilt`. */
const OnBuilt: Lua.OnBuilt = (inst, data) => {
  DoBuiltOrDeployed(inst, data?.builder, 0, 'dontstarve/common/together/spot_light/place');
};

//--------------------------------------------------------------------------

/** The names prefabskins.lua gives one skin as the structure's and as the item's: they share its build. */
export const spotlightItemSkin = (skin: string | undefined): string | undefined =>
  skin?.replace(CONFIG.prefab, WINONA_SPOTLIGHT_ITEM_CONFIG.prefab);
export const spotlightItemLinkedSkin = (skin: string | undefined): string | undefined =>
  skin?.replace(WINONA_SPOTLIGHT_ITEM_CONFIG.prefab, CONFIG.prefab);

/** Lua 771-781: `local function ChangeToItem`. */
const ChangeToItem: Lua.ChangeToItem = inst => {
  // Lua 772-773
  const item = SpawnPrefab(
    WINONA_SPOTLIGHT_ITEM_CONFIG.prefab,
    inst.getPosition(),
    spotlightItemSkin(inst.skinId),
  ) as ItemEntity;
  // Lua 774-776
  item.AnimState.PlayAnimation(CLIPS.collapse.name);
  item.AnimState.PushAnimation(CLIPS.idle_ground.name, false);
  item.SoundEmitter!.PlaySound('meta4/winona_spotlight/collapse');
  // Lua 777-780
  if (inst._wired) {
    item.SoundEmitter!.PlaySound('dontstarve/common/together/spot_light/electricity', undefined, 0.5);
    SpawnPrefab(WINONA_BATTERY_SPARKS_ID, inst.getPosition());
  }
  return item;
};

/** Lua 783-790: `local function OnWorked`. */
const OnWorked: Lua.OnWorked = inst => {
  inst.AnimState.PlayAnimation(CLIPS.hit.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, true);
  inst._headinst.AnimState.PlayAnimation(CLIPS.hit.name);
  inst._headinst.AnimState.PushAnimation(CLIPS.idle.name, true);
  inst.SoundEmitter.PlaySound('dontstarve/common/together/catapult/hit');
  inst._lightoffset = 7;
};

/** Lua 792-806: `local function OnDeath2`. */
const OnDeath2: Lua.OnDeath2 = inst => {
  // Lua 793-799
  inst.stopDeath2?.();
  inst.stopDeath2 = undefined;
  inst.persists = false;
  inst.physics.SetActive(false);
  inst.components.lootdropper.DropLoot();
  inst.AnimState.SetSymbolLightOverride('sparks2', 0.3);
  inst.AnimState.PlayAnimation(CLIPS.death_pst.name);
  inst.SoundEmitter.PlaySound('dontstarve/common/together/spot_light/destroy');

  // Lua 801-803
  SpawnPrefab('collapse_small', inst.getPosition())?.SetMaterial('none');

  // Lua 805
  inst.DoTaskInTime(1, inst => ErodeAway(inst));
};

/** Lua 808-837: `local function OnWorkFinished`. */
const OnWorkFinished: Lua.OnWorkFinished = inst => {
  // Lua 809-812
  if (inst._inittask !== undefined) {
    inst._inittask.Cancel();
    inst._inittask = undefined;
  }
  // Lua 813-816
  inst.components.circuitnode.Disconnect();
  inst.components.powerload.SetLoad(0);
  inst.components.workable.SetWorkable(false);
  inst.addTag('NOCLICK');
  // Lua 817-822
  const { burnable } = inst.components;
  if (burnable !== undefined) {
    if (burnable.IsBurning()) {
      burnable.Extinguish();
    }
    burnable.canlight = false;
  }

  // Lua 824-827
  inst.destroyed = true;
  SetPowered(inst, false, undefined);
  inst._headinst.Hide();
  inst.AnimState.Show('light');

  // Lua 829-836
  if (!POPULATING) {
    inst.AnimState.SetSymbolLightOverride('sprk_1', 0.3);
    inst.AnimState.SetSymbolLightOverride('sprk_2', 0.3);
    inst.stopDeath2 = inst.ListenForEvent('animover', () => OnDeath2(inst));
    inst.AnimState.PlayAnimation(CLIPS.death.name);
  } else {
    OnDeath2(inst);
  }
};

/** Lua 839-852: `local function OnWorkedBurnt`. */
const OnWorkedBurnt: Lua.OnWorkedBurnt = inst => {
  // Lua 840-845
  inst.components.workable.SetWorkable(false);
  inst.addTag('NOCLICK');
  inst.persists = false;
  inst.physics.SetActive(false);
  inst.components.lootdropper.DropLoot();
  inst.AnimState.PlayAnimation(CLIPS.burntbreak.name);

  // Lua 847-849
  SpawnPrefab('collapse_small', inst.getPosition())?.SetMaterial('wood');

  // Lua 851
  inst.DoTaskInTime(1, inst => ErodeAway(inst));
};

/** Lua 854-876: `local function OnBurnt`. */
const OnBurnt: Lua.OnBurnt = inst => {
  // Lua 855-861
  DefaultBurntStructureFn(inst);

  SetPowered(inst, false, undefined);
  inst._headinst.Hide();

  removeComponent(inst, 'updatelooper');
  removeComponent(inst, 'portablestructure');

  // Lua 863-868
  inst.setRotation(inst._headinst.rotation);
  inst.OnEntityWake = undefined;
  inst.OnEntitySleep = undefined;

  inst.components.workable.SetOnWorkCallback(undefined);
  inst.components.workable.SetOnFinishCallback(OnWorkedBurnt);

  // Lua 870-875
  if (inst._inittask !== undefined) {
    inst._inittask.Cancel();
    inst._inittask = undefined;
  }
  inst.components.circuitnode.Disconnect();
  inst.components.powerload.SetLoad(0);
  // DefaultBurntStructureFn's last step.
  removeComponent(inst, 'burnable');
};

/** Lua 878-881: `local function OnDismantle`. */
const OnDismantle: Lua.OnDismantle = inst => {
  ChangeToItem(inst);
  inst.remove();
};

//--------------------------------------------------------------------------

/** Lua 885-890: `local function GetStatus`. The generated type lacks "BURNING", which no recorded call returned. */
const GetStatus = (inst: WinonaSpotlightInstance): ReturnType<Lua.GetStatus> | 'BURNING' =>
  inst.hasTag('burnt')
    ? 'BURNT'
    : inst.components.burnable?.IsBurning()
      ? 'BURNING'
      : inst._powertask === undefined
        ? 'OFF'
        : undefined;

/** Lua 892-894: `local function AddBatteryPower`. */
const AddBatteryPower: Lua.AddBatteryPower = (inst, power) => {
  SetPowered(inst, true, power);
};

/** Lua 896-906: `local function OnUpdateSparks`. */
const OnUpdateSparks: Lua.OnUpdateSparks = inst => {
  if (inst._flash! > 0) {
    const k = inst._flash! * inst._flash!;
    inst.components.colouradder.PushColour('wiresparks', 0.3 * k, 0.3 * k, 0, 0);
    inst._flash = inst._flash! - 0.15;
  } else {
    inst.components.colouradder.PopColour('wiresparks');
    inst._flash = undefined;
    inst.components.updatelooper!.RemoveOnUpdateFn(OnUpdateSparks);
  }
};

/** Lua 908-918: `local function DoWireSparks`. */
const DoWireSparks: Lua.DoWireSparks = inst => {
  inst.SoundEmitter.PlaySound('dontstarve/common/together/spot_light/electricity', undefined, 0.5);
  SpawnPrefab(WINONA_BATTERY_SPARKS_ID, inst.getPosition())?.AddFollower().FollowSymbol(inst, 'wire', 0, 0, 0);
  const { updatelooper } = inst.components;
  if (updatelooper !== undefined) {
    if (inst._flash === undefined) {
      updatelooper.AddOnUpdateFn(OnUpdateSparks);
    }
    inst._flash = 1;
    OnUpdateSparks(inst);
  }
};

/** Lua 920-933: `local function OnConnectCircuit`. */
const OnConnectCircuit: Lua.OnConnectCircuit = inst => {
  if (!inst._wired) {
    inst._wired = true;
    inst.AnimState.ClearOverrideSymbol('wire');
    // inst:GetSkinBuild(), which here is the skin's name
    const skin_build = inst.skinId;
    if (skin_build !== undefined) {
      inst.AnimState.OverrideItemSkinSymbol('wire', skin_build, 'wire', inst.entityId ?? '', BUILD);
    }
    if (!POPULATING) {
      DoWireSparks(inst);
    }
  }
  OnCircuitChanged(inst);
};

/** Lua 935-945: `local function OnDisconnectCircuit`. */
const OnDisconnectCircuit: Lua.OnDisconnectCircuit = inst => {
  if (inst.components.circuitnode.IsConnected()) {
    OnCircuitChanged(inst);
  } else if (inst._wired) {
    inst._wired = undefined;
    //This will remove mouseover as well (rather than just :Hide("wire"))
    inst.AnimState.OverrideSymbol('wire', BUILD, 'dummy');
    DoWireSparks(inst);
    SetPowered(inst, false, undefined);
  }
};

//--------------------------------------------------------------------------

/** Lua 949-968: `local function OnSave`, after the building save shape. */
const OnSave: Lua.OnSave = (inst, data) => {
  SaveBuilding(inst, data);
  let saved: WinonaSpotlightSave;
  if (inst.destroyed) {
    saved = { destroyed: true };
  } else if (inst.components.burnable?.IsBurning() || inst.hasTag('burnt')) {
    (data.building ??= {}).burnt = true;
    saved = inst.rotation !== 0 ? { lightdir: inst.rotation } : {};
  } else {
    saved = {
      ...(inst._lightdist > inst.MIN_RANGE ? { lightdist: inst._lightdist } : {}),
      ...(inst._lightdir !== 0 ? { lightdir: inst._lightdir } : {}),
      ...(inst._powertask !== undefined ? { power: Math.ceil(GetTaskRemaining(inst._powertask) * 1000) } : {}),

      //skilltree
      ...(inst._heated ? { heated: true } : {}),
      ...(inst._ranged ? { ranged: true } : {}),
      ...(inst._engineerid !== undefined ? { engineerid: inst._engineerid } : {}),
    };
  }
  if (Object.keys(saved).length > 0) {
    data.winonaSpotlight = saved;
  }
};

/** Lua 970-1023: `local function OnLoad`. With nothing of its own to save, the Lua's data is nil. */
const OnLoad: Lua.OnLoad = (inst, data) => {
  const saved = data.winonaSpotlight;
  if (saved !== undefined || data.building?.burnt) {
    if (saved?.destroyed) {
      // Lua 973
      OnWorkFinished(inst);
    } else if (data.building?.burnt) {
      // Lua 975-978
      inst.components.burnable!.onburnt!(inst);
      if (saved?.lightdir !== undefined) {
        inst.setRotation(saved.lightdir);
      }
    } else if (saved !== undefined) {
      //skilltree
      // Lua 981-984
      inst._heated = saved.heated ?? false;
      inst._ranged = saved.ranged ?? false;
      inst._engineerid = saved.engineerid;
      ApplySkillBonuses(inst);

      // Lua 986-991
      let dirty = false;
      if (saved.lightdir !== undefined && saved.lightdir !== inst._lightdir) {
        inst._lightdir = saved.lightdir;
        inst._curlightdir = saved.lightdir;
        dirty = true;
      }
      // Lua 992-994
      if (saved.power !== undefined) {
        AddBatteryPower(inst, Math.max(2 * FRAMES, saved.power / 1000));
      }
      // Lua 995-999
      if (
        saved.lightdist !== undefined &&
        saved.lightdist !== inst._lightdist &&
        saved.lightdist > inst.MIN_RANGE &&
        inst._lightdist > 0
      ) {
        inst._lightdist = saved.lightdist;
        inst._curlightdist = inst._curlightdist !== undefined ? saved.lightdist : undefined;
        dirty = true;
      }
      // Lua 1000-1008
      if (dirty) {
        if (inst._lightdist > 0) {
          UpdateLightValues(inst, inst._lightdir, inst._lightdist);
        } else if (inst._curlightdir !== undefined) {
          inst._headinst.SetEightFaced();
          inst._headinst.setRotation(inst._curlightdir);
          SetHeadTilt(inst._headinst, 3, false);
        }
      }
    }
  } else if (inst._lightdist <= 0 && inst._headinst._tilt === 1 && inst._headinst.rotation === 0) {
    //never been turned on
    inst._headinst.SetTwoFaced();
  }

  // Lua 1015-1018
  if (inst._inittask !== undefined) {
    inst._inittask.Cancel();
    inst._inittask = undefined;
  }
  // Lua 1019-1022
  if (inst.components.workable.CanBeWorked() && !inst.hasTag('burnt')) {
    //Enable connections, but leave the initial connection to batteries' OnPostLoad
    inst.components.circuitnode.ConnectTo(undefined);
  }
};

/** Lua 1025-1028: `local function OnInit`. */
const OnInit: Lua.OnInit = inst => {
  inst._inittask = undefined;
  inst.components.circuitnode.ConnectTo('engineeringbattery');
};

//--------------------------------------------------------------------------

/** The head's and the shaft's displays are attached for as long as they exist. */
const SHOWN = readonlySignal(createSignal(true));

function bindPlayback(inst: PrefabInstance, sprites: SpriteResources): void {
  const playback = new AnimPlayback(LENGTHS, event => inst.PushEvent(event), FRAME_RATES);
  inst.onRemove(() => playback.dispose());
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.AnimState.BindPlayback(playback);
}

/** Lua 1032-1180: `local function fn`. */
function fn(world: PrefabWorldContext, position: ReadonlyVector3, sprites: SpriteResources): WinonaSpotlightInstance {
  // Lua 1033-1039
  const inst = new WinonaSpotlightInstance(
    WINONA_SPOTLIGHT_ID,
    new SpriteState({ name: CONFIG.initialClip, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  // Lua 1041-1042: MakeObstaclePhysics is the definition's.
  // Lua 1044
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);

  // Lua 1046-1051
  inst.SetEightFaced();
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 1053-1066
  bindPlayback(inst, sprites);
  inst.AnimState.PlayAnimation(CONFIG.initialClip);
  for (const layer of CONFIG.hidden) {
    inst.AnimState.Hide(layer);
  }
  //disable mouseover over light_shaft (hidden layers still contribute to mouseover!)
  //This will remove mouseover as well (rather than just :Hide("wire"))
  for (const symbol of CONFIG.dummies) {
    inst.AnimState.OverrideSymbol(symbol, BUILD, 'dummy');
  }

  // Lua 1068: the icon is the definition's.

  // Lua 1070-1077
  inst._lightinst = SpawnPrefab(WINONA_SPOTLIGHT_LIGHT_ID, position) as WinonaSpotlightLightInstance;
  inst._lightinst.entityParent = inst;

  // Lua 1088-1097
  const deployhelper = addComponent(inst, 'deployhelper', DeployHelper<WinonaSpotlightInstance>);
  for (const recipe of CONFIG.deployhelper.recipes) {
    deployhelper.AddRecipeFilter(recipe);
  }
  for (const key of CONFIG.deployhelper.keys) {
    deployhelper.AddKeyFilter(key);
  }
  deployhelper.onenablehelper = (inst, enabled, recipename, placerinst) =>
    OnEnableHelper(inst, enabled, recipename, placerinst as PrefabInstance | undefined);
  deployhelper.onstarthelper = OnStartHelper;

  // Lua 1099
  addComponent(inst, 'updatelooper', UpdateLooper);

  // Not ported (Lua 1111-1112): scrapbook_specialinfo and scrapbook_anim, the scrapbook's.

  // Lua 1114-1117
  inst._headinst = headfn(inst, sprites);
  inst.highlightchildren = [inst._headinst];

  // Not ported (Lua 1119): inst._state = 1, which nothing reads.

  // Lua 1121-1128
  addComponent(inst, 'portablestructure', PortableStructure<WinonaSpotlightInstance>).SetOnDismantleFn(OnDismantle);
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);
  addComponent(inst, 'colouradder', ColourAdder).AttachChild(inst._headinst);

  // Lua 1130-1135
  addComponent(inst, 'lootdropper', LootDropper);
  const workable = addComponent(inst, 'workable', Workable<WinonaSpotlightInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnWorkCallback(OnWorked);
  workable.SetOnFinishCallback(OnWorkFinished);

  // Lua 1137-1146
  const circuitnode = addComponent(inst, 'circuitnode', CircuitNode<WinonaSpotlightInstance>);
  circuitnode.SetRange(CONFIG.circuitnode.range);
  circuitnode.SetFootprint(CONFIG.circuitnode.footprint);
  circuitnode.SetOnConnectFn(OnConnectCircuit);
  circuitnode.SetOnDisconnectFn(OnDisconnectCircuit);
  circuitnode.connectsacrossplatforms = CONFIG.circuitnode.connectsacrossplatforms;
  circuitnode.rangeincludesfootprint = CONFIG.circuitnode.rangeincludesfootprint;
  addComponent(inst, 'powerload', PowerLoad).SetLoad(CONFIG.powerload.off, true);

  // Lua 1148-1156
  inst.ListenForEvent('onbuilt', (_, data) => OnBuilt(inst, data as { builder?: PrefabInstance } | undefined));
  inst.ListenForEvent('engineeringcircuitchanged', () => OnCircuitChanged(inst));
  inst.onRemove(
    TheWorld.ListenForEvent('winona_spotlightskillchanged', user => {
      if (user.userid === inst._engineerid && !inst.hasTag('burnt')) {
        if (ConfigureSkillTreeUpgrades(inst, user)) {
          ApplySkillBonuses(inst);
        }
      }
    }),
  );

  // Lua 1158-1161
  MakeHauntableWork(inst);
  MakeMediumBurnable(inst, undefined, undefined, true);
  MakeMediumPropagator(inst);
  inst.components.burnable!.SetOnBurntFn(() => OnBurnt(inst));

  // Lua 1163-1168. inst.AddBatteryPower is the instance's.
  inst.OnLoad = (_, data) => OnLoad(inst, data);
  inst.OnSave = OnSave;
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  inst.OnRemoveEntity = OnRemoveEntity;

  // Lua 1178
  inst._inittask = inst.DoTaskInTime(0, OnInit);

  // prefabskin.lua winona_spotlight_init_fn / winona_spotlight_clear_fn: the head takes the same symbols of the skin.
  // The unwired base keeps its dummy wire, an override of its own that the skin's symbols do not replace.
  inst.onRemove(
    createRenderEffect(() => {
      inst._headinst.skinId = inst.sprite.skinId.get();
    }),
  );

  return inst;
}

//--------------------------------------------------------------------------

/** Lua 1184-1204: `local function CreateLightShaft`, the head's child, which takes the head as the chair's back does. */
const CreateLightShaft = (head: WinonaSpotlightHeadInstance, sprites: SpriteResources): PrefabInstance => {
  const { shaft } = CONFIG.head;
  const clip = { name: shaft.clip, billboard: true };
  const { instance: inst } = createArchiveEntity<PrefabInstance>(
    SHAFT_ID,
    sprites.archive(
      { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      { dynamicParent: true, pickable: false },
    ),
    clip,
    SHAFT_ID,
    inst => {
      for (const tag of shaft.tags) {
        inst.addTag(tag);
      }
      inst.persists = false;
      bindPlayback(inst, sprites);
      inst.AnimState.PlayAnimation(shaft.clip, true);
      inst.AnimState.SetBloomEffectHandle();
      inst.sprite.setLightOverride(LIGHT_OVERRIDE_LIGHTSHAFT);
    },
    head.status,
  );
  return inst;
};

/** Lua 1208-1215: `local function Head_SetHeated`. */
const Head_SetHeated: Lua.Head_SetHeated = (inst, heated) => {
  const anim = heated ? CLIPS.light_shimmer_heat.name : CLIPS.light_shimmer.name;
  if (!inst.lightshaft.AnimState.IsCurrentAnimation(anim)) {
    inst.lightshaft.AnimState.PlayAnimation(anim, true);
  }
};

// Not ported (Lua 1217-1226): the client's link from the replicated head to its parent; there is no client.
// /** Lua 1217-1226: `local function OnHeadEntityReplicated`. */
// export function OnHeadEntityReplicated(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 1218: local parent = inst.entity:GetParent()
//   let parent = inst.entityParent as PrefabInstance | undefined;
//   if (
//     // Lua 1219: parent ~= nil and parent.prefab == "winona_spotlight"
//     parent !== undefined &&
//     parent.prefab === 'winona_spotlight'
//   ) {
//     // Lua 1220: parent.highlightchildren = { inst }
//     TODO<void>(1220);
//     // Lua 1221: parent._clientheadinst = inst
//     // JS draft: parent._clientheadinst = inst;
//     TODO<void>(1221);
//     if (
//       // Lua 1222: parent._heated:value() and not TheWorld.state.issummer
//       // JS draft: parent._heated.value()
//       TODO<boolean>(1222) &&
//       !TheWorld.state.issummer.value
//     ) {
//       // Lua 1223: inst:SetHeated(true)
//       // JS draft: inst.SetHeated(true);
//       TODO<void>(1223);
//     }
//   }
// }

/**
 * Lua 1228-1273: `local function headfn`, for fn's SpawnPrefab("winona_spotlight_head") and entity:SetParent(inst.entity).
 * It is made as the spotlight's child, so it sleeps and wakes with it, and is drawn at its foot.
 */
function headfn(parent: WinonaSpotlightInstance, sprites: SpriteResources): WinonaSpotlightHeadInstance {
  const { head } = CONFIG;
  const clip = { name: head.initialClip, billboard: true };
  const inst = new WinonaSpotlightHeadInstance(
    WINONA_SPOTLIGHT_HEAD_ID,
    new SpriteState(clip),
    undefined,
    parent.status,
  );
  const { display } = createArchiveEntity(
    WINONA_SPOTLIGHT_HEAD_ID,
    sprites.archive(
      { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      { dynamicParent: true, pickable: false },
    ),
    { ...clip, instance: inst },
    WINONA_SPOTLIGHT_HEAD_ID,
    inst => {
      // Lua 1235-1238
      for (const tag of head.tags) {
        inst.addTag(tag);
      }
      inst.SetEightFaced();
      // Lua 1240-1247
      bindPlayback(inst, sprites);
      inst.AnimState.PlayAnimation(head.initialClip);
      for (const layer of head.hidden) {
        inst.AnimState.Hide(layer);
      }
      inst.sprite.setDepthOffset(head.finalOffset > 0);
      SetHeadTilt(inst, 1, false);
      // winona_spotlight_init_fn's OverrideItemSkinSymbol on inst._headinst.
      inst.sprite.setSkinSource({
        art: sprites.archives,
        archives: declaration.skinArchives,
        symbols: CONFIG.skinSymbols,
      });
      inst.persists = false;
    },
  );
  parent.AddChild(inst);
  parent.sprite.attachFx(WINONA_SPOTLIGHT_HEAD_ID, { sprite: inst.sprite, display, active: SHOWN, sortLayer: 2 });
  parent.onRemove(() => parent.sprite.detachFx(WINONA_SPOTLIGHT_HEAD_ID));

  // Lua 1253-1255
  inst.lightshaft = CreateLightShaft(inst, sprites);
  inst.AddChild(inst.lightshaft);
  inst.lightshaft.AddFollower().FollowSymbol(inst, head.shaft.symbol, 0, 0, 0, true);

  // Lua 1268
  addComponent(inst, 'colouradder', ColourAdder);

  return inst;
}

//--------------------------------------------------------------------------

/**
 * Lua 1277-1322: CreatePlacerSpotlight and placer_postinit_fn, and the MakePlacer of Lua 1376,
 * "winona_spotlight_item_placer", which the recipe uses as well: the ring of its light, with the small ring of the
 * generators and the spotlight linked on top of it.
 */
const SPOTLIGHT_PLACER = buildingPlacer({ ...declaration, skinSymbols: CONFIG.skinSymbols }, CONFIG.bank);
export const WINONA_SPOTLIGHT_PLACER: BuildingPlacerSpec = {
  buildLabel: declaration.buildLabel,
  name: declaration.name,
  animation: RING.clips.idle.name,
  art: () => ({ archive: { animationArchive: RING.archive, buildArchives: [RING.archive], bank: RING.bank } }),
  onground: true,
  animScale: PLACER_SCALE,
  deployhelper_key: RING.key,
  linked: [
    {
      animation: BATTERY_RING.clips.idle_small.name,
      art: () => ({
        archive: {
          animationArchive: BATTERY_RING.archive,
          buildArchives: [BATTERY_RING.archive],
          bank: BATTERY_RING.bank,
        },
      }),
      onground: true,
      animScale: PLACER_SCALE,
    },
    { animation: RING.ghostClip, art: SPOTLIGHT_PLACER.art, facing: 'two' },
  ],
};

/** Lua 1374-1375, and the entities its fn makes with CreateEntity(). */
export function winonaSpotlightPrefabs(world: PrefabWorldContext) {
  const light: PrefabEntityDefinition<WinonaSpotlightLightInstance> = {
    fn: CreateLight,
    targetable: false,
    alwaysActive: true,
  };
  const ringOf = <Instance extends PrefabInstance>(
    { archive, bank }: { archive: string; bank: string },
    fn: (position: ReadonlyVector3) => Instance,
  ): PrefabEntityDefinition<Instance> => ({
    fn,
    assets: { animationArchive: archive, buildArchives: [archive], bank },
    targetable: false,
    alwaysActive: true,
  });
  return {
    [WINONA_SPOTLIGHT_ID]: {
      ...buildingPrefab(
        { ...declaration, skinSymbols: CONFIG.skinSymbols },
        CONFIG.bank,
        CONFIG.physics.radius,
        (position, sprites) => fn(world, position, sprites),
      ),
      minimapIcon: CONFIG.minimap.icon,
    },
    [WINONA_SPOTLIGHT_LIGHT_ID]: light,
    [WINONA_SPOTLIGHT_BATTERY_RING_ID]: ringOf(BATTERY_RING, CreatePlacerBatteryRing),
    [WINONA_SPOTLIGHT_HELPER_ID]: ringOf(RING, CreatePlacerRing),
  };
}
