import { SpriteState } from '@dontstarve-web/display';
import { ItemEntity } from '@dontstarve-web/inventory';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { Burnable } from '../../componets/src/burnable';
import { Crop, type CropHarvester } from '../../componets/src/crop';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import type { Propagator } from '../../componets/src/propagator';
import { Witherable } from '../../componets/src/witherable';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import {
  PLANT_NORMAL_CONFIG as CONFIG,
  type GetStatus as GetStatusFn,
  type OnDigUp as OnDigUpFn,
  type OnHaunt as OnHauntFn,
  type SpawnDugFX as SpawnDugFXFn,
  type onburnt as OnBurntFn,
  type onmatured as OnMaturedFn,
  type onwithered as OnWitheredFn,
} from './generated/plant_normal.schema';
import { definePrefabIds } from './prefabRegistration';
import { POPULATING, PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import type { HeldEntityRecord } from './saveRecord';
import { BurnableBinding, type FireFxHost } from './treeFire';
import type { PrefabWorldContext } from './worldContext';

export const PLANT_NORMAL_ID = 'plant_normal' as const;
export const PLANT_DUG_FX_IDS = ['plant_dug_small_fx', 'plant_dug_medium_fx', 'plant_dug_large_fx'] as const;
export type PlantDugFxId = (typeof PLANT_DUG_FX_IDS)[number];
type DugSize = 'small' | 'medium' | 'large';
const { clips } = CONFIG;
/** MakePlant's Asset("ANIM", "anim/plant_normal.zip"), and assets_fx's plant_normal_ground of the dug fx. */
export const PLANT_NORMAL_ARCHIVE = CONFIG.archive;
export const PLANT_DUG_FX_ARCHIVE = CONFIG.dug.plant_dug_small_fx.archive;

/** The harvester crop:Harvest gives the product to. */
export type PlantNormalHarvester = CropHarvester<ItemEntity>;

/**
 * What a plant_normal reaches in its world: SpawnPrefab of its products and of the dug fx, the ground an item is set
 * down on, and the weather its witherable reads.
 */
export interface PlantNormalWorld {
  readonly scheduler: GameTimeScheduler;
  readonly fire: FireFxHost;
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
  spawnItem: NonNullable<PrefabWorldContext['spawnItem']>;
  dropItem: NonNullable<PrefabWorldContext['dropItem']>;
  getLocalTemperature?(position: ReadonlyVector3): number;
  rain?: import('@dontstarve-web/signals').ReadonlySignal<'none' | 'rain' | 'snow'>;
}

/** The save record of a crop a farm plot keeps: EntityScript:GetSaveRecord, with the position grower:OnLoad reads. */
export interface PlantNormalRecord extends HeldEntityRecord {
  x: number;
  y?: number;
  z: number;
}

/** plant_normal.lua MakePlant("plant_normal", "plant_normal", false)'s fn inst. */
export class PlantNormalInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & {
    crop: Crop<PlantNormalInstance, ItemEntity, PlantNormalHarvester>;
    witherable: Witherable;
    inspectable: Inspectable;
    workable: Workable<PlantNormalInstance>;
    hauntable: Hauntable;
    burnable?: Burnable;
    propagator?: Propagator;
  };
  /** The world fn made the plant in, which its callbacks spawn products and fx in. */
  world!: PlantNormalWorld;

  /** EntityScript:GetSaveRecord: the record also holds the position, which grower:OnLoad puts the crop back at. */
  // conventions-allow instance-method: the engine's EntityScript:GetSaveRecord, which grower:OnSave calls on each crop.
  override GetSaveRecord(): PlantNormalRecord {
    const { x, z } = this.position;
    return { ...super.GetSaveRecord(), x, z };
  }
}

/** MakeFX(size)'s fn inst. */
export class PlantDugFxInstance extends PrefabInstance {}

/** SpawnPrefab of an item made at the plant, in its world. */
function spawnItem(world: PlantNormalWorld, prefab: string): ItemEntity {
  return world.spawnItem({ itemId: prefab, count: 1 });
}

const SpawnDugFX: SpawnDugFXFn = (inst, size) => {
  const world = inst.world;
  const fx = world.spawnPrefab(`plant_dug_${size}_fx`, inst.position);
  if (!(fx instanceof PlantDugFxInstance)) {
    throw new Error(`SpawnPrefab("plant_dug_${size}_fx") made no dug fx`);
  }
  if (size !== 'small' && inst.prefab !== 'plant_normal_ground') {
    fx.sprite.setSymbolOverride('leaves', CONFIG.archive, 'leaves');
  }
  return fx;
};

