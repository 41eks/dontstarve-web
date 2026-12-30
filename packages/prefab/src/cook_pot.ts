// Scaffold from prefabs/cookpot.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type * as THREE from 'three';
import { BASE_COOK_TIME, GetRecipe } from '../../componets/src/cooking';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Stewer } from '../../componets/src/stewer';
import { Workable } from '../../componets/src/workable';
import type { ItemEntity } from '../../inventory/src/entity';
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, SaveBuilding } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import type * as Lua from './generated/cookpot.schema';
import { COOKPOT_CONFIG as CONFIG } from './generated/cookpot.schema';
import { PrefabInstance, prefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { SpawnPrefab } from './SpawnPrefab';
import {
  MakeMediumBurnable,
  MakeSmallPropagator,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  onloadBurnt,
  onsaveBurnt,
  SetLunarHailBuildupAmountSmall,
} from './standardcomponents';
import type { PrefabWorldContext } from './worldContext';

export const BEEFALO_FEED_COOK_TIME = BASE_COOK_TIME * GetRecipe('cookpot', 'beefalofeed')!.cooktime;

/** DST uses cookpot as the prefab ID and cook_pot as its animation bank/build. */
export const COOK_POT_ID = CONFIG.prefab;
export type CookPotId = typeof COOK_POT_ID;

const CLIPS = CONFIG.clips;
const { sounds } = CONFIG;
const declaration = definitions.animatedBuildings.cookpot;
/** Lua 282-285, in world units. */
const LIGHT = {
  radius: dstUnitsToWorld(CONFIG.light.radius),
  falloff: CONFIG.light.falloff,
  intensity: CONFIG.light.intensity,
  colour: CONFIG.light.colour,
};

export const COOK_POT_SKIN_ARCHIVES: Readonly<Record<string, string>> = declaration.skinArchives;

/** Lua 359: MakePlacer("cookpot_placer", "cook_pot", "cook_pot", "idle_empty"). */
export const COOK_POT_PLACER = buildingPlacer(declaration, CONFIG.placer.bank);

/** The inst cookpot.lua's fn makes. */
export class CookPotInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
}

/** What the stewer holds, for views and tests: the phase it is in and the seconds left to cook. */
export interface CookPotState {
  product: string;
  phase: 'cooking' | 'done';
  remainingSeconds: number;
}

export function cookPotState(model: THREE.Object3D): CookPotState | undefined {
  const stewer = prefabInstance(model)?.components.stewer;
  if (!stewer?.product) {
    return undefined;
  }
  return {
    product: stewer.product,
    phase: stewer.IsDone() ? 'done' : 'cooking',
    remainingSeconds: stewer.GetTimeToCook(),
  };
}

