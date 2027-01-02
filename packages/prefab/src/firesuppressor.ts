import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createRenderEffect, untrack } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { ComplexProjectile } from '../../componets/src/complexprojectile';
import { DeployHelper } from '../../componets/src/deployhelper';
import { FireDetector } from '../../componets/src/firedetector';
import { Fueled } from '../../componets/src/fueled';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Machine } from '../../componets/src/machine';
import { WateryProtection } from '../../componets/src/wateryprotection';
import { Workable } from '../../componets/src/workable';
import { FireSuppressorStateGraph } from '../../stategraphs/src/SGfiresuppressor';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { buildingPlacer, buildingPrefab, SaveBuilding } from './building';
import type { BuildingPlacerSpec } from './buildingPlacer';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { FIRESUPPRESSOR_CONFIG as CONFIG } from './generated/firesuppressor.schema';
import type * as Lua from './generated/firesuppressor.schema';
import { POPULATING, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { SpawnPrefab } from './SpawnPrefab';
import { MakeHauntableWork } from './standardcomponents';
import type { PrefabWorldContext } from './worldContext';

/** Ported from prefabs/firesuppressor.lua, the Ice Flingomatic. */
export const FIRESUPPRESSOR_ID = CONFIG.prefab;
export const FIRESUPPRESSOR_GLOW_ID = CONFIG.glow.prefab;
/** OnEnableHelper's CreateEntity(), which has no prefab name of its own. */
export const FIRESUPPRESSOR_HELPER_ID = 'firesuppressor_helper';
export const FIRESUPPRESSOR_FUEL_MAX = CONFIG.fueled.maxFuel;

/** tuning.lua 2322. */
const EMERGENCY_BURNT_NUMBER = 2;
const { clips: CLIPS, meter: METER } = CONFIG;
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const declaration = definitions.animatedBuildings[FIRESUPPRESSOR_ID];

type WarningLevel = ReturnType<Lua.GetWarningLevelLight>;

/** prefabs/firesuppressor.lua `inst`. */
export class FireSuppressorInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    deployhelper: DeployHelper<FireSuppressorInstance>;
    inspectable: Inspectable;
    machine: Machine;
    fueled: Fueled<FireSuppressorInstance>;
    firedetector: FireDetector<FireSuppressorInstance>;
    wateryprotection: WateryProtection<FireSuppressorInstance>;
    lootdropper: LootDropper;
    workable: Workable<FireSuppressorInstance>;
  };
  declare sg: ReturnType<typeof FireSuppressorStateGraph>;
  declare SoundEmitter: SoundEmitter;
  on?: boolean;
  _warninglevel: WarningLevel = 'off';
  _fuellevel?: number;
  _glow!: FireSuppressorGlowInstance;
  helper?: PrefabInstance;
  LaunchProjectile!: (targetpos: Parameters<Lua.LaunchProjectile>[1]) => void;
}

/** prefabs/firesuppressor.lua glow_fn's `inst`. */
export class FireSuppressorGlowInstance extends PrefabInstance {
  /** net_bool(inst.GUID, "firesuppressor_glow._ison", "onisondirty"), written through SetIsOn. */
  _ison = false;
  _fade = 0;
  _task?: EntityTask;
}

/** net_bool:set: a new value is dirty, here in the one simulation. */
function SetIsOn(glow: FireSuppressorGlowInstance, ison: boolean): void {
  if (glow._ison !== ison) {
    glow._ison = ison;
    glow.PushEvent('onisondirty');
  }
}

//Called from stategraph
/** Lua 25-41: `local function LaunchProjectile`. */
const LaunchProjectile: Lua.LaunchProjectile = (inst, targetpos) => {
  // Lua 26-29
  const position = inst.getPosition();
  const projectile = SpawnPrefab(CONFIG.projectile.prefab, position.clone())!;

  //V2C: scale the launch speed based on distance
  //     because 15 does not reach our max range.
  // Lua 33-36, in world units
  const rangesq = position.distanceToSquared(targetpos);
  const maxrange = dstUnitsToWorld(CONFIG.projectile.range);
  // Lua 37: easing.linear(rangesq, 15, 3, maxrange * maxrange)
  const speed = 15 + (3 * rangesq) / (maxrange * maxrange);
  // Lua 38-40
  const complexprojectile = projectile.components.complexprojectile as ComplexProjectile;
  complexprojectile.SetHorizontalSpeed(dstUnitsToWorld(speed));
  complexprojectile.SetGravity(dstUnitsToWorld(CONFIG.projectile.gravity));
  complexprojectile.Launch(targetpos, inst, inst);
};

