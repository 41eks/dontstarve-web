// Scaffold from prefabs/resurrectionstatue.lua.
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Attunable } from '../../componets/src/attunable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import { animationLengths } from './animationTimings';
import { fn as attunable_classified } from './attunable_classified';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { addComponent, removeComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import {
  RESURRECTIONSTATUE_CONFIG as CONFIG,
  type onattunecost as OnAttuneCostFn,
  type onbuilt as OnBuiltFn,
  type onburnt as OnBurntFn,
  type onhammered as OnHammeredFn,
  type onhit as OnHitFn,
  type onlink as OnLinkFn,
  type onload as OnLoadFn,
  type onsave as OnSaveFn,
  type onunlink as OnUnlinkFn,
  type PlayAttuneSound as PlayAttuneSoundFn,
} from './generated/resurrectionstatue.schema';
import type { PlayerInstance } from './player_common';
import { PrefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import {
  addBurnable,
  DefaultBurntStructureFn,
  MakeLargePropagator,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  WORLD_SCALE,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const RESURRECTIONSTATUE_ID = CONFIG.prefab;
export type ResurrectionStatueId = typeof RESURRECTIONSTATUE_ID;

const declaration: BuildingDeclaration = definitions.animatedBuildings.resurrectionstatue;
const CLIPS = CONFIG.clips;
const CLIP_LENGTHS = animationLengths(CONFIG.archive);

export class ResurrectionStatueInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  declare readonly components: PrefabInstance['components'] & {
    /** Gone once it has burnt. */
    attunable?: Attunable<ResurrectionStatueInstance, PlayerInstance>;
  };
  scrapbook_specialinfo!: string;
}

/** Lua 16-35: `local function onhammered`. */
const onhammered: OnHammeredFn = inst => {
  // Lua 17-19
  if (inst.components.burnable !== undefined && inst.components.burnable.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  // Lua 20-33: the collapse fx is placed and given its material as it spawns.
  if (inst.hasTag('burnt')) {
    inst.components.lootdropper?.SpawnLootPrefab('charcoal');
    SpawnPrefab('collapse_small', inst.position)?.SetMaterial('wood');
  } else {
    inst.components.lootdropper?.DropLoot();
    SpawnPrefab('collapse_big', inst.position)?.SetMaterial('wood');
  }
  // Lua 34
  inst.remove();
};

/** Lua 37-40: `local function onburnt`. */
const onburnt: OnBurntFn = inst => {
  // Lua 38
  removeComponent(inst, 'attunable');
  // Lua 39. RemoveComponent("burnable") is its last step (standardcomponents.lua 127-129).
  DefaultBurntStructureFn(inst);
  removeComponent(inst, 'burnable');
};

/** Lua 42-47: `local function onhit`. */
const onhit: OnHitFn = inst => {
  // Lua 43-46: PushAnimation without a loop argument; idle has one frame, so whether it loops cannot be seen.
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(CLIPS.hit.name);
    inst.AnimState.PushAnimation(CLIPS.idle.name, false);
  }
};

/** Lua 49-53: `local function onsave`. */
const onsave: OnSaveFn = (inst, data) => {
  SaveBuilding(inst, data);
  // Lua 50-52: data.burnt is this project's building.burnt.
  if (inst.hasTag('burnt') || (inst.components.burnable !== undefined && inst.components.burnable.IsBurning())) {
    data.building!.burnt = true;
  }
};

/** Lua 55-59: `local function onload`. */
const onload: OnLoadFn = (inst, data) => {
  // Lua 56-58
  if (data?.building?.burnt) {
    inst.components.burnable!.onburnt!(inst);
  }
};

/** Lua 61-73: `local function onattunecost`. */
const onattunecost: OnAttuneCostFn = (inst, player) => {
  // Lua 63: an old Wanda's displayed cost.
  const amount_required = player.hasTag('health_as_oldage')
    ? Math.ceil(CONFIG.healthPenalty * CONFIG.oldageHealthScale)
    : CONFIG.healthPenalty;
  const { health } = player.components;
  // Lua 65-68: round up health to match the badge.
  if (health === undefined || Math.ceil(health.currenthealth) <= amount_required) {
    return [false, 'NOHEALTH'];
  }
  // Lua 70
  player.PushEvent('consumehealthcost', undefined);
  // Lua 71
  health.DoDelta(-CONFIG.healthPenalty, false, 'statue_attune', true, inst, true);
  // Lua 72
  return [true];
};

/** Lua 75-81: `local function onlink`. */
const onlink: OnLinkFn = (inst, _player, isloading) => {
  // Lua 76-80
  if (!isloading) {
    inst.SoundEmitter.PlaySound(CONFIG.sounds.on);
    inst.AnimState.PlayAnimation(CLIPS.attune_on.name);
    inst.AnimState.PushAnimation(CLIPS.idle.name, false);
  }
};

/** Lua 83-89: `local function onunlink`. */
const onunlink: OnUnlinkFn = (inst, _player, isloading) => {
  // Lua 84-88
  if (!(isloading || inst.AnimState.IsCurrentAnimation(CLIPS.attune_on.name))) {
    inst.SoundEmitter.PlaySound(CONFIG.sounds.off);
    inst.AnimState.PlayAnimation(CLIPS.attune_off.name);
    inst.AnimState.PushAnimation(CLIPS.idle.name, false);
  }
};

/** Lua 91-95: `local function PlayAttuneSound`. */
const PlayAttuneSound: PlayAttuneSoundFn = inst => {
  if (inst.AnimState.IsCurrentAnimation(CLIPS.place.name) || inst.AnimState.IsCurrentAnimation(CLIPS.attune_on.name)) {
    inst.SoundEmitter.PlaySound(CONFIG.sounds.on);
  }
};

/** Lua 97-114: `local function onbuilt`. */
const onbuilt: OnBuiltFn = (inst, data) => {
  const attunable = inst.components.attunable!;
  // Lua 98-101: hack to auto-link without triggering fx or paying the cost again.
  attunable.SetOnAttuneCostFn(undefined);
  attunable.SetOnLinkFn(undefined);
  attunable.SetOnUnlinkFn(undefined);
  // Lua 103
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  // Lua 104-107
  if (attunable.LinkToPlayer(data.builder)[0]) {
    inst.DoTaskInTime(inst.AnimState.GetCurrentAnimationLength(), PlayAttuneSound);
    // PushAnimation without a loop argument: idle is queued behind it.
    inst.AnimState.PushAnimation(CLIPS.attune_on.name, false);
  }
  // Lua 108
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);
  // Lua 110-113: end hack.
  attunable.SetOnAttuneCostFn(onattunecost);
  attunable.SetOnLinkFn(onlink);
  attunable.SetOnUnlinkFn(onunlink);
};

/** Lua 116-179: `local function fn`. `world` is TheWorld, a global in the Lua. */
function fn(world: PrefabWorldContext, sprites: SpriteResources): ResurrectionStatueInstance {
  // Lua 117-123
  const inst = new ResurrectionStatueInstance(
    RESURRECTIONSTATUE_ID,
    new SpriteState({ name: '', none: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  const playback = new AnimPlayback(CLIP_LENGTHS, event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  inst.AddSoundEmitter();
  // Lua 125
  inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
  // Lua 126-128, 133-134: buildingPrefab below declares the obstacle, the icon, the bank and the build.
  // Lua 130-131
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 135
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name);
  // Lua 137
  MakeSnowCoveredPristine(inst);
  // Lua 139
  inst.scrapbook_specialinfo = CONFIG.scrapbookSpecialinfo;
  // Lua 147-149
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));
  // Lua 151-156
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(worker => onhammered(inst, worker));
  workable.SetOnWorkCallback(worker => onhit(inst, worker));
  inst.ListenForEvent('onbuilt', (_inst, data) => onbuilt(inst, data as Parameters<OnBuiltFn>[1]));
  // Lua 158-162
  const burnable = addBurnable(inst);
  const [x, y, z] = CONFIG.burnable.offset;
  burnable.SetFXLevel(CONFIG.burnable.level);
  burnable.SetBurnTime(CONFIG.burnable.burnTime);
  burnable.AddBurnFX(CONFIG.burnable.fxPrefab, { x, y, z });
  burnable.SetOnBurntFn(() => onburnt(inst));
  // Lua 163
  MakeLargePropagator(inst);
  // Lua 165-166
  inst.OnSave = (_inst, data) => onsave(inst, data);
  inst.OnLoad = (_inst, data) => onload(inst, data);
  // Lua 168-172
  const attunable = addComponent(
    inst,
    'attunable',
    Attunable<ResurrectionStatueInstance, PlayerInstance>,
    attunable_classified,
  );
  attunable.SetAttunableTag(CONFIG.attunableTag);
  attunable.SetOnAttuneCostFn(onattunecost);
  attunable.SetOnLinkFn(onlink);
  attunable.SetOnUnlinkFn(onunlink);
  // Lua 174
  MakeSnowCovered(inst);
  // Lua 176: inst:ListenForEvent("activateresurrection", inst.Remove)
  inst.ListenForEvent('activateresurrection', () => inst.remove());
  // Lua 178
  return inst;
}

/** Lua 182: MakePlacer("resurrectionstatue_placer", "wilsonstatue", "wilsonstatue", "idle"). */
export const RESURRECTIONSTATUE_PLACER = buildingPlacer(declaration, CONFIG.bank);

/** Lua 181: Prefab("resurrectionstatue", fn, assets, prefabs). */
export function resurrectionStatuePrefabs(world: PrefabWorldContext) {
  const {
    fn: create,
    skins,
    physics,
    onSpawned,
  } = buildingPrefab(declaration, CONFIG.bank, CONFIG.physicsRadius, (_position, sprites) => fn(world, sprites));
  return {
    [RESURRECTIONSTATUE_ID]: {
      fn: create,
      skins,
      physics,
      onSpawned,
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, 'snow.zip'],
        bank: CONFIG.bank,
      },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}
