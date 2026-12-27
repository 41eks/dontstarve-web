import { SpriteState } from '@dontstarve-web/display';
import { createRenderEffect } from '@dontstarve-web/signals';
import { FurnitureDecorTaker } from '../../componets/src/furnituredecortaker';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { SavedRotation } from '../../componets/src/savedrotation';
import { Workable } from '../../componets/src/workable';
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { STONE_TABLE_ROUND_CONFIG } from './generated/stone_table_round.schema';
import { STONE_TABLE_SQUARE_CONFIG } from './generated/stone_table_square.schema';
import {
  WOOD_TABLE_ROUND_CONFIG,
  type AbleToAcceptDecor as AbleToAcceptDecorFn,
  type fn as Fn,
  type GetStatus as GetStatusFn,
  type on_extinguish as OnExtinguishFn,
  type on_ignite as OnIgniteFn,
  type OnBuilt as OnBuiltFn,
  type OnBurnt as OnBurntFn,
  type OnDecorGiven as OnDecorGivenFn,
  type OnDecorTaken as OnDecorTakenFn,
  type OnHammer as OnHammerFn,
  type OnHammered as OnHammeredFn,
  type OnLoad as OnLoadFn,
  type OnLoadPostPass as OnLoadPostPassFn,
  type OnSave as OnSaveFn,
  type TossDecorItem as TossDecorItemFn,
} from './generated/wood_table_round.schema';
import { WOOD_TABLE_SQUARE_CONFIG } from './generated/wood_table_square.schema';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import {
  DefaultBurnFn,
  DefaultExtinguishFn,
  MakeHauntableWork,
  MakeMediumBurnable,
  MakeMediumPropagator,
  onsaveBurnt,
  WORLD_SCALE,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';

const TABLES = {
  wood_table_round: WOOD_TABLE_ROUND_CONFIG,
  wood_table_square: WOOD_TABLE_SQUARE_CONFIG,
  stone_table_round: STONE_TABLE_ROUND_CONFIG,
  stone_table_square: STONE_TABLE_SQUARE_CONFIG,
} as const;
export type FurnitureTableId = keyof typeof TABLES;
type TableConfig = (typeof TABLES)[FurnitureTableId];
export const FURNITURE_TABLE_IDS = Object.keys(TABLES) as readonly FurnitureTableId[];
/** The tables AddTable makes with data.burnable; only these save burnt and controlled_burn. */
export const BURNABLE_TABLE_IDS = FURNITURE_TABLE_IDS.filter(id => TABLES[id].burnable);

/** One bank draws every table, so the four schemas have the same clips, symbol and sounds. */
const { clips: CLIPS, decor: DECOR, buildSound: BUILD_SOUND } = WOOD_TABLE_ROUND_CONFIG;

function tableDeclaration(id: FurnitureTableId): BuildingDeclaration {
  const config = TABLES[id];
  return {
    ...definitions.animatedBuildings[id],
    archive: config.archive,
    buildArchive: config.buildArchive,
    idleAnimation: config.initialClip,
    skinArchives: config.skins,
  };
}

function tablePlacer(id: FurnitureTableId) {
  return { ...buildingPlacer(tableDeclaration(id), TABLES[id].bank), fixedcameraoffset: 105, facing: 'four' } as const;
}
/** Lua 203: MakePlacer(prefab_name.."_placer", bank, build, "idle", nil, nil, nil, nil, 105, "four"). */
export const FURNITURE_TABLE_PLACERS = {
  wood_table_round: tablePlacer('wood_table_round'),
  wood_table_square: tablePlacer('wood_table_square'),
  stone_table_round: tablePlacer('stone_table_round'),
  stone_table_square: tablePlacer('stone_table_square'),
} as const;

/** furniture_tables.lua fn's inst, with the fields the Lua sets on it. */
export class FurnitureTableInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & {
    furnituredecortaker: FurnitureDecorTaker<FurnitureTableInstance>;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    savedrotation: SavedRotation;
    workable: Workable<FurnitureTableInstance>;
    hauntable: Hauntable;
  };
  declare SoundEmitter: SoundEmitter;
  _burnable?: boolean;
  _controlled_burn?: boolean;

  // conventions-allow instance-method: the engine's Transform:SetRotation, which savedrotation calls on inst.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    SetFaced(this);
  }
}

/**
 * The facings Transform draws the table with: data.facings (Lua 136-142), or under a skin those that prefabskin.lua's
 * _set_round_furniture_facings sets.
 */
function SetFaced(inst: FurnitureTableInstance): void {
  const config: { readonly facings: 1 | 4; readonly skinFacings: Readonly<Record<string, 8>> } =
    TABLES[inst.prefab as FurnitureTableId];
  const facings = (inst.skinId === undefined ? undefined : config.skinFacings[inst.skinId]) ?? config.facings;
  if (facings === 1) {
    inst.sprite.setFacing(0);
  } else {
    inst.sprite.setFacingRotation(inst.transform.rotation, facings);
  }
}

