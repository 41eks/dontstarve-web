import { SpriteState } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Burnable } from '../../componets/src/burnable';
import { Cooker } from '../../componets/src/cooker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Fueled } from '../../componets/src/fueled';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { StoryTellingProp } from '../../componets/src/storytellingprop';
import { Workable } from '../../componets/src/workable';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { buildingPlacer, buildingPrefab, SaveBuilding } from './building';
import { addComponent, removeComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import {
  CAMPFIRE_CONFIG as CONFIG,
  type getstatus as GetStatus,
  type onbuilt as OnBuilt,
  type onextinguish as OnExtinguish,
  type onfuelchange as OnFuelChange,
  type onhammered as OnHammered,
  type OnHaunt as OnHauntFn,
  type OnInit as OnInitFn,
  type OnLoad as OnLoadFn,
  type OnSave as OnSaveFn,
  type ontakefuel as OnTakeFuel,
  type onupdatefueled as OnUpdateFueled,
  type updatefuelrate as UpdateFuelRate,
} from './generated/campfire.schema';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { PrefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { addPropagator, RemovePhysicsColliders } from './standardcomponents';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const CAMPFIRE_ID = CONFIG.prefab;
export type CampfireId = typeof CAMPFIRE_ID;
const CLIPS = CONFIG.clips;

const declaration = definitions.animatedBuildings.campfire;

/** campfire.lua MakePlacer("campfire_placer", "campfire", "campfire", "preview"). */
export const CAMPFIRE_PLACER = buildingPlacer(declaration, CONFIG.bank);

export class CampfireInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    burnable: Burnable;
    fueled: Fueled<CampfireInstance>;
    hauntable: Hauntable;
    inspectable: Inspectable;
    storytellingprop: StoryTellingProp;
    readonly rainimmunity?: object;
  };
  declare SoundEmitter: SoundEmitter;
  /** It has burnt in its top section, so it leaves charcoal rather than ash. */
  queued_charcoal?: true;
}

/** SpawnPrefab(prefab).Transform:SetPosition(inst.Transform:GetWorldPosition()) of an inventory item. */
function spawnItemAt(inst: CampfireInstance, itemId: 'ash' | 'charcoal'): void {
  inst.worldServices?.spawnGroundItem?.({ ...GROUND_ITEM_DEFINITIONS[itemId], itemId, count: 1 }, inst.getPosition());
}

// Lua 16
const onhammered: OnHammered = (inst, _worker) => {
  spawnItemAt(inst, 'ash');
  SpawnPrefab('collapse_small', inst.getPosition());
  inst.remove();
};

// Lua 23
const onextinguish: OnExtinguish = inst => {
  inst.components.fueled?.InitializeFuelLevel(0);
};

// Lua 29
const ontakefuel: OnTakeFuel = inst => {
  inst.SoundEmitter.PlaySound(CONFIG.addFuelSound);
};

// Lua 33
const updatefuelrate: UpdateFuelRate = inst => {
  const weather = inst.worldServices?.weather;
  inst.components.fueled.rate =
    weather?.preciptype.value === 'rain' && inst.components.rainimmunity === undefined
      ? 1 + CONFIG.fueled.rainRate * weather.precipitationRate.value
      : 1;
};

// Lua 37
const onupdatefueled: OnUpdateFueled = inst => {
  const { burnable, fueled } = inst.components;
  if (burnable !== undefined && fueled !== undefined) {
    updatefuelrate(inst);
    burnable.SetFXLevel(fueled.GetCurrentSection(), fueled.GetSectionPercent());
  }
};

/** simutil.lua ErodeAway. */
function erodeAway(inst: CampfireInstance): void {
  const erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
  );
  inst.onRemove(() => erosion.dispose());
  erosion.start();
}

// Lua 46
const onfuelchange: OnFuelChange = (newsection, _oldsection, inst) => {
  const { burnable, fueled, propagator } = inst.components;
  if (newsection <= 0) {
    burnable.Extinguish();
    inst.AnimState.PlayAnimation(CLIPS.dead.name);
    RemovePhysicsColliders(inst);
    if (inst.queued_charcoal) {
      spawnItemAt(inst, 'charcoal');
      inst.queued_charcoal = undefined;
    } else {
      spawnItemAt(inst, 'ash');
    }
    fueled.accepting = false;
    removeComponent(inst, 'cooker');
    removeComponent(inst, 'propagator');
    removeComponent(inst, 'workable');
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.DoTaskInTime(CONFIG.erodeDelay, erodeAway);
    return;
  }
  if (!burnable.IsBurning()) {
    updatefuelrate(inst);
    burnable.Ignite();
  }
  inst.AnimState.PlayAnimation(CLIPS.idle.name);
  burnable.SetFXLevel(newsection, fueled.GetSectionPercent());
  const section = CONFIG.sections[String(newsection) as keyof typeof CONFIG.sections];
  propagator!.propagaterange = section.propagaterange;
  propagator!.heatoutput = section.heatoutput;
  if (newsection === fueled.sections) {
    // Lua 78: not inst.disable_charcoal, which only quagmire_fn sets.
    inst.queued_charcoal = true;
  }
};