/** Lua 36-51: `local function onhammered`. */
const onhammered: Lua.onhammered = inst => {
  // Lua 37-39
  if (inst.components.burnable !== undefined && inst.components.burnable.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  // Lua 40-42
  if (!inst.hasTag('burnt') && inst.components.stewer!.product !== undefined && inst.components.stewer!.IsDone()) {
    inst.components.stewer!.Harvest();
  }
  // Lua 43-45
  if (inst.components.container !== undefined) {
    inst.components.container.DropEverything();
  }
  // Lua 46
  inst.components.lootdropper!.DropLoot();
  // Lua 47-49: SpawnPrefab("collapse_small") at its position, SetMaterial("metal")
  SpawnPrefab(CONFIG.collapse.prefab, inst.position)?.SetMaterial(CONFIG.collapse.material);
  // Lua 50
  inst.remove();
};

/** Lua 53-73: `local function onhit`. */
const onhit: Lua.onhit = inst => {
  // Lua 54
  if (!inst.hasTag('burnt')) {
    // Lua 55
    if (inst.components.stewer!.IsCooking()) {
      // Lua 56-58
      inst.AnimState.PlayAnimation(CLIPS.hit_cooking.name);
      inst.AnimState.PushAnimation(CLIPS.cooking_loop.name, true);
      inst.SoundEmitter.PlaySound(sounds.close);
    } else if (inst.components.stewer!.IsDone()) {
      // Lua 60-61
      inst.AnimState.PlayAnimation(CLIPS.hit_full.name);
      inst.AnimState.PushAnimation(CLIPS.idle_full.name, false);
    } else {
      // Lua 63-68: onclose will trigger sfx already
      if (inst.components.container !== undefined && inst.components.container.IsOpen()) {
        inst.components.container.Close();
      } else {
        inst.SoundEmitter.PlaySound(sounds.close);
      }
      // Lua 69-70
      inst.AnimState.PlayAnimation(CLIPS.hit_empty.name);
      inst.AnimState.PushAnimation(CLIPS.idle_empty.name, false);
    }
  }
};

/** Lua 77-84: `local function startcookfn`. */
const startcookfn: Lua.startcookfn = inst => {
  // Lua 78
  if (!inst.hasTag('burnt')) {
    // Lua 79-82
    inst.AnimState.PlayAnimation(CLIPS.cooking_loop.name, true);
    inst.SoundEmitter.KillSound('snd');
    inst.SoundEmitter.PlaySound(...sounds.rattle);
    inst.light.set(LIGHT);
  }
};

/** Lua 86-93: `local function onopen`. */
const onopen: Lua.onopen = inst => {
  // Lua 87
  if (!inst.hasTag('burnt')) {
    // Lua 88-91
    inst.AnimState.PlayAnimation(CLIPS.cooking_pre_loop.name);
    inst.SoundEmitter.KillSound('snd');
    inst.SoundEmitter.PlaySound(sounds.open);
    inst.SoundEmitter.PlaySound(...sounds.idle);
  }
};

/** Lua 95-103: `local function onclose`. */
const onclose: Lua.onclose = inst => {
  // Lua 96
  if (!inst.hasTag('burnt')) {
    // Lua 97-100
    if (!inst.components.stewer!.IsCooking()) {
      inst.AnimState.PlayAnimation(CLIPS.idle_empty.name);
      inst.SoundEmitter.KillSound('snd');
    }
    // Lua 101
    inst.SoundEmitter.PlaySound(sounds.close);
  }
};

/** Lua 105-126: `local function SetProductSymbol`. */
const SetProductSymbol: Lua.SetProductSymbol = (inst, product, overridebuild) => {
  // Lua 106-109
  const recipe = GetRecipe(inst.prefab, product);
  const potlevel = recipe !== undefined ? recipe.potlevel : undefined;
  const build = recipe?.overridebuild ?? overridebuild ?? CONFIG.foodBuild;
  const overridesymbol = recipe?.overridesymbolname ?? product;
  // Lua 111-123
  if (potlevel === 'high') {
    inst.AnimState.Show('swap_high');
    inst.AnimState.Hide('swap_mid');
    inst.AnimState.Hide('swap_low');
  } else if (potlevel === 'low') {
    inst.AnimState.Hide('swap_high');
    inst.AnimState.Hide('swap_mid');
    inst.AnimState.Show('swap_low');
  } else {
    inst.AnimState.Hide('swap_high');
    inst.AnimState.Show('swap_mid');
    inst.AnimState.Hide('swap_low');
  }
  // Lua 125
  inst.AnimState.OverrideSymbol(CONFIG.productSymbol, build, overridesymbol);
};

/** Lua 128-133: `local function spoilfn`. */
const spoilfn: Lua.spoilfn = inst => {
  // Lua 129
  if (!inst.hasTag('burnt')) {
    // Lua 130-131
    inst.components.stewer!.product = inst.components.stewer!.spoiledproduct;
    SetProductSymbol(inst, inst.components.stewer!.product, undefined);
  }
};

/** Lua 135-140: `local function ShowProduct`. */
const ShowProduct: Lua.ShowProduct = inst => {
  // Lua 136
  if (!inst.hasTag('burnt')) {
    // Lua 137: a pot that shows its product has one.
    const product = inst.components.stewer!.product!;
    // Lua 138. Not ported: IsModCookingProduct(inst.prefab, product); there are no mods, so it is always false.
    SetProductSymbol(inst, product, undefined);
  }
};

/** Lua 142-151: `local function donecookfn`. */
const donecookfn: Lua.donecookfn = inst => {
  // Lua 143
  if (!inst.hasTag('burnt')) {
    // Lua 144-149
    inst.AnimState.PlayAnimation(CLIPS.cooking_pst.name);
    inst.AnimState.PushAnimation(CLIPS.idle_full.name, false);
    ShowProduct(inst);
    inst.SoundEmitter.KillSound('snd');
    inst.SoundEmitter.PlaySound(sounds.finish);
    inst.light.set(null);
  }
};

/** Lua 153-158: `local function continuedonefn`. */
const continuedonefn: Lua.continuedonefn = inst => {
  // Lua 154-157
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(CLIPS.idle_full.name);
    ShowProduct(inst);
  }
};

