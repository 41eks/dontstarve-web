import { SpriteState, prefabDisplay, type SpriteResources } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Grower } from '../../componets/src/grower';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { SavedRotation } from '../../componets/src/savedrotation';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import {
  SLOW_FARMPLOT_CONFIG as CONFIG,
  type OnBuilt as OnBuiltFn,
  type OnBurnt as OnBurntFn,
  type OnHaunt as OnHauntFn,
  type RefreshDecor as RefreshDecorFn,
  type getstatus as GetStatusFn,
  type onhammered as OnHammeredFn,
  type onload as OnLoadFn,
  type onsave as OnSaveFn,
  type setfertilityfn as SetFertilityFn,
} from './generated/slow_farmplot.schema';
import { PlantNormalInstance, PLANT_NORMAL_ID, type PlantNormalRecord } from './plant_normal';
import { definePrefabIds } from './prefabRegistration';
import {
  createArchiveEntity,
  PrefabInstance,
  type PrefabComponents,
  type PrefabEntityDefinition,
} from './prefabInstance';
import type { EntitySaveRecord } from './saveRecord';
import type { SoundEmitter } from './soundEmitter';
import { DefaultBurntStructureFn, WORLD_SCALE } from './standardcomponents';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import { BurnableBinding, type FireFxHost } from './treeFire';
import type { PrefabWorldContext } from './worldContext';

export const FARMPLOT_IDS = ['slow_farmplot', 'fast_farmplot'] as const;
export type FarmPlotId = (typeof FARMPLOT_IDS)[number];
type DecorId = keyof typeof CONFIG.decor;
type DecorPiece = { readonly prefab: DecorId; readonly position: readonly number[] };
const { clips } = CONFIG;

/** The plot's Asset("ANIM", "anim/farmplot.zip") and the farm_decor archive of its decor pieces. */
export const FARMPLOT_ARCHIVES = [
  { animation: CONFIG.archive, build: CONFIG.buildArchive },
  ...new Map(
    Object.values(CONFIG.decor).map(({ archive, buildArchive }) => [
      archive,
      { animation: archive, build: buildArchive },
    ]),
  ).values(),
] as const;

/** What a farm plot reaches in its world: SpawnPrefab of its crops and products, and SpawnSaveRecord of its crops. */
export interface FarmPlotWorld extends Partial<PrefabWorldContext> {
  readonly scheduler: GameTimeScheduler;
  readonly fire: FireFxHost;
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
  /** SpawnSaveRecord of a world entity's record. */
  restorePrefab(prefab: string, record: EntitySaveRecord): PrefabInstance | undefined;
  spawnItem: NonNullable<PrefabWorldContext['spawnItem']>;
  dropItem: NonNullable<PrefabWorldContext['dropItem']>;
}

/** farm_decor.lua makefn's inst: a non-networked piece of the plot's decor. */
export class FarmDecorInstance extends PrefabInstance {}

/** farmplot.lua plot(level)'s inst, with the fields the Lua sets on it. */
export class FarmPlotInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & {
    inspectable: Inspectable;
    grower?: Grower<FarmPlotInstance, PlantNormalInstance, ItemEntity>;
    lootdropper: LootDropper;
    workable: Workable<FarmPlotInstance>;
    savedrotation: SavedRotation;
    hauntable: Hauntable;
  };
  declare SoundEmitter: SoundEmitter;
  level!: number;
  /** inst.decor: RefreshDecor's pieces, parented to the plot. */
  decor: FarmDecorInstance[] = [];
  /** The shared resource cache the decor pieces' displays draw from. */
  sprites!: SpriteResources;
}

/** The decor is attached for as long as the plot exists. */
const DECOR_SHOWN = readonlySignal(createSignal(true));
/** The fx key of the plot's i-th decor piece. */
const decorKey = (i: number) => `decor${i}`;

const onhammered: OnHammeredFn = inst => {
  if (inst.components.burnable?.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  inst.components.grower?.Reset();
  inst.components.lootdropper.DropLoot();
  // SpawnPrefab("collapse_small") at the plot, fx:SetMaterial("wood").
  inst.worldServices?.fx?.collapse?.('small', inst.position, CONFIG.collapse.material);
  inst.remove();
};

const setfertilityfn: SetFertilityFn = (inst, fert_percent) => {
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation(
      (fert_percent <= 0 && clips.empty.name) ||
        (fert_percent <= 0.33 && clips.med2.name) ||
        (fert_percent <= 0.66 && clips.med1.name) ||
        clips.full.name,
    );
  }
};