// Lua 83
const onbuilt: OnBuilt = inst => {
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);
  inst.SoundEmitter.PlaySound(CONFIG.addFuelSound);
};

/** Lua 89: SECTION_STATUS. */
const SECTION_STATUS = ['OUT', 'EMBERS', 'LOW', 'NORMAL', 'HIGH'] as const;
// Lua 97
const getstatus: GetStatus = inst => SECTION_STATUS[inst.components.fueled.GetCurrentSection()];

// Lua 101
const OnHaunt: OnHauntFn = inst => {
  const { fueled, hauntable } = inst.components;
  if (fueled !== undefined && fueled.accepting && Math.random() <= CONFIG.haunt.chance) {
    fueled.DoDelta(CONFIG.haunt.fuel);
    hauntable.SetHauntValueForHaunt(CONFIG.haunt.value);
    return true;
  }
  return false;
};

// Lua 112
const OnInit: OnInitFn = inst => {
  inst.components.burnable?.FixFX();
};

// Lua 118
const OnSave: OnSaveFn = (inst, data) => {
  SaveBuilding(inst, data);
  if (inst.queued_charcoal) {
    data.queued_charcoal = true;
  }
};

// Lua 122
const OnLoad: OnLoadFn = (inst, data) => {
  if (data?.queued_charcoal) {
    inst.queued_charcoal = true;
  }
};

/**
 * Lua 128: fn. MakeObstaclePhysics, SetBank and SetBuild are the definition's. The skin's campfire_init_fn moves the
 * spawned fire's Transform, which its Follower places; no offset is declared for it.
 */
function fn(world: PrefabWorldContext, position: ReadonlyVector3): CampfireInstance {
  const { fire } = world;
  if (!fire) {
    throw new Error("A campfire needs the world's fire effects");
  }
  const inst = new CampfireInstance(
    CAMPFIRE_ID,
    new SpriteState({ name: CLIPS[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  // It lights in fn, and its fire's sounds start where it stands.
  inst.setPosition(position.x, 0, position.z);
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name, false);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  addPropagator(inst, 'default');
  // Before the burnable, which burns no longer than its fuel: removal settles the fuel first.
  const fueled = addComponent(inst, 'fueled', Fueled<CampfireInstance>);
  const burnable = addComponent(inst, 'burnable', Burnable);
  const [x, y, z] = CONFIG.burnable.offset;
  burnable.SetFXSpawner(data => fire.spawnCampfire(inst, data));
  burnable.AddBurnFX(
    CONFIG.burnable.fxPrefab,
    { x, y, z },
    CONFIG.burnable.followSymbol,
    CONFIG.burnable.followAsChild,
  );
  inst.ListenForEvent('onextinguish', () => onextinguish(inst));

  const workable = addComponent(inst, 'workable', Workable<CampfireInstance>);
  workable.SetWorkAction(undefined);
  workable.SetOnFinishCallback(onhammered);
  addComponent(inst, 'cooker', Cooker);

  fueled.maxfuel = CONFIG.fueled.maxfuel;
  fueled.accepting = true;
  fueled.SetSections(Object.keys(CONFIG.sections).length);
  fueled.SetTakeFuelFn(ontakefuel);
  fueled.SetUpdateFn(onupdatefueled);
  fueled.SetSectionCallback(onfuelchange);
  fueled.InitializeFuelLevel(CONFIG.fueled.start);

  addComponent(inst, 'storytellingprop', StoryTellingProp);
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));

  const hauntable = addComponent(inst, 'hauntable', Hauntable);
  hauntable.SetHauntValue(CONFIG.haunt.value);
  hauntable.SetCooldown(CONFIG.haunt.cooldown);
  hauntable.SetOnHauntFn(() => OnHaunt(inst));

  inst.OnSave = (_inst, data) => OnSave(inst, data);
  inst.OnLoad = (_inst, data) => OnLoad(inst, data);
  inst.DoTaskInTime(0, OnInit);
  return inst;
}

// Not ported (Lua 213-227): quagmire_fn, the quagmire_campfire of another game mode, whose disable_charcoal leaves ash.

export function campfirePrefabs(world: PrefabWorldContext) {
  return {
    [CAMPFIRE_ID]: buildingPrefab(declaration, CONFIG.bank, CONFIG.physicsRadius, position => fn(world, position)),
  };
}