/** Lua 43-45: `local function SpreadProtectionAtPoint`. */
const SpreadProtectionAtPoint: Lua.SpreadProtectionAtPoint = (inst, firePos) => {
  inst.components.wateryprotection.SpreadProtectionAtPoint(firePos);
};

/** Lua 47-53: `local function OnFindFire`. */
const OnFindFire: Lua.OnFindFire = (inst, firePos) => {
  if (inst.IsAsleep()) {
    inst.DoTaskInTime(1 + Math.random(), inst => SpreadProtectionAtPoint(inst, firePos));
  } else {
    inst.PushEvent('putoutfire', { firePos });
  }
};

/** Lua 62-67: `local function GetWarningLevelLight`. */
const GetWarningLevelLight: Lua.GetWarningLevelLight = level =>
  level === undefined ? 'off' : level <= 0 ? 'green' : level <= EMERGENCY_BURNT_NUMBER ? 'yellow' : 'red';

/** Lua 69-83: `local function SetWarningLevelLight`. */
const SetWarningLevelLight: Lua.SetWarningLevelLight = (inst, level) => {
  // Lua 70-72
  const anim = GetWarningLevelLight(level);
  if (inst._warninglevel !== anim) {
    inst._warninglevel = anim;
    // Lua 73: WarningColours[anim] ~= nil
    if (anim !== 'off') {
      // Lua 74-75, with the intensity, radius and falloff of Lua 301-303
      const { intensity, radius, falloff, colours } = CONFIG.light;
      inst.light.set({ intensity, radius: dstUnitsToWorld(radius), falloff, colour: [...colours[anim]] });
      // Lua 76-77
      inst._glow.AnimState.PlayAnimation(CONFIG.glow.clips[anim].name, true);
      SetIsOn(inst._glow, true);
    } else {
      // Lua 79-80
      inst.light.set(null);
      SetIsOn(inst._glow, false);
    }
  }
};

/** Lua 85-98: `local function TurnOff`. */
const TurnOff: Lua.TurnOff = (inst, instant) => {
  // Lua 86-87
  inst.on = false;
  inst.components.firedetector.Deactivate();

  // Lua 89-92. The Lua calls ActivateEmergencyMode here and now, and hands its nil to DoTaskInTime.
  if (!inst.hasTag('fueldepleted')) {
    const randomizedStartTime = POPULATING;
    inst.components.firedetector.ActivateEmergencyMode(randomizedStartTime);
  }

  // Lua 94
  inst.components.fueled.StopConsuming();

  // Lua 96-97
  SetWarningLevelLight(inst, undefined);
  inst.sg.goToState(instant ? 'idle_off' : 'turn_off');
};

/** Lua 100-110: `local function TurnOn`. */
const TurnOn: Lua.TurnOn = (inst, instant) => {
  // Lua 101-102
  inst.on = true;
  const isemergency = inst.components.firedetector.IsEmergency();
  // Lua 103-107
  if (!isemergency) {
    const randomizedStartTime = POPULATING;
    inst.components.firedetector.Activate(randomizedStartTime);
    SetWarningLevelLight(inst, 0);
  }
  // Lua 108
  inst.components.fueled.StartConsuming();
  // Lua 109. turn_on_light takes no argument.
  if (instant) {
    inst.sg.goToState('idle_on', isemergency);
  } else if (inst.sg.hasStateTag('light')) {
    inst.sg.goToState('turn_on_light');
  } else {
    inst.sg.goToState('turn_on', isemergency);
  }
};

/** Lua 112-117: `local function OnBeginEmergency`. */
const OnBeginEmergency: Lua.OnBeginEmergency = inst => {
  SetWarningLevelLight(inst, Infinity);
  if (!inst.on) {
    inst.components.machine.TurnOn();
  }
};

/** Lua 119-123: `local function OnEndEmergency`. */
const OnEndEmergency: Lua.OnEndEmergency = inst => {
  if (inst.on) {
    inst.components.machine.TurnOff();
  }
};