/** makefn(bankname, buildname, animname, tag) of a decor piece, made as the plot's child. */
function SpawnDecor(inst: FarmPlotInstance, prefab: DecorId): FarmDecorInstance {
  const look = CONFIG.decor[prefab];
  const clip = { name: look.animation, held: true, billboard: true };
  const piece = new FarmDecorInstance(prefab, new SpriteState(clip), undefined, inst.status);
  const source = inst.sprites.archive(
    { animationArchive: look.archive, buildArchives: [look.buildArchive], bank: look.bank },
    { dynamicParent: true, pickable: false },
  );
  createArchiveEntity(prefab, source, { ...clip, instance: piece }, prefab, decor => {
    for (const tag of look.tags) {
      decor.addTag(tag);
    }
    // --[[Non-networked entity]]
    decor.persists = look.persists;
  });
  return piece;
}

const RefreshDecor: RefreshDecorFn = (inst, burnt) => {
  for (const [i, piece] of inst.decor.splice(0).entries()) {
    inst.sprite.detachFx(decorKey(i));
    piece.remove();
  }
  const plot = CONFIG.plots[inst.prefab as FarmPlotId];
  const decor_table: readonly DecorPiece[] = burnt ? plot.burntDecor : plot.decor;
  for (const { prefab, position } of decor_table) {
    const item_inst = SpawnDecor(inst, prefab);
    // entity:SetParent(inst.entity) and Transform:SetPosition(unpack(offset)): a local offset under the plot.
    inst.AddChild(item_inst);
    item_inst.setPosition(position[0]! * WORLD_SCALE, position[1]! * WORLD_SCALE, position[2]! * WORLD_SCALE);
    inst.sprite.attachFx(decorKey(inst.decor.length), {
      sprite: item_inst.sprite,
      display: prefabDisplay(item_inst.transform.model)!,
      active: DECOR_SHOWN,
      sortLayer: 2,
    });
    inst.decor.push(item_inst);
  }
};

// Lua 224-226 OnBurntDirty: the client's net_bool listener; this project runs the master simulation only.

const OnBurnt: OnBurntFn = inst => {
  // inst._burnt:set(true) is the network copy of the burnt tag.
  RefreshDecor(inst, true);
};

const OnBuilt: OnBuiltFn = inst => {
  inst.SoundEmitter.PlaySound(
    inst.level < 3 ? 'dontstarve/common/farm_basic_craft' : 'dontstarve/common/farm_improved_craft',
  );
};

const onsave: OnSaveFn = (inst, data) => {
  if (inst.hasTag('burnt') || inst.components.burnable?.IsBurning()) {
    data.burnt = true;
  }
};

const onload: OnLoadFn = (inst, data) => {
  if (data.burnt) {
    inst.components.burnable!.onburnt?.(inst);
  }
};

const getstatus: GetStatusFn = inst =>
  (inst.hasTag('burnt') && 'BURNT') ||
  (!inst.components.grower!.IsFertile() && 'NEEDSFERTILIZER') ||
  (!inst.components.grower!.IsEmpty() && 'GROWING') ||
  undefined;

const OnHaunt: OnHauntFn = inst => {
  const grower = inst.components.grower;
  // math.random() <= TUNING.HAUNT_CHANCE_ALWAYS (1) always holds.
  if (grower !== undefined && grower.cycles_left > 0) {
    grower.cycles_left = Math.max(0, grower.cycles_left - 1);
    setfertilityfn(inst, grower.cycles_left / grower.max_cycles_left);
    // hauntable.hauntvalue = TUNING.HAUNT_COOLDOWN_TINY.
    inst.components.hauntable.SetHauntValue(1);
    return true;
  }
  return false;
};

