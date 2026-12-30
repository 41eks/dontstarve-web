// Scaffold from prefabs/icebox.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import { buildingPlacer, buildingPrefab, MakeBuildingContainer, MakeBuildingPersist } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import type * as Lua from './generated/icebox.schema';
import { ICEBOX_CONFIG as CONFIG } from './generated/icebox.schema';
import { iceBoxCoffinBatFxPrefabs } from './icebox_coffin_bat_fx';
import { iceBoxFrostFxPrefabs, type IceBoxFrostFxInstance } from './icebox_frost_fx';
import { PrefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { AddHauntableDropItemOrWork, MakeSnowCovered, MakeSnowCoveredPristine } from './standardcomponents';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const ICE_BOX_ID = CONFIG.prefab;
export type IceBoxId = typeof ICE_BOX_ID;

const CLIPS = CONFIG.clips;
const { sounds } = CONFIG;
const declaration = definitions.animatedBuildings.icebox;

/** Lua 101: MakePlacer("icebox_placer", "icebox", "ice_box", "closed"). */
export const ICE_BOX_PLACER = buildingPlacer(declaration, CONFIG.placer.bank);

/** The inst icebox.lua's fn makes. */
export class IceBoxInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  /** prefabskin.lua icebox_init_fn: SKIN_FX_PREFAB's prefabs of the skin, the cold air and what flies out. */
  frost_fx?: string;
  open_fx?: string;
  _open_fx_time?: number;
  _frostfx?: IceBoxFrostFxInstance;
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
  SpawnPrefab(CONFIG.collapse.prefab, inst.position)?.SetMaterial(CONFIG.collapse.material);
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

/** Lua 46-98: `local function fn`. `world` is TheWorld, a global in the Lua. */
function fn(world: PrefabWorldContext): IceBoxInstance {
  // Lua 47-50
  const inst = new IceBoxInstance(ICE_BOX_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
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
  // Lua 66
  inst.SoundEmitter.PlaySound(...sounds.idle);
  // Lua 68
  MakeSnowCoveredPristine(inst);

  // Lua 76
  addComponent(inst, 'inspectable', Inspectable);
  // The building save shape; the Lua has no OnSave.
  MakeBuildingPersist(inst);
  // Lua 77-78: AddComponent("container"), WidgetSetup("icebox")
  const container = MakeBuildingContainer(inst, CONFIG.container.widget, world);
  // Lua 79-82
  container.onopenfn = onopen;
  container.onclosefn = onclose;
  container.skipclosesnd = CONFIG.container.skipclosesnd;
  container.skipopensnd = CONFIG.container.skipopensnd;

  // Lua 85
  addComponent(inst, 'lootdropper', LootDropper);
  // Lua 86-90
  const workable = addComponent(inst, 'workable', Workable<IceBoxInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(onhammered);
  workable.SetOnWorkCallback(onhit);

  // Lua 92-93
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));
  MakeSnowCovered(inst);

  // Lua 95
  AddHauntableDropItemOrWork(inst);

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
          icebox_clear_fn(inst);
        }
        skin = next;
        if (next !== undefined) {
          icebox_init_fn(inst, next);
        }
      });
    }),
  );
  // Lua 97
  return inst;
}

/** prefabskin.lua 3735-3752: `local function icebox_opened`. */
function icebox_opened(inst: IceBoxInstance): void {
  if (inst.open_fx !== undefined) {
    const t = GetTime();
    if (t >= (inst._open_fx_time ?? 0)) {
      inst._open_fx_time = t + CONFIG.openFx.icebox_coffin.cooldown;
      SpawnPrefab(inst.open_fx, inst.position);
    }
  }
  if (inst.frost_fx !== undefined && inst._frostfx === undefined) {
    inst._frostfx = SpawnPrefab(inst.frost_fx, inst.position) as IceBoxFrostFxInstance | undefined;
    for (const symbol of inst._frostfx?.config.symbols ?? []) {
      inst._frostfx!.AnimState.OverrideItemSkinSymbol(
        symbol,
        inst.skinId!,
        symbol,
        String(inst.entityId),
        CONFIG.build,
      );
    }
  }
}

/** prefabskin.lua 3754-3759: `local function icebox_closed`. */
function icebox_closed(inst: IceBoxInstance): void {
  if (inst._frostfx !== undefined) {
    inst._frostfx.Kill();
    inst._frostfx = undefined;
  }
}

/** constants.lua SKIN_FX_PREFAB of the ice box's skins: { frost_fx, open_fx }. */
const SKIN_FX_PREFAB: Readonly<Record<string, readonly [frost_fx?: string, open_fx?: string]>> = {
  ...Object.fromEntries(Object.entries(CONFIG.frostFx).map(([skin, { prefab }]) => [skin, [prefab]])),
  ...Object.fromEntries(Object.entries(CONFIG.openFx).map(([skin, { prefab }]) => [skin, [undefined, prefab]])),
};

/** prefabskin.lua 3761-3788 `icebox_init_fn`. SetSkin is the box's skinId; the placer is no instance. */
function icebox_init_fn(inst: IceBoxInstance, build_name: string): void {
  const skin_fx = SKIN_FX_PREFAB[build_name];
  if (skin_fx !== undefined) {
    [inst.frost_fx, inst.open_fx] = skin_fx;
    if (inst.frost_fx !== undefined || inst.open_fx !== undefined) {
      inst.ListenForEvent('onopen', icebox_opened);
      if (inst.frost_fx !== undefined) {
        inst.ListenForEvent('onclose', icebox_closed);
        inst.ListenForEvent('onremove', icebox_closed);
      }
    }
  }

  if (inst.AnimState.IsCurrentAnimation(CLIPS.open.name)) {
    icebox_opened(inst);
  }
}

/** prefabskin.lua 3789-3797 `icebox_clear_fn`. */
function icebox_clear_fn(inst: IceBoxInstance): void {
  inst.RemoveEventCallback('onopen', icebox_opened);
  inst.RemoveEventCallback('onclose', icebox_closed);
  inst.RemoveEventCallback('onremove', icebox_closed);

  icebox_closed(inst);
}

/** Lua 100-101: Prefab("icebox", fn, assets, prefabs), and the prefabs its skins spawn. */
export function iceBoxPrefabs(world: PrefabWorldContext) {
  return {
    [ICE_BOX_ID]: {
      ...buildingPrefab(declaration, CONFIG.bank, undefined, () => fn(world)),
      // MakeSnowCoveredPristine's OverrideSymbol("snow", "snow", "snow") is snow.zip.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
      },
    },
    ...iceBoxFrostFxPrefabs(),
    ...iceBoxCoffinBatFxPrefabs(),
  };
}