/** Lua 125-130: `local function OnBeginWarning`. */
const OnBeginWarning: Lua.OnBeginWarning = (inst, level) => {
  SetWarningLevelLight(inst, level);
  if (!inst.on) {
    inst.sg.goToState('light_on');
  }
};

/** Lua 132-135: `local function OnUpdateWarning`. */
const OnUpdateWarning: Lua.OnUpdateWarning = (inst, level) => {
  SetWarningLevelLight(inst, level);
};

/** Lua 137-142: `local function OnEndWarning`. */
const OnEndWarning: Lua.OnEndWarning = inst => {
  SetWarningLevelLight(inst, undefined);
  if (!inst.on) {
    inst.sg.goToState('light_off');
  }
};

/** Lua 144-146: `local function OnFuelEmpty`. */
const OnFuelEmpty: Lua.OnFuelEmpty = inst => {
  inst.components.machine.TurnOff();
};

/** Lua 148-153: `local function OnAddFuel`. */
const OnAddFuel: Lua.OnAddFuel = inst => {
  inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/machine_fuel');
  if (inst.on === false) {
    inst.components.machine.TurnOn();
  }
};

/** Lua 155-166: `local function OnFuelSectionChange`. */
const OnFuelSectionChange: Lua.OnFuelSectionChange = (_new, _old, inst) => {
  // Lua 156-157
  if (inst._fuellevel !== _new) {
    inst._fuellevel = _new;

    // Lua 159: inst:GetSkinBuild(), which here is the skin's name
    const skin_build = inst.skinId;
    if (skin_build !== undefined) {
      // Lua 161
      inst.AnimState.OverrideItemSkinSymbol(METER.symbol, skin_build, String(_new), inst.entityId ?? '', METER.build);
    } else {
      // Lua 163
      inst.AnimState.OverrideSymbol(METER.symbol, METER.build, String(_new));
    }
  }
};

// Not ported (Lua 168-170): machine.lua stores caninteractfn and nothing calls it; the fueldepleted tag hides the action.
// const CanInteract: Lua.CanInteract = inst => {
//   return !inst.components.fueled.IsEmpty();
// };

/** Lua 172-182: `local function onhammered`. */
const onhammered: Lua.onhammered = inst => {
  // Lua 173-175
  if (inst.components.burnable?.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  // Lua 176-177
  inst.SoundEmitter.KillSound('firesuppressor_idle');
  inst.components.lootdropper.DropLoot();
  // Lua 178-180
  SpawnPrefab('collapse_small', inst.getPosition())?.SetMaterial('metal');
  // Lua 181
  inst.remove();
};

/** Lua 184-188: `local function onhit`. */
const onhit: Lua.onhit = inst => {
  if (!(inst.hasTag('burnt') || inst.sg.hasStateTag('busy'))) {
    inst.sg.goToState('hit', inst.sg.hasStateTag('light'));
  }
};

/** Lua 190-199: `local function getstatus`. */
const getstatus: Lua.getstatus = inst => {
  const { fueled } = inst.components;
  return fueled.currentfuel / fueled.maxfuel <= 0.25 ? 'LOWFUEL' : 'ON';
};

/** Lua 201-203: `local function OnEntitySleep`. */
const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.SoundEmitter.KillSound('firesuppressor_idle');
};

/** Lua 205-207: `local function OnRemoveEntity`. */
const OnRemoveEntity: Lua.OnRemoveEntity = inst => {
  inst._glow.remove();
};

/** Lua 209-213: `local function onsave`, after the building save shape. */
const onsave: Lua.onsave = (inst, data) => {
  SaveBuilding(inst, data);
  // Not ported (Lua 210-212): nothing makes it burnable, so it is never burnt.
  //   if inst:HasTag("burnt") or (inst.components.burnable ~= nil and inst.components.burnable:IsBurning()) then
  //     data.burnt = true
  //   end
};

// Not ported (Lua 215-219): onload runs burnable.onburnt, and it has no burnable.
// const onload: Lua.onload = (inst, data) => {
//   if data ~= nil and data.burnt and inst.components.burnable ~= nil and inst.components.burnable.onburnt ~= nil then
//     inst.components.burnable.onburnt(inst)
//   end
// };