/** plot(level)'s fn. */
function plot(prefab: FarmPlotId, world: FarmPlotWorld, sprites: SpriteResources): FarmPlotInstance {
  const level = CONFIG.plots[prefab].level;
  // SetBank / SetBuild("farmplot"), PlayAnimation("full").
  const inst = new FarmPlotInstance(prefab, new SpriteState({ name: clips[CONFIG.initialClip].name, held: true }));
  inst.BindWorld(world);
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // SetOrientation(OnGround), SetLayer(LAYER_BACKGROUND), SetSortOrder(3).
  inst.sprite.setGround(0);
  inst.sprite.setMeshOrder(-0.5 + (CONFIG.sortOrder - 3) * 0.01);

  inst.level = level;
  inst.sprites = sprites;
  inst.decor = [];
  RefreshDecor(inst, false);
  inst.onRemove(() => {
    for (const i of inst.decor.keys()) {
      inst.sprite.detachFx(decorKey(i));
    }
  });

  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.nameoverride = CONFIG.inspectable.nameoverride;
  inspectable.getstatus = viewed => (viewed instanceof FarmPlotInstance ? getstatus(viewed) : undefined);

  // MakeLargeBurnable(inst, nil, nil, true) + MakeMediumPropagator(inst): DefaultBurntStructureFn, whose burntup runs
  // OnBurnt; the structure's DefaultBurnFn / DefaultExtinguishFn change nothing here.
  const burn = new BurnableBinding(
    inst,
    {
      burnTime: CONFIG.burnfx.burnTime,
      fxLevel: CONFIG.burnfx.level,
      propagator: CONFIG.propagator,
      onBurnt: () => {
        DefaultBurntStructureFn(inst);
        burn.dispose();
      },
    },
    world,
  );
  inst.onRemove(() => burn.dispose());

  inst.OnSave = onsave;
  inst.OnLoad = onload;

  inst.ListenForEvent('burntup', () => OnBurnt(inst));
  inst.ListenForEvent('onbuilt', () => OnBuilt(inst));

  const grower = addComponent(inst, 'grower', Grower<FarmPlotInstance, PlantNormalInstance, ItemEntity>, {
    spawnCrop: () => {
      const crop = world.spawnPrefab(PLANT_NORMAL_ID, inst.position);
      if (!(crop instanceof PlantNormalInstance)) {
        throw new Error('SpawnPrefab("plant_normal") made no plant');
      }
      return crop;
    },
    spawnSaveRecord: record => {
      const { x, z, prefab: _prefab, ...saved } = record as PlantNormalRecord;
      const crop = world.restorePrefab(PLANT_NORMAL_ID, { ...saved, transform: { position: [x, 0, z], rotationY: 0 } });
      return crop instanceof PlantNormalInstance ? crop : undefined;
    },
    spawnItem: prefab => world.spawnItem({ itemId: prefab, count: 1 }),
    placeItem: (item, position) => world.dropItem(item, position),
    itemPlanted: (doer, pos) => world.worldEvents?.emit('itemplanted', { doer, pos }),
  });
  grower.level = CONFIG.plots[prefab].grower.level;
  grower.onplantfn = () => inst.SoundEmitter.PlaySound('dontstarve/wilson/plant_seeds');
  grower.croppoints = CONFIG.plots[prefab].grower.croppoints.map(({ x, y, z }) => ({
    x: x * WORLD_SCALE,
    y: y * WORLD_SCALE,
    z: z * WORLD_SCALE,
  }));
  grower.growrate = CONFIG.plots[prefab].grower.growrate;

  grower.max_cycles_left = CONFIG.plots[prefab].grower.max_cycles_left;
  grower.cycles_left = grower.max_cycles_left;
  grower.setfertility = setfertilityfn;

  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst), STRUCTURE_LOOT_RECIPES);
  const workable = addComponent(inst, 'workable', Workable<FarmPlotInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(onhammered);

  addComponent(inst, 'savedrotation', SavedRotation);

  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(CONFIG.hauntable.cooldown);
  hauntable.SetOnHauntFn(() => OnHaunt(inst));

  return inst;
}

/**
 * The Prefabs farmplot.lua returns: slow_farmplot (plot(2)) and fast_farmplot (plot(3)). Its decor pieces are the
 * plot's children, made by the plot rather than registered on their own; the placers are not ported, as the plot has
 * no recipe.
 */
export function farmPlotPrefabs(
  world: FarmPlotWorld,
): Readonly<Record<FarmPlotId, PrefabEntityDefinition<FarmPlotInstance>>> {
  const definition = (prefab: FarmPlotId): PrefabEntityDefinition<FarmPlotInstance> => ({
    fn: (_position, sprites) => plot(prefab, world, sprites),
    assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.buildArchive], bank: CONFIG.bank },
    minimapIcon: CONFIG.plots[prefab].minimapIcon,
  });
  return { slow_farmplot: definition('slow_farmplot'), fast_farmplot: definition('fast_farmplot') };
}

export const farmPlotRegistration = {
  create: farmPlotPrefabs,
  families: { farmPlots: definePrefabIds(FARMPLOT_IDS, true) },
};