/** Lua 160-167: `local function continuecookfn`. */
const continuecookfn: Lua.continuecookfn = inst => {
  // Lua 161
  if (!inst.hasTag('burnt')) {
    // Lua 162-165
    inst.AnimState.PlayAnimation(CLIPS.cooking_loop.name, true);
    inst.light.set(LIGHT);
    inst.SoundEmitter.KillSound('snd');
    inst.SoundEmitter.PlaySound(...sounds.rattle);
  }
};

/** Lua 169-174: `local function harvestfn`. */
const harvestfn: Lua.harvestfn = inst => {
  // Lua 170-173
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(CLIPS.idle_empty.name);
    inst.SoundEmitter.PlaySound(sounds.close);
  }
};

/** Lua 176-182: `local function getstatus`. */
const getstatus: Lua.getstatus = inst =>
  // Lua 177-181
  (inst.hasTag('burnt') && 'BURNT') ||
  (inst.components.stewer!.IsDone() && 'DONE') ||
  (!inst.components.stewer!.IsCooking() && 'EMPTY') ||
  (inst.components.stewer!.GetTimeToCook() > 15 && 'COOKING_LONG') ||
  'COOKING_SHORT';

/** Lua 184-188: `local function onbuilt`. */
const onbuilt: Lua.onbuilt = inst => {
  // Lua 185-187
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.idle_empty.name, false);
  inst.SoundEmitter.PlaySound(sounds.place);
};

/** Lua 190-194: `local function onsave`; the building save shape keeps data.burnt as building.burnt. */
const onsave: Lua.onsave = (inst, data) => {
  SaveBuilding(inst, data);
  // Lua 191-193
  onsaveBurnt(inst, data);
};

/** Lua 196-201: `local function onload`. */
const onload: Lua.onload = (inst, data) => {
  // Lua 197-200
  onloadBurnt(inst, data);
  if (data.building?.burnt) {
    inst.light.set(null);
  }
};

/** Lua 203-210: `local function onloadpostpass`. */
const onloadpostpass: Lua.onloadpostpass = (inst, _newents, data) => {
  // Lua 204
  if (data?.additems && inst.components.container !== undefined) {
    // Lua 205-208
    for (const itemname of data.additems) {
      const ent = SpawnPrefab(itemname) as ItemEntity | undefined;
      inst.components.container.GiveItem(ent);
    }
  }
};

/** Lua 243-249: `local function cookpot_common`. The bank and build (Lua 244-245) are buildingPrefab's below. */
const cookpot_common: Lua.cookpot_common = inst => {
  // Lua 246
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name);
  // Not ported (Lua 247): inst.scrapbook_anim = "idle_empty", the scrapbook's.
  // Lua 248
  inst.minimap.SetIcon(CONFIG.minimapIcon);
};

// Lua 251-253: `local function cookpot_common_master` only calls WidgetSetup("cookpot"), the widget MakeBuildingContainer
// is given in fn.
// const cookpot_common_master: Lua.cookpot_common_master = inst => {
//   // Lua 252: inst.components.container:WidgetSetup("cookpot")
// };

// Not ported (Lua 255-265): cookpot_archive and cookpot_archive_master, which only archive_cookpot uses.
// const cookpot_archive: Lua.cookpot_archive = inst => {
//   // Lua 256: inst.AnimState:SetBank("cook_pot")
//   // Lua 257: inst.AnimState:SetBuild("cookpot_archive")
//   // Lua 258: inst.AnimState:PlayAnimation("idle_empty")
//   // Lua 259: inst.scrapbook_anim = "idle_empty"
//   // Lua 260: inst.MiniMapEntity:SetIcon("cookpot_archive.png")
// };
// const cookpot_archive_master: Lua.cookpot_archive_master = inst => {
//   // Lua 264: inst.components.container:WidgetSetup("archive_cookpot")
// };

