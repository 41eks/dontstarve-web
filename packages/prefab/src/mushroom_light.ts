// Scaffold from prefabs/mushroom_light.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Preserver } from '../../componets/src/preserver';
import { Workable } from '../../componets/src/workable';
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, SaveBuilding } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { MUSHROOM_LIGHT_CONFIG } from './generated/mushroom_light.schema';
import type * as Lua from './generated/mushroom_light2.schema';
import { MUSHROOM_LIGHT2_CONFIG } from './generated/mushroom_light2.schema';
import { POPULATING, PrefabInstance, type EntityTask } from './prefabInstance';
import {
  MakeHauntableWork,
  MakeSmallBurnable,
  MakeSmallPropagator,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  onloadBurnt,
  onsaveBurnt,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

// Lua 4-7 and 242-247: collapse_small and each lamp's archive with ui_lamp_1x4.zip, its definitions.json panel.
/** Lua 323-324: MakeMushroomLight("mushroom_light", true, .25) and ("mushroom_light2", false, .4). */
const CONFIGS = { mushroom_light: MUSHROOM_LIGHT_CONFIG, mushroom_light2: MUSHROOM_LIGHT2_CONFIG } as const;
export type MushroomLightId = keyof typeof CONFIGS;
export const MUSHROOM_LIGHT_IDS = Object.keys(CONFIGS) as MushroomLightId[];

/** Lua 325-326: MakePlacer(name.."_placer", name, name, "idle"). */
export const MUSHROOM_LIGHT_PLACERS = {
  mushroom_light: buildingPlacer(definitions.animatedBuildings.mushroom_light, MUSHROOM_LIGHT_CONFIG.bank),
  mushroom_light2: buildingPlacer(definitions.animatedBuildings.mushroom_light2, MUSHROOM_LIGHT2_CONFIG.bank),
};

/** Lua 59-81, by mushtree_spores.lua's IDs: MUSHTREE_SPORE_RED, _GREEN and _BLUE. None of these items is ported. */
const COLOURED_LIGHTS: Readonly<Record<'red' | 'green' | 'blue', ReadonlySet<string>>> = {
  red: new Set(['spore_medium', 'winter_ornament_light1', 'winter_ornament_light5']),
  green: new Set(['spore_small', 'winter_ornament_light2', 'winter_ornament_light6']),
  blue: new Set(['spore_tall', 'winter_ornament_light3', 'winter_ornament_light7']),
};

/** The inst mushroom_light.lua's fn returns. */
export class MushroomLightInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { preserver: Preserver };
  readonly config: (typeof CONFIGS)[MushroomLightId];
  readonly onlywhite: boolean;
  _soundtask?: EntityTask;

  constructor(id: MushroomLightId) {
    super(id, new SpriteState({ name: CONFIGS[id].initialClip, held: true, billboard: true }));
    this.config = CONFIGS[id];
    // Lua 285: inst.onlywhite = onlywhite
    this.onlywhite = this.config.onlywhite;
  }
}

/** Lua 9-11: `local function IsLightOn`. */
const IsLightOn: Lua.IsLightOn = inst => {
  // Lua 10: return inst.Light:IsEnabled()
  return inst.light.peek() !== undefined;
};

/** Lua 40-45: `local function ClearSoundQueue`. */
const ClearSoundQueue: Lua.ClearSoundQueue = inst => {
  // Lua 41-44
  if (inst._soundtask !== undefined) {
    inst._soundtask.Cancel();
    inst._soundtask = undefined;
  }
};

/** Lua 47-50: `local function OnQueuedSound`. */
const OnQueuedSound: Lua.OnQueuedSound = (inst, soundname) => {
  // Lua 48: inst._soundtask = nil
  inst._soundtask = undefined;
  // Lua 49: inst.SoundEmitter:PlaySound(soundname)
  inst.SoundEmitter!.PlaySound(soundname);
};

/** Lua 52-57: `local function QueueSound`. */
const QueueSound: Lua.QueueSound = (inst, delay, soundname) => {
  // Lua 53-55
  if (inst._soundtask !== undefined) {
    inst._soundtask.Cancel();
  }
  // Lua 56: inst._soundtask = inst:DoTaskInTime(delay, OnQueuedSound, soundname)
  inst._soundtask = inst.DoTaskInTime(delay, lamp => OnQueuedSound(lamp, soundname));
};