/** Lua 230-232: `local function oninit`. */
const oninit: Lua.oninit = inst => {
  inst._glow.Follower!.FollowSymbol(inst, 'swap_glow', 0, 0, 0);
};

/** Lua 234-236: `local function onbuilt`. */
const onbuilt: Lua.onbuilt = inst => {
  inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_craft');
};

/** Lua 239. */
const PLACER_SCALE = CONFIG.helper.scale;

/** Lua 244-268: the CreateEntity() of OnEnableHelper, the ring of its range on the ground. */
function CreateHelper(): PrefabInstance {
  // Lua 244-250. SetCanSleep(false) is alwaysActive in its definition.
  const inst = new PrefabInstance(FIRESUPPRESSOR_HELPER_ID, new SpriteState({ name: 'idle', held: true }));
  inst.persists = false;
  // Lua 253-255
  for (const tag of CONFIG.helper.tags) {
    inst.addTag(tag);
  }
  // Lua 257
  inst.setScale(PLACER_SCALE);
  // Lua 259-262
  inst.AnimState.PlayAnimation(CONFIG.helper.clips.idle.name);
  inst.sprite.setLightOverride(1);
  // Lua 263-265
  inst.sprite.setGround(0);
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(-0.5);
  // Lua 266
  inst.AnimState.SetAddColour(0, 0.2, 0.5, 0);
  return inst;
}

/** Lua 241-274: `local function OnEnableHelper`. */
const OnEnableHelper: Lua.OnEnableHelper = (inst, enabled) => {
  if (enabled) {
    if (inst.helper === undefined) {
      // Lua 244-266
      inst.helper = SpawnPrefab(FIRESUPPRESSOR_HELPER_ID, inst.getPosition())!;
      // Lua 268
      inst.helper.entityParent = inst;
    }
  } else if (inst.helper !== undefined) {
    // Lua 271-272
    inst.helper.remove();
    inst.helper = undefined;
  }
};

/** prefabskin.lua firesuppressor_init_fn, after SetSkin (the inst's skinId). */
function firesuppressor_init_fn(inst: FireSuppressorInstance, build_name: string): void {
  inst.AnimState.OverrideItemSkinSymbol(
    METER.symbol,
    build_name,
    inst._fuellevel !== undefined ? String(inst._fuellevel) : METER.full,
    inst.entityId ?? '',
    METER.build,
  );
}

/** prefabskin.lua firesuppressor_clear_fn, after SetBuild. */
function firesuppressor_clear_fn(inst: FireSuppressorInstance): void {
  inst.AnimState.ClearOverrideSymbol(METER.symbol);
  if (inst._fuellevel !== undefined) {
    inst.AnimState.OverrideSymbol(METER.symbol, METER.build, String(inst._fuellevel));
  }
}