/** Lua 1-5. */
const GetStatus: GetStatusFn = inst =>
  (inst.hasTag('burnt') && 'BURNT') || (inst.hasTag('hasfurnituredecoritem') && 'HAS_ITEM') || undefined;

/** Lua 8-10. The taker has already refused a missing item. */
const AbleToAcceptDecor: AbleToAcceptDecorFn = (_inst, item) => [item !== undefined];

/** Lua 12-19. */
const OnDecorGiven: OnDecorGivenFn = (inst, item) => {
  // Lua 15: inst.SoundEmitter:PlaySound("wintersfeast2019/winters_feast/table/food")
  inst.SoundEmitter.PlaySound(DECOR.sound);
  // Lua 17: item.Physics:SetActive(false)
  item.physics.SetActive(false);
  // Lua 18: item.Follower:FollowSymbol(inst.GUID, "swap_object")
  item.Follower?.FollowSymbol(inst, DECOR.symbol);
};

/** Lua 21-27. */
const OnDecorTaken: OnDecorTakenFn = (_inst, item) => {
  // Lua 23: the item is nil when it was destroyed on the table.
  if (item) {
    // Lua 24: item.Physics:SetActive(true)
    item.physics.SetActive(true);
    // Lua 25: item.Follower:StopFollowing()
    item.Follower?.StopFollowing();
  }
};

/** Lua 30-35. */
const TossDecorItem: TossDecorItemFn = inst => {
  // Lua 31: local item = inst.components.furnituredecortaker:TakeItem()
  const item = inst.components.furnituredecortaker.TakeItem();
  if (item) {
    // Lua 33: inst.components.lootdropper:FlingItem(item)
    inst.components.lootdropper.FlingItem(item);
  }
};

/** Lua 37-40. */
const OnHammer: OnHammerFn = inst => {
  inst.AnimState.PlayAnimation(CLIPS.hit.name);
  // Lua 39: PushAnimation("idle") without its loop argument. The clip has one frame, so looping it would look the same.
  inst.AnimState.PushAnimation(CLIPS.idle.name);
};

/** Lua 42-52. */
const OnHammered: OnHammeredFn = inst => {
  // Lua 43-45: SpawnPrefab("collapse_small") at the table, SetMaterial(inst._burnable and "wood" or "stone").
  inst.worldServices?.fx?.collapse?.('small', inst.position, inst._burnable ? 'wood' : 'stone');
  // Lua 47: inst.components.lootdropper:DropLoot()
  inst.components.lootdropper.DropLoot();
  // Lua 49: TossDecorItem(inst)
  TossDecorItem(inst);
  // Lua 51: inst:Remove()
  inst.remove();
};

/** Lua 55-60. */
const OnBuilt: OnBuiltFn = inst => {
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);
  // Lua 59: inst.SoundEmitter:PlaySound("dontstarve/common/repair_stonefurniture")
  inst.SoundEmitter.PlaySound(BUILD_SOUND);
};

const isControlledBurner = (entity: object | undefined): boolean =>
  entity instanceof PrefabInstance && entity.hasTag('controlled_burner');

/** Lua 63-66. */
const on_ignite: OnIgniteFn = (inst, source, doer) => {
  // Lua 64: doer and doer:HasTag("controlled_burner") or source and source:HasTag("controlled_burner") or nil
  inst._controlled_burn = isControlledBurner(doer) || isControlledBurner(source) || undefined;
  // Lua 65: DefaultBurnFn(inst)
  DefaultBurnFn(inst);
};

/** Lua 67-70. */
const on_extinguish: OnExtinguishFn = inst => {
  // Lua 68: inst._controlled_burn = nil
  inst._controlled_burn = undefined;
  // Lua 69: DefaultExtinguishFn(inst)
  DefaultExtinguishFn(inst);
};

/** Lua 71-82. */
const OnBurnt: OnBurntFn = inst => {
  // Lua 72: local item = inst.components.furnituredecortaker:TakeItem()
  const item = inst.components.furnituredecortaker.TakeItem();
  if (item) {
    // Lua 74: inst.components.lootdropper:FlingItem(item)
    inst.components.lootdropper.FlingItem(item);
    // Lua 75-76: item.components.burnable:Ignite()
    if (!inst._controlled_burn) {
      item.components.burnable?.Ignite();
    }
  }
  // Lua 81: TakeItem enabled the taker again; a burnt table takes nothing.
  inst.components.furnituredecortaker.SetEnabled(false);
};

/** Lua 85-90. data.burnt is this project's building.burnt; every building record carries `building`. */
const OnSave: OnSaveFn = (inst, data) => {
  SaveBuilding(inst, data);
  // Lua 86-88
  onsaveBurnt(inst, data);
  // Lua 89: data.controlled_burn = inst._controlled_burn
  if (inst._controlled_burn) {
    data.controlled_burn = true;
  }
};

/** Lua 92-96. */
const OnLoad: OnLoadFn = (inst, data) => {
  // Lua 94: inst._controlled_burn = data.controlled_burn
  inst._controlled_burn = data.controlled_burn;
};