/** The container an item holds, which only alterguardianhatshard (unported) has among the items a lamp takes. */
const heldContainer = (item: ItemEntity) =>
  (item.components as { container?: { FindItem(fn: (item: ItemEntity) => boolean): ItemEntity | undefined } })
    .container;

/** Lua 83-91: `local function IsRedSpore`. */
const IsRedSpore: Lua.IsRedSpore = item =>
  COLOURED_LIGHTS.red.has(item.prefab) || heldContainer(item)?.FindItem(IsRedSpore) !== undefined;

/** Lua 93-101: `local function IsGreenSpore`. */
const IsGreenSpore: Lua.IsGreenSpore = item =>
  COLOURED_LIGHTS.green.has(item.prefab) || heldContainer(item)?.FindItem(IsGreenSpore) !== undefined;

/** Lua 103-111: `local function IsBlueSpore`. */
const IsBlueSpore: Lua.IsBlueSpore = item =>
  COLOURED_LIGHTS.blue.has(item.prefab) || heldContainer(item)?.FindItem(IsBlueSpore) !== undefined;

/** Lua 113-117: `local function is_battery_type`. */
const is_battery_type: Lua.is_battery_type = item =>
  // Lua 114-116
  item.hasTag('lightbattery') || item.hasTag('spore') || item.hasTag('lightcontainer');

/** Lua 119-121: `local function is_fulllighter`. */
const is_fulllighter: Lua.is_fulllighter = item => item.hasTag('fulllighter');

/** Lua 123-191: `local function UpdateLightState`. */
const UpdateLightState: Lua.UpdateLightState = inst => {
  // Lua 124-126
  if (inst.hasTag('burnt')) {
    return;
  }
  // Lua 128: ClearSoundQueue(inst)
  ClearSoundQueue(inst);
  // Lua 130: local sound = inst.onlywhite and sounds_1 or sounds_2
  const { config } = inst;
  const { sounds } = config;
  const container = inst.components.container!;
  // Lua 131: local num_batteries = #inst.components.container:FindItems(is_battery_type)
  const num_batteries = container.FindItems(is_battery_type).length;
  // Lua 132: local was_on = IsLightOn(inst)
  const was_on = IsLightOn(inst);
  // Lua 134
  if (num_batteries > 0) {
    // Lua 135: local num_fulllights = #inst.components.container:FindItems(is_fulllighter)
    const num_fulllights = container.FindItems(is_fulllighter).length;
    // Lua 137-138
    inst.components.preserver.SetPerishRateMultiplier(
      num_fulllights > 0 ? config.fullLightPerishRate : config.perishRate,
    );
    // Lua 140-148: the Light's radius, falloff and intensity; light_str is indexed from 1.
    const { radius, falloff, intensity } = num_fulllights > 0 ? config.fullLight : config.lightStr[num_batteries - 1];
    let colour: readonly [number, number, number] = config.light.colour;
    // Lua 150: not inst.onlywhite
    if ('tint' in config) {
      // Lua 152-154
      const r = container.FindItems(IsRedSpore).length;
      const g = container.FindItems(IsGreenSpore).length;
      const b = container.FindItems(IsBlueSpore).length;
      const { colour: colour_tint, mult: mult_tint, share } = config.tint;
      // Lua 156: inst.Light:SetColour(...)
      colour = [colour_tint[g + b] + r / share, colour_tint[r + b] + g / share, colour_tint[r + g] + b / share];
      // Lua 157: inst.AnimState:SetMultColour(...)
      inst.AnimState.SetMultColour(mult_tint[g + b], mult_tint[r + b], mult_tint[r + g], 1);
    }
    // Lua 141-147, 156 and 161: Light:Enable(true) with the settings above, which also replace those of a lit lamp.
    inst.light.set({ radius: dstUnitsToWorld(radius), falloff, intensity, colour: [...colour] });
    // Not ported (Lua 162): no whole-entity bloom is drawn. inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh")

    // Lua 165
    if (POPULATING) {
      // Lua 166: inst.AnimState:PlayAnimation("idle_on")
      inst.AnimState.PlayAnimation(config.clips.idle_on.name);
    } else if (!was_on || !('colour' in sounds)) {
      // Lua 167-170: `not was_on or inst.onlywhite`
      inst.AnimState.PlayAnimation(config.clips.turn_on.name);
      inst.AnimState.PushAnimation(config.clips.idle_on.name, false);
      inst.SoundEmitter!.PlaySound(sounds.toggle);
    } else {
      // Lua 172-175
      inst.AnimState.PlayAnimation(MUSHROOM_LIGHT2_CONFIG.clips.colour_change.name);
      inst.AnimState.PushAnimation(config.clips.idle_on.name, false);
      inst.SoundEmitter!.PlaySound(sounds.toggle);
      QueueSound(inst, MUSHROOM_LIGHT2_CONFIG.colourSoundDelay, sounds.colour);
    }
  } else {
    // Lua 178
    inst.components.preserver.SetPerishRateMultiplier(config.perishRate);
    // Lua 180: inst.Light:Enable(false)
    inst.light.set(null);
    // Not ported (Lua 181), as Lua 162: inst.AnimState:ClearBloomEffectHandle()
    // Lua 182
    inst.AnimState.SetMultColour(...config.unlitMultColour);
    // Lua 183
    if (POPULATING) {
      // Lua 184
      inst.AnimState.PlayAnimation(config.clips.idle.name);
    } else if (was_on) {
      // Lua 185-188
      inst.AnimState.PlayAnimation(config.clips.turn_off.name);
      inst.AnimState.PushAnimation(config.clips.idle.name, false);
      inst.SoundEmitter!.PlaySound(sounds.toggle);
    }
  }
};