const onmatured: OnMaturedFn = inst => {
  if (!POPULATING) {
    inst.SoundEmitter!.PlaySound(CONFIG.matureSound);
  }
  const product = inst.components.crop.product_prefab!;
  inst.sprite.setSymbolOverride(CONFIG.swapSymbol, `${product}.zip`, `${product}01`);
  inst.components.workable.SetWorkAction(undefined);
  // Not ported (Lua 36-41): halloweenmoonmutable is not ported.
  //   local veg = VEGGIES[inst.components.crop.product_prefab]
  //   if veg ~= nil and veg.halloweenmoonmutable_settings ~= nil then
  //       inst:AddComponent("halloweenmoonmutable")
  //       inst.components.halloweenmoonmutable:SetPrefabMutated(veg.halloweenmoonmutable_settings.prefab)
  //       inst.components.halloweenmoonmutable:SetOnMutateFn(veg.halloweenmoonmutable_settings.onmutatefn)
  //   end
  // Lua 42-44: only plant_normal_ground has a timer.
};

const onwithered: OnWitheredFn = inst => {
  inst.sprite.setSymbolOverride(CONFIG.swapSymbol);
  inst.components.workable.SetWorkAction(undefined);
  // Lua 50-52: only plant_normal_ground has a timer.
};

// Lua 55-62 CalcPerish and 64-68 onharvest: only plant_normal_ground (its rotting timer) uses them.

const onburnt: OnBurntFn = inst => {
  const crop = inst.components.crop;
  const world = inst.world;
  if (crop.product_prefab !== undefined) {
    let product: ItemEntity;
    if (inst.components.witherable.IsWithered()) {
      product = spawnItem(world, 'ash');
    } else if (!crop.IsReadyForHarvest()) {
      product = spawnItem(world, 'seeds_cooked');
    } else {
      const temp = spawnItem(world, crop.product_prefab);
      const cooked = temp.components.cookable?.product;
      product = spawnItem(world, typeof cooked === 'string' ? cooked : 'seeds_cooked');
      // Lua 80-82: CalcPerish is 1 without plant_normal_ground's rotting timer, so (1 + 1) * .5 leaves it fresh.
      product.components.perishable?.SetPercent(1);
      temp.remove();
    }
    // Lua 86-88: plant_normal has no stackable.
    world.dropItem(product, inst.position);
  }

  const grower = crop.grower;
  if (grower !== undefined && grower.components.grower !== undefined) {
    grower.components.grower.RemoveCrop(inst);
  }

  inst.remove();
};

const OnDigUp: OnDigUpFn = inst => {
  const crop = inst.components.crop;
  const harvested = crop.Harvest();
  if (harvested !== undefined) {
    const [, product] = harvested;
    // Harvest set it down at the plant; it is thrown from there.
    if (product instanceof ItemEntity) {
      const { x, y, z } = inst.getPosition();
      product.components.inventoryitem.DoDropPhysics(x, y, z, true);
    }
    SpawnDugFX(inst, inst.components.witherable.IsWithered() ? 'small' : 'large');
    return;
  }

  SpawnDugFX(inst, crop.growthpercent < 0.4 ? 'small' : crop.growthpercent < 0.7 ? 'medium' : 'large');

  const grower = crop.grower;
  if (grower !== undefined && grower.isValid() && grower.components.grower !== undefined) {
    grower.components.grower.RemoveCrop(inst);
    crop.grower = undefined;
    return;
  }
  inst.remove();
};

const GetStatus: GetStatusFn = inst =>
  (inst.hasTag('withered') && 'WITHERED') || (inst.components.crop.IsReadyForHarvest() && 'READY') || 'GROWING';

const OnHaunt: OnHauntFn = (inst, haunter) => {
  const crop = inst.components.crop;
  if (!(crop.IsReadyForHarvest() || inst.hasTag('withered'))) {
    const fert = spawnItem(inst.world, 'spoiled_food');
    const fertilizer = fert.components.fertilizer;
    // fert.components.fertilizer.fertilize_sound = nil: a haunt fertilizes silently.
    crop.Fertilize(
      { components: { ...(fertilizer && { fertilizer: { fertilizervalue: fertilizer.fertilizervalue } }) } },
      haunter as never,
    );
  } else {
    inst.components.workable.Destroy(haunter as never);
  }
  return true;
};

// Lua 155-187: MakeRotten, OnTimerDone, OnSave and OnLoad belong to plant_normal_ground, which is not ported: its only
// planting path (veggies.lua) is commented out.

