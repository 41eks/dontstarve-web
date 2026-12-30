// Scaffold from prefabs/saltbox.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Preserver } from '../../componets/src/preserver';
import { Workable } from '../../componets/src/workable';
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, MakeBuildingPersist } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import type * as Lua from './generated/saltbox.schema';
import { SALTBOX_CONFIG as CONFIG } from './generated/saltbox.schema';
import { PrefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import {
  AddHauntableDropItemOrWork,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  SetLunarHailBuildupAmountSmall,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const SALT_BOX_ID = CONFIG.prefab;
export type SaltBoxId = typeof SALT_BOX_ID;

const CLIPS = CONFIG.clips;
const { sounds } = CONFIG;
const declaration = definitions.animatedBuildings.saltbox;

/** Lua 106: MakePlacer("saltbox_placer", "saltbox", "saltbox", "closed"). */
export const SALT_BOX_PLACER = buildingPlacer(declaration, CONFIG.placer.bank);

/** The inst saltbox.lua's fn makes. */
export class SaltBoxInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  declare readonly components: PrefabInstance['components'] & { preserver: Preserver };
}

/** Lua 14-17: `local function onopen`. */
const onopen: Lua.onopen = inst => {
  // Lua 15-16
  inst.AnimState.PlayAnimation(CLIPS.open.name);
  inst.SoundEmitter.PlaySound(sounds.open);
};

/** Lua 19-22: `local function onclose`. */
const onclose: Lua.onclose = inst => {
  // Lua 20-21
  inst.AnimState.PlayAnimation(CLIPS.close.name);
  inst.SoundEmitter.PlaySound(sounds.close);
};

/** Lua 24-31: `local function onhammered`. */
const onhammered: Lua.onhammered = inst => {
  // Lua 25-26
  inst.components.lootdropper!.DropLoot();
  inst.components.container!.DropEverything();
  // Lua 27-29: SpawnPrefab("collapse_small") at its position, SetMaterial("metal")
  SpawnPrefab('collapse_small', inst.position)?.SetMaterial(CONFIG.collapse.material);
  // Lua 30
  inst.remove();
};

/** Lua 33-38: `local function onhit`. */
const onhit: Lua.onhit = inst => {
  // Lua 34-37: closing an open box runs onclose, whose clip replaces hit and its queue.
  inst.AnimState.PlayAnimation(CLIPS.hit.name);
  inst.components.container!.DropEverything();
  inst.AnimState.PushAnimation(CLIPS.closed.name, false);
  inst.components.container!.Close();
};

/** Lua 40-44: `local function onbuilt`. */
const onbuilt: Lua.onbuilt = inst => {
  // Lua 41-43
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.closed.name, false);
  inst.SoundEmitter.PlaySound(sounds.place);
};

/** Lua 46-103: `local function fn`. `world` is TheWorld, a global in the Lua. */
function fn(world: PrefabWorldContext): SaltBoxInstance {
  // Lua 47-50
  const inst = new SaltBoxInstance(SALT_BOX_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.BindWorld(world);
  // Lua 51
  inst.AddSoundEmitter();
  // Not ported (Lua 53, 72-76): single simulation.

  // Lua 55: inst:SetDeploySmartRadius(0.75)
  inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);
  // Lua 57
  inst.minimap.SetIcon(CONFIG.minimapIcon);
  // Lua 59-60
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 62-63: the bank and build are buildingPrefab's below.
  // Lua 64
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name, CONFIG.loop);
  // Not ported (Lua 66): scrapbook_anim, the scrapbook's. Lua 68, the ice_box_LP idle sound, is a comment.
  // Lua 70
  MakeSnowCoveredPristine(inst);

  // Lua 78
  addComponent(inst, 'inspectable', Inspectable);
  // The building save shape; the Lua has no OnSave.
  MakeBuildingPersist(inst);
  // Lua 79-80: AddComponent("container"), WidgetSetup("saltbox")
  const container = MakeBuildingContainer(inst, CONFIG.container.widget, world);
  // Lua 81-84
  container.onopenfn = onopen;
  container.onclosefn = onclose;
  container.skipclosesnd = CONFIG.container.skipclosesnd;
  container.skipopensnd = CONFIG.container.skipopensnd;

  // Lua 86-87
  addComponent(inst, 'preserver', Preserver).SetPerishRateMultiplier(CONFIG.perishRate);

  // Lua 89
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));
  // Lua 90-94
  const workable = addComponent(inst, 'workable', Workable<SaltBoxInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(onhammered);
  workable.SetOnWorkCallback(onhit);

  // Lua 96-98
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));
  MakeSnowCovered(inst);
  SetLunarHailBuildupAmountSmall(inst);

  // Lua 100
  AddHauntableDropItemOrWork(inst);

  // Lua 102
  return inst;
}

/** Lua 105: Prefab("saltbox", fn, assets, prefabs). */
export function saltBoxPrefabs(world: PrefabWorldContext) {
  return {
    [SALT_BOX_ID]: {
      ...buildingPrefab(declaration, CONFIG.bank, undefined, () => fn(world)),
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
    },
  };
}