/** Lua 98-104: after the taker's LoadPostPass has put the saved item back, so that the fire can take it off. */
const OnLoadPostPass: OnLoadPostPassFn = (inst, _newents, data) => {
  if (data.building?.burnt) {
    // Lua 101: inst:PushEvent("onburnt")
    inst.PushEvent('onburnt', undefined);
    // Lua 102: inst.components.burnable.onburnt(inst)
    inst.components.burnable!.onburnt!(inst);
  }
};

/** Lua 107-204: AddTable(results, prefab_name, data), whose fn makes the table. */
function AddTable(prefab_name: FurnitureTableId, world: PrefabWorldContext): { fn: Fn } {
  const data: TableConfig = TABLES[prefab_name];
  const fn: Fn = () => {
    if (data.burnable && !world.fire) {
      throw new Error(`A ${prefab_name} needs the world's fire effects`);
    }
    // Lua 131-133: SetBank / SetBuild come from the definition's assets; PlayAnimation("idle"), not looping.
    const inst = new FurnitureTableInstance(
      prefab_name,
      new SpriteState({ name: data.initialClip, held: true, billboard: true }),
    );
    inst.BindWorld(world);
    // Lua 124: inst.entity:AddSoundEmitter()
    inst.AddSoundEmitter();
    // Lua 127: inst:SetDeploySmartRadius(data.deploy_smart_radius)
    inst.deploySmartRadius = data.deployRadius * WORLD_SCALE;
    // Lua 129: MakeObstaclePhysics(inst, 0.7): the definition's physics builds the body.
    // Lua 134: inst.AnimState:SetFinalOffset(-1): behind the other entities at the same foot.
    inst.sprite.setBehindFoot(data.finalOffset < 0);
    // Lua 136-142, and a round table's init_fn / clear_fn, which run when the skin is set after fn.
    inst.onRemove(
      createRenderEffect(() => {
        inst.sprite.skinId.get();
        SetFaced(inst);
      }),
    );
    // Lua 144-145
    for (const tag of data.tags) {
      inst.addTag(tag);
    }
    // Lua 153: inst._burnable = data.burnable
    inst._burnable = data.burnable;

    // Lua 156-159
    const furnituredecortaker = addComponent(inst, 'furnituredecortaker', FurnitureDecorTaker<FurnitureTableInstance>);
    furnituredecortaker.abletoaccepttest = AbleToAcceptDecor;
    furnituredecortaker.ondecorgiven = OnDecorGiven;
    furnituredecortaker.ondecortaken = OnDecorTaken;

    // Lua 162-164
    const inspectable = addComponent(inst, 'inspectable', Inspectable);
    inspectable.getstatus = viewed => (viewed instanceof FurnitureTableInstance ? GetStatus(viewed) : undefined);
    inspectable.nameoverride = data.inspectable.nameoverride;

    // Lua 167
    addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));

    // Lua 170-171
    const savedrotation = addComponent(inst, 'savedrotation', SavedRotation);
    savedrotation.dodelayedpostpassapply = data.savedrotation.dodelayedpostpassapply;

    // Lua 174-178
    const workable = addComponent(inst, 'workable', Workable<FurnitureTableInstance>);
    workable.SetWorkAction(data.workable.action);
    workable.SetWorkLeft(data.workable.workLeft);
    workable.SetOnWorkCallback(OnHammer);
    workable.SetOnFinishCallback(OnHammered);

    // Lua 180: MakeHauntableWork(inst)
    MakeHauntableWork(inst);

    // Lua 182-183
    inst.ListenForEvent('ondeconstructstructure', () => TossDecorItem(inst));
    inst.ListenForEvent('onbuilt', () => OnBuilt(inst));

    // Lua 185
    if (data.burnable) {
      // Lua 186-188
      const burnable = MakeMediumBurnable(inst, undefined, undefined, true);
      burnable.SetOnIgniteFn((_inst, source, doer) => on_ignite(inst, source, doer));
      burnable.SetOnExtinguishFn(() => on_extinguish(inst));
      // Lua 190
      MakeMediumPropagator(inst);
      // Lua 192
      inst.ListenForEvent('onburnt', () => OnBurnt(inst));
    }

    // Lua 195-197
    inst.OnSave = OnSave;
    inst.OnLoad = OnLoad;
    inst.OnLoadPostPass = OnLoadPostPass;
    return inst;
  };
  return { fn };
}

/** The Prefabs furniture_tables.lua returns; its placers are FURNITURE_TABLE_PLACERS. */
export function furnitureTablePrefabs(
  world: PrefabWorldContext,
): Readonly<Record<FurnitureTableId, PrefabEntityDefinition<FurnitureTableInstance>>> {
  const define = (id: FurnitureTableId) =>
    buildingPrefab(tableDeclaration(id), TABLES[id].bank, TABLES[id].physicsRadius, AddTable(id, world).fn);
  return {
    wood_table_round: define('wood_table_round'),
    wood_table_square: define('wood_table_square'),
    stone_table_round: define('stone_table_round'),
    stone_table_square: define('stone_table_square'),
  };
}