/** MakePlant("plant_normal", "plant_normal", false)'s fn. */
function fn(world: PlantNormalWorld): PlantNormalInstance {
  // SetBank / SetBuild(build), PlayAnimation("grow"): crop's SetPercent holds it at the growth.
  const inst = new PlantNormalInstance(PLANT_NORMAL_ID, new SpriteState({ name: clips.grow.name, held: true }));
  inst.world = world;
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  // SetFinalOffset(3): in front of what stands at the same foot, as the plot under it.
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);
  for (const layer of CONFIG.hiddenLayers) {
    inst.sprite.hideLayer(layer);
  }
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  const crop = addComponent(
    inst,
    'crop',
    Crop<PlantNormalInstance, ItemEntity, PlantNormalHarvester>,
    world.scheduler,
    {
      spawn: prefab => spawnItem(world, prefab),
      place: (product, position) => world.dropItem(product, position),
    },
  );
  crop.SetOnMatureFn(onmatured);
  crop.SetOnWitheredFn(onwithered);

  addComponent(
    inst,
    'witherable',
    Witherable,
    undefined,
    world.scheduler,
    () => world.getLocalTemperature?.(inst.position) ?? 20,
    world.rain,
  );

  addComponent(inst, 'inspectable', Inspectable).getstatus = viewed =>
    viewed instanceof PlantNormalInstance ? GetStatus(viewed) : undefined;
  // name ~= "plant_normal" only for plant_normal_ground, which is not ported.

  const workable = addComponent(inst, 'workable', Workable<PlantNormalInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(OnDigUp);

  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetHauntValue(CONFIG.hauntable.hauntvalue);
  hauntable.SetOnHauntFn((_inst, haunter) => OnHaunt(inst, haunter));

  // MakeSmallBurnable(inst) + MakeSmallPropagator(inst), SetOnBurntFn(onburnt), and the ignite and extinguish
  // handlers cleared "so we don't stomp our .persists flag".
  const burn = new BurnableBinding(
    inst,
    {
      burnTime: CONFIG.burnfx.burnTime,
      fxLevel: CONFIG.burnfx.level,
      propagator: CONFIG.propagator,
      onBurnt: () => onburnt(inst),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());

  // Lua 130-138: isground only.

  inst.ListenForEvent('onhalloweenmoonmutate', () => {
    const grower = crop.grower;
    if (grower !== undefined && grower.components.grower !== undefined) {
      crop.matured = false;
      crop.growthpercent = 0;
      crop.product_prefab = undefined;
      grower.components.grower.RemoveCrop(inst);
    }
  });

  return inst;
}

/** MakeFX(size)'s fn: the dug-up leaves, which erode away once their clip ends. */
function MakeFX(size: DugSize, world: PlantNormalWorld): PlantDugFxInstance {
  const { animation, tags } = CONFIG.dug[`plant_dug_${size}_fx`];
  const inst = new PlantDugFxInstance(`plant_dug_${size}_fx`, new SpriteState({ name: animation, held: true }));
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  for (const tag of tags) {
    inst.addTag(tag);
  }
  inst.persists = false;
  // ListenForEvent("animover", ErodeAway): simutil.lua ErodeAway, once the clip ends.
  const erosion = new ErodeAway(
    world.scheduler,
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
  );
  inst.sprite.playOnce(animation, () => erosion.start());
  inst.onRemove(() => erosion.dispose());
  return inst;
}

/** The Prefabs plant_normal.lua returns, without plant_normal_ground. */
export function plantNormalPrefabs(
  world: PlantNormalWorld,
): Readonly<
  Record<typeof PLANT_NORMAL_ID, PrefabEntityDefinition<PlantNormalInstance>> &
    Record<PlantDugFxId, PrefabEntityDefinition<PlantDugFxInstance>>
> {
  const dug = (size: DugSize): PrefabEntityDefinition<PlantDugFxInstance> => {
    const { archive, bank } = CONFIG.dug[`plant_dug_${size}_fx`];
    return {
      fn: () => MakeFX(size, world),
      // SpawnDugFX's OverrideSymbol("leaves", "plant_normal", "leaves") draws from plant_normal's build.
      assets: { animationArchive: archive, buildArchives: [archive, CONFIG.archive], bank },
    };
  };
  return {
    [PLANT_NORMAL_ID]: {
      fn: () => fn(world),
      // The products onmatured swaps into swap_grown: the Asset list's extra builds, and the builds of the veggies
      // seeds.lua pickproduct also draws, which DST loads with those veggies' own prefabs.
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [
          CONFIG.buildArchive,
          ...CONFIG.productArchives,
          ...['watermelon', 'tomato', 'potato', 'asparagus', 'onion'].map(veggie => `${veggie}.zip`),
        ],
        bank: CONFIG.bank,
      },
    },
    plant_dug_small_fx: dug('small'),
    plant_dug_medium_fx: dug('medium'),
    plant_dug_large_fx: dug('large'),
  };
}

export const plantNormalRegistration = {
  create: plantNormalPrefabs,
  families: {
    // A farm plot's crops are persists = false and saved inside its grower record; a plant spawned alone saves itself.
    plantNormal: definePrefabIds([PLANT_NORMAL_ID], true),
    plantDugFx: definePrefabIds([], PLANT_DUG_FX_IDS),
  },
};