/** Lua 268-355: `local function fn`, in MakeCookPot. `world` is TheWorld, a global in the Lua. */
function fn(
  world: PrefabWorldContext,
  sprites: SpriteResources,
  name: CookPotId,
  common_postinit: Lua.cookpot_common,
): CookPotInstance {
  // Lua 269-272, 274
  const inst = new CookPotInstance(name, new SpriteState({ name: CONFIG.initialClip, held: true, billboard: true }));
  inst.BindWorld(world);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  // Lua 273
  inst.AddSoundEmitter();
  // Not ported (Lua 276, 299-303): single simulation.

  // Lua 278: inst:SetDeploySmartRadius(1)
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);
  // Lua 279: MakeObstaclePhysics(inst, .5) is buildingPrefab's below.

  // Lua 275, 281-285: AddLight, off until it cooks; startcookfn and continuecookfn turn it on with LIGHT.
  inst.light.set(null);

  // Lua 288, 291
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 293-295
  common_postinit(inst);
  // Lua 297
  MakeSnowCoveredPristine(inst);
  // Not ported (Lua 305-308): the scrapbook's fields.

  // Lua 346-348, before the container: MakeBuildingContainer registers the loaded slots before it calls OnLoad.
  inst.OnSave = onsave;
  inst.OnLoad = onload;
  inst.OnLoadPostPass = onloadpostpass;

  // Lua 310-316
  const stewer = addComponent(inst, 'stewer', Stewer);
  stewer.onstartcooking = startcookfn;
  stewer.oncontinuecooking = continuecookfn;
  stewer.oncontinuedone = continuedonefn;
  stewer.ondonecooking = donecookfn;
  stewer.onharvest = harvestfn;
  stewer.onspoil = spoilfn;

  // Lua 318, and cookpot_common_master's WidgetSetup (Lua 252)
  const container = MakeBuildingContainer(inst, CONFIG.container.widget, world);
  // Lua 320-323
  container.onopenfn = onopen;
  container.onclosefn = onclose;
  container.skipclosesnd = CONFIG.container.skipclosesnd;
  container.skipopensnd = CONFIG.container.skipopensnd;
  // container.lua's itemget and itemlose, which the stewer listens to.
  inst.onRemove(container.ListenForItemEvents());

  // Lua 325-326
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => getstatus(inst);
  // Lua 328
  addComponent(inst, 'lootdropper', LootDropper);
  // Lua 329-333
  const workable = addComponent(inst, 'workable', Workable<CookPotInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(onhammered);
  workable.SetOnWorkCallback(onhit);

  // Lua 335-336
  addComponent(inst, 'hauntable', Hauntable).SetHauntValue(CONFIG.hauntValue);

  // Lua 339-340
  MakeSnowCovered(inst);
  SetLunarHailBuildupAmountSmall(inst);
  // Lua 341
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));

  // Lua 343-344
  MakeMediumBurnable(inst, undefined, undefined, true);
  MakeSmallPropagator(inst);

  // Lua 350-352: master_postinit, cookpot_common_master, is the container's widget above.
  // Lua 354
  return inst;
}

/** Lua 267-358: `local function MakeCookPot`. Its `assets` and `prefabs` are the definition's and prefabDependencies.json. */
function MakeCookPot(world: PrefabWorldContext, name: CookPotId, common_postinit: Lua.cookpot_common) {
  // Lua 357
  return {
    ...buildingPrefab(declaration, CONFIG.bank, CONFIG.physics.radius, (_position, sprites) => {
      if (!world.fire) {
        throw new Error("A cookpot needs the world's fire effects");
      }
      return fn(world, sprites, name, common_postinit);
    }),
    // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
    assets: {
      animationArchive: CONFIG.archive,
      buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
      bank: CONFIG.bank,
    },
  };
}

/** Lua 360: MakeCookPot("cookpot", cookpot_common, cookpot_common_master, assets, prefabs). */
export function cookPotPrefabs(world: PrefabWorldContext) {
  return { [COOK_POT_ID]: MakeCookPot(world, COOK_POT_ID, cookpot_common) };
}