/** Lua 193-202: `local function onworkfinished`. */
const onworkfinished: Lua.onworkfinished = inst => {
  // Lua 194: inst.components.lootdropper:DropLoot()
  inst.components.lootdropper!.DropLoot();
  // Lua 195-197: SpawnPrefab("collapse_small") at its position, SetMaterial("wood")
  SpawnPrefab('collapse_small', inst.position)?.SetMaterial(inst.config.collapse.material);
  // Lua 198-200
  inst.components.container?.DropEverything(inst.position);
  // Lua 201: inst:Remove()
  inst.remove();
};

/** Lua 204-215: `local function onworked`. */
const onworked: Lua.onworked = (inst, _worker, workleft) => {
  // Lua 205
  if (workleft > 0 && !inst.hasTag('burnt')) {
    // Lua 206: ClearSoundQueue(inst)
    ClearSoundQueue(inst);
    const { clips } = inst.config;
    // Lua 207-208
    inst.AnimState.PlayAnimation(IsLightOn(inst) ? clips.hit_on.name : clips.hit.name);
    inst.AnimState.PushAnimation(IsLightOn(inst) ? clips.idle_on.name : clips.idle.name, false);
    // Lua 210-213
    inst.components.container?.DropEverything(inst.position);
    inst.components.container?.Close();
  }
};

/** Lua 217-222: `local function onbuilt`. */
const onbuilt: Lua.onbuilt = inst => {
  // Lua 218: ClearSoundQueue(inst)
  ClearSoundQueue(inst);
  // Lua 219-221
  inst.AnimState.PlayAnimation(inst.config.clips.place.name);
  inst.AnimState.PushAnimation(inst.config.clips.idle.name, false);
  inst.SoundEmitter!.PlaySound(inst.config.sounds.craft);
};

/** Lua 224-228: `local function getstatus`. */
const getstatus: Lua.getstatus = inst => (inst.hasTag('burnt') ? 'BURNT' : IsLightOn(inst) ? 'ON' : 'OFF');

/** Lua 230-234: `local function onsave`; the building save shape keeps data.burnt as building.burnt. */
const onsave: Lua.onsave = (inst, data) => {
  SaveBuilding(inst, data);
  // Lua 231-233
  onsaveBurnt(inst, data);
};

/** Lua 236-240: `local function onload`. */
const onload: Lua.onload = (inst, data) => {
  // Lua 237-239
  onloadBurnt(inst, data);
};