/** Lua 278-387: `local function fn`. */
function fn(world: PrefabWorldContext, position: ReadonlyVector3, sprites: SpriteResources): FireSuppressorInstance {
  // Lua 279-286
  const inst = new FireSuppressorInstance(
    FIRESUPPRESSOR_ID,
    new SpriteState({ name: CLIPS[CONFIG.initialClip].name, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  // Lua 288-289: the icon is the definition's.
  inst.minimap.SetPriority(CONFIG.minimap.priority);
  // Lua 291: recipe min_spacing/2. MakeObstaclePhysics (Lua 292) is the definition's.
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);
  // Lua 294-297
  const playback = new AnimPlayback(LENGTHS, event => inst.PushEvent(event));
  inst.onRemove(() => playback.dispose());
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.AnimState.BindPlayback(playback);
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name);
  inst.AnimState.OverrideSymbol(METER.symbol, METER.build, METER.full);
  // Lua 299-300
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 302-306: the Light starts off; SetWarningLevelLight gives it these settings once it lights.
  // Lua 309-312
  addComponent(inst, 'deployhelper', DeployHelper<FireSuppressorInstance>).onenablehelper = OnEnableHelper;
  // Not ported (Lua 314-315, 323): scrapbook_anim, scrapbook_overridedata and scrapbook_speechstatus, the scrapbook's.
  // Lua 325-326
  inst._warninglevel = 'off';
  inst._fuellevel = 10;
  // Lua 328-330
  inst._glow = SpawnPrefab(FIRESUPPRESSOR_GLOW_ID, position) as FireSuppressorGlowInstance;
  inst.DoTaskInTime(0, oninit);
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));

  // Lua 332-333
  addComponent(inst, 'inspectable', Inspectable).getstatus = viewer => getstatus(inst, viewer);

  // Lua 335-339. machine.lua hands TurnOn and TurnOff no `instant`.
  const machine = addComponent(inst, 'machine', Machine);
  machine.turnonfn = () => TurnOn(inst, undefined);
  machine.turnofffn = () => TurnOff(inst, undefined);
  // Not ported (Lua 338): inst.components.machine.caninteractfn = CanInteract
  machine.cooldowntime = CONFIG.machine.cooldowntime;

  // Lua 341-349
  const fueled = addComponent(inst, 'fueled', Fueled<FireSuppressorInstance>);
  fueled.SetDepletedFn(OnFuelEmpty);
  fueled.SetTakeFuelFn(OnAddFuel);
  fueled.accepting = true;
  fueled.SetSections(CONFIG.fueled.sections);
  fueled.SetSectionCallback(OnFuelSectionChange);
  fueled.InitializeFuelLevel(CONFIG.fueled.maxFuel);
  fueled.bonusmult = CONFIG.fueled.bonusmult;
  fueled.secondaryfueltype = CONFIG.fueled.secondaryfueltype;

  // Lua 351-357
  const firedetector = addComponent(inst, 'firedetector', FireDetector<FireSuppressorInstance>);
  firedetector.SetOnFindFireFn(OnFindFire);
  firedetector.SetOnBeginEmergencyFn(OnBeginEmergency);
  firedetector.SetOnEndEmergencyFn(OnEndEmergency);
  firedetector.SetOnBeginWarningFn(OnBeginWarning);
  firedetector.SetOnUpdateWarningFn(OnUpdateWarning);
  firedetector.SetOnEndWarningFn(OnEndWarning);
  // Lua 358-364
  const wateryprotection = addComponent(inst, 'wateryprotection', WateryProtection<FireSuppressorInstance>);
  wateryprotection.extinguishheatpercent = CONFIG.wateryprotection.extinguishheatpercent;
  wateryprotection.temperaturereduction = CONFIG.wateryprotection.temperaturereduction;
  wateryprotection.witherprotectiontime = CONFIG.wateryprotection.witherprotectiontime;
  wateryprotection.addcoldness = CONFIG.wateryprotection.addcoldness;
  for (const tag of CONFIG.wateryprotection.ignoretags) {
    wateryprotection.AddIgnoreTag(tag);
  }

  // Lua 366-371
  addComponent(inst, 'lootdropper', LootDropper);
  const workable = addComponent(inst, 'workable', Workable<FireSuppressorInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(onhammered);
  workable.SetOnWorkCallback(onhit);

  // Lua 373-374
  inst.LaunchProjectile = targetpos => LaunchProjectile(inst, targetpos);
  inst.SetStateGraph(entity => FireSuppressorStateGraph(entity));

  // Lua 376-380
  inst.OnSave = onsave;
  // Not ported (Lua 377): inst.OnLoad = onload
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnRemoveEntity = OnRemoveEntity;

  // Lua 382
  inst.components.machine.TurnOn();

  // Lua 384
  MakeHauntableWork(inst);

  // The engine runs the skin's clear_fn and init_fn when the skin is set after fn.
  let skin: string | undefined;
  inst.onRemove(
    createRenderEffect(() => {
      const next = inst.sprite.skinId.get();
      if (next === skin) {
        return;
      }
      untrack(() => {
        if (skin !== undefined) {
          firesuppressor_clear_fn(inst);
        }
        skin = next;
        if (next !== undefined) {
          firesuppressor_init_fn(inst, next);
        }
      });
    }),
  );

  // Lua 386
  return inst;
}

/** Lua 389-409: `local function onfade`. */
const onfade: Lua.onfade = inst => {
  if (inst._ison) {
    // Lua 391-397
    const df = Math.max(0.1, (1 - inst._fade) * 0.5);
    inst._fade = inst._fade + df;
    if (inst._fade >= 1) {
      inst._fade = 1;
      inst._task!.Cancel();
      inst._task = undefined;
    }
  } else {
    // Lua 400-406
    const df = Math.max(0.1, inst._fade * 0.5);
    inst._fade = inst._fade - df;
    if (inst._fade <= 0) {
      inst._fade = 0;
      inst._task!.Cancel();
      inst._task = undefined;
    }
  }
  // Lua 398, 407
  inst.AnimState.OverrideMultColour(1, 1, 1, inst._fade);
};

/** Lua 411-415: `local function onisondirty`. */
const onisondirty: Lua.onisondirty = inst => {
  if (inst._task === undefined && (inst._ison ? 1 : 0) !== inst._fade) {
    inst._task = inst.DoPeriodicTask(FRAMES, onfade, 0);
  }
};

/** Lua 417-423: `local function oninitglow`. */
const oninitglow: Lua.oninitglow = inst => {
  if (inst._ison) {
    inst.AnimState.OverrideMultColour(1, 1, 1, 1);
    inst._fade = 1;
  }
  inst.ListenForEvent('onisondirty', () => onisondirty(inst));
};

/** Lua 425-457: `local function glow_fn`. SetBank / SetBuild are the definition's assets. */
const glow_fn: Lua.glow_fn = () => {
  const { glow } = CONFIG;
  // Lua 426-431
  const inst = new FireSuppressorGlowInstance(
    FIRESUPPRESSOR_GLOW_ID,
    new SpriteState({ name: glow.clips[glow.initialClip].name, billboard: true }),
  );
  inst.AddFollower();
  // Lua 433-434
  for (const tag of glow.tags) {
    inst.addTag(tag);
  }
  // Lua 438-441. SetFinalOffset(3)
  inst.AnimState.PlayAnimation(glow.clips[glow.initialClip].name, true);
  inst.sprite.setLightOverride(glow.lightOverride);
  inst.sprite.setDepthOffset(true);
  inst.AnimState.OverrideMultColour(1, 1, 1, 0);
  // Lua 443-446
  inst.DoTaskInTime(0, oninitglow);
  // Lua 454
  inst.persists = false;
  return inst;
};

/**
 * Lua 490: MakePlacer("firesuppressor_placer", "firefighter_placement", ..., "idle", true, nil, nil, PLACER_SCALE), the
 * ring of its range, with placer_postinit_fn's (Lua 459-486) flingomatic linked on top of it, 1 / PLACER_SCALE as large.
 */
const FLINGO_PLACER = buildingPlacer(declaration, CONFIG.bank);
export const FIRESUPPRESSOR_PLACER: BuildingPlacerSpec = {
  buildLabel: declaration.buildLabel,
  name: declaration.name,
  animation: CONFIG.helper.clips.idle.name,
  art: () => ({
    archive: {
      animationArchive: CONFIG.helper.archive,
      buildArchives: [CONFIG.helper.archive],
      bank: CONFIG.helper.bank,
    },
  }),
  onground: true,
  scale: PLACER_SCALE,
  linked: [{ animation: FLINGO_PLACER.animation, art: FLINGO_PLACER.art, scale: 1 / PLACER_SCALE }],
};

/** Lua 488-489, and the range ring its deployhelper shows. */
export function fireSuppressorPrefabs(world: PrefabWorldContext) {
  const { glow, helper } = CONFIG;
  const glowDefinition: PrefabEntityDefinition<FireSuppressorGlowInstance> = {
    fn: () => glow_fn(),
    assets: { animationArchive: glow.archive, buildArchives: [glow.archive], bank: glow.bank },
    // onfade's OverrideMultColour
    assetOptions: { colour: [1, 1, 1], opacity: 1 },
    targetable: false,
  };
  const helperDefinition: PrefabEntityDefinition<PrefabInstance> = {
    fn: CreateHelper,
    assets: { animationArchive: helper.archive, buildArchives: [helper.archive], bank: helper.bank },
    targetable: false,
    alwaysActive: true,
  };
  return {
    [FIRESUPPRESSOR_ID]: {
      ...buildingPrefab(declaration, CONFIG.bank, CONFIG.physics.radius, (position, sprites) =>
        fn(world, position, sprites),
      ),
      minimapIcon: CONFIG.minimap.icon,
    },
    [FIRESUPPRESSOR_GLOW_ID]: glowDefinition,
    [FIRESUPPRESSOR_HELPER_ID]: helperDefinition,
  };
}