/** Lua 249-318: `local function fn`, declared inside MakeMushroomLight(name, onlywhite, physics_rad). */
function fn(id: MushroomLightId, world: PrefabWorldContext): MushroomLightInstance {
  // Lua 250-256: CreateEntity with its Transform, AnimState and Light
  const inst = new MushroomLightInstance(id);
  const { config } = inst;
  inst.BindWorld(world);
  // Lua 254: inst.entity:AddSoundEmitter()
  inst.AddSoundEmitter();
  // Lua 258: inst:SetDeploySmartRadius(0.5)
  inst.deploySmartRadius = dstUnitsToWorld(config.deployRadius);
  // Lua 260: MakeObstaclePhysics(inst, physics_rad), and Lua 262-263 the bank and build, are buildingPrefab's below.
  // Lua 264: inst.AnimState:PlayAnimation("idle")
  inst.AnimState.PlayAnimation(config.clips[config.initialClip].name);
  // Lua 265: inst.AnimState:SetMultColour(.7, .7, .7, 1)
  inst.AnimState.SetMultColour(...config.unlitMultColour);
  // Lua 267-268: the Light starts off; UpdateLightState gives it config.light.colour once it lights.
  // Lua 270-271
  for (const tag of config.tags) {
    inst.addTag(tag);
  }
  // Lua 273: MakeSnowCoveredPristine(inst)
  MakeSnowCoveredPristine(inst);
  // Not ported (Lua 275, 283): scrapbook_specialinfo and scrapbook_speechstatus, the scrapbook's.
  // Not ported (Lua 277-281): single simulation.

  // Lua 287: MakeSmallBurnable(inst, nil, nil, true)
  MakeSmallBurnable(inst, undefined, undefined, true);
  // Lua 288: MakeSmallPropagator(inst)
  MakeSmallPropagator(inst);
  // Lua 289: MakeHauntableWork(inst)
  MakeHauntableWork(inst);
  // Lua 290: MakeSnowCovered(inst)
  MakeSnowCovered(inst);

  // Lua 292-296
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction(config.workable.action);
  workable.SetWorkLeft(config.workable.workLeft);
  workable.SetOnFinishCallback(() => onworkfinished(inst));
  workable.SetOnWorkCallback((_inst, worker, workleft) => onworked(inst, worker, workleft));

  // Lua 298-299
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);

  // Lua 301: inst:AddComponent("lootdropper")
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));

  // Lua 315: inst.OnLoad = onload. MakeBuildingContainer registers the loaded slots before it calls this.
  inst.OnLoad = (_inst, data) => onload(inst, data);
  // Lua 303-304: inst:AddComponent("container"), WidgetSetup(name)
  const container = MakeBuildingContainer(inst, id, world);

  // Lua 306-307
  addComponent(inst, 'preserver', Preserver).SetPerishRateMultiplier(config.perishRate);

  // Lua 309-312
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));
  inst.onRemove(container.ListenForItemEvents());
  inst.ListenForEvent('itemget', () => UpdateLightState(inst));
  inst.ListenForEvent('itemlose', () => UpdateLightState(inst));
  inst.ListenForEvent('burntup', () => ClearSoundQueue(inst));

  // Lua 314: inst.OnSave = onsave
  inst.OnSave = (_inst, data) => onsave(inst, data);

  // Lua 317: return inst
  return inst;
}

/** Lua 320: Prefab(name, fn, assets, prefabs) of each lamp. */
export function mushroomLightPrefabs(world: PrefabWorldContext) {
  const lamp = (id: MushroomLightId) => {
    const declaration = definitions.animatedBuildings[id],
      { bank, physicsRadius } = CONFIGS[id];
    return {
      ...buildingPrefab(declaration, bank, physicsRadius, () => fn(id, world)),
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: { animationArchive: declaration.archive, buildArchives: [declaration.archive, 'snow.zip'], bank },
      // UpdateLightState's SetMultColour: the lamp owns its colour.
      assetOptions: { colour: [1, 1, 1] as const },
    };
  };
  return { mushroom_light: lamp('mushroom_light'), mushroom_light2: lamp('mushroom_light2') };
}
