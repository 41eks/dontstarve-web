import { mockSpawnSaveRecord } from '../../../tests/fixtures/mockSpawnPrefab';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { TheSim } from '../../prefab/src/TheSim';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { scheduler } from '../src/gameTimeScheduler';
import { Crop, type CropInst, type CropProduct } from '../src/crop';
import { Grower, type GrowerCrop } from '../src/grower';
import { Witherable } from '../src/witherable';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

type World = ReturnType<typeof bindTestWorld>;

interface TestProduct extends CropProduct {
  removed: boolean;
  readonly position: Vector3;
  components: { cookable?: { product?: string } };
}

function spawnProduct(prefab: string): TestProduct {
  const product: TestProduct = {
    prefab,
    removed: false,
    position: new Vector3(),
    setPosition: (x, y, z) => void product.position.set(x, y, z),
    components: prefab === 'carrot' ? { cookable: { product: 'carrot_cooked' } } : {},
    remove() {
      product.removed = true;
    },
  };
  return product;
}

/** A plant_normal inst as crop.lua and witherable.lua read it. */
class TestPlant implements CropInst, GrowerCrop {
  readonly tags = new Set<string>();
  readonly position = new Vector3();
  isRemoved = false;
  persists = true;
  readonly anims: string[] = [];
  readonly percents: [string, number][] = [];
  lights: { light: { peek(): { radius: number } }; GetDistanceSqToPoint(p: Vector3): number }[] = [];
  readonly AnimState = {
    PlayAnimation: (name: string) => void this.anims.push(name),
    SetPercent: (name: string, p: number) => void this.percents.push([name, p]),
  };
  readonly components: { crop: Crop<TestPlant, TestProduct>; witherable?: Witherable };

  constructor() {
    TheSim.BindEnts({ FindEntities: () => this.lights as never, FindFirstEntityWithTag: () => undefined });
    this.components = {
      crop: new Crop<TestPlant, TestProduct>(this),
    };
  }
  hasTag(tag: string): boolean {
    return this.tags.has(tag) || this.components.crop.derivedTags.value.includes(tag);
  }
  addTag(tag: string): void {
    this.tags.add(tag);
  }
  removeTag(tag: string): void {
    this.tags.delete(tag);
  }
  getPosition(): Vector3 {
    return this.position.clone();
  }
  setPosition(x: number, y: number, z: number): void {
    this.position.set(x, y, z);
  }
  remove(): void {
    this.isRemoved = true;
    this.components.crop.OnRemoveEntity();
  }
  GetSaveRecord() {
    return {
      prefab: 'plant_normal',
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      crop: this.components.crop.OnSave(),
    };
  }
}

/** SpawnPrefab of a crop's product at a position, as the global does it. */
function productAt(prefab: string, at: Vector3): TestProduct {
  const product = spawnProduct(prefab);
  product.position.copy(at);
  return product;
}

describe('crop', () => {
  beforeEach(() => mockSpawnPrefab(productAt));

  let world: World;

  beforeEach(() => {
    world = bindTestWorld();
  });
  afterEach(() => world.unbind());

  it('grows by day every 2 seconds, matures into its product and is harvested into the harvester inventory', () => {
    const plant = new TestPlant();
    const crop = plant.components.crop;
    const onmatured = vi.fn();
    crop.SetOnMatureFn(onmatured);
    expect(plant.hasTag('notreadyforharvest')).toBe(true);

    crop.StartGrowing('carrot', 10);
    scheduler.advance(4);
    expect(crop.growthpercent).toBeCloseTo(0.4);
    expect(plant.percents.at(-1)).toEqual(['grow', expect.closeTo(0.4)]);

    scheduler.advance(6);
    expect(crop.matured).toBe(true);
    expect(plant.hasTag('readyforharvest')).toBe(true);
    expect(onmatured).toHaveBeenCalledOnce();
    expect(plant.anims.at(-1)).toBe('grow_pst');
    expect(crop.task.value).toBeUndefined();

    const given: TestProduct[] = [];
    const harvester = { components: { inventory: { GiveItem: (item: TestProduct) => void given.push(item) } } };
    const [harvested, product] = crop.Harvest(harvester)!;
    expect(harvested).toBe(true);
    expect(product?.prefab).toBe('carrot');
    expect(given).toEqual([product]);
    // No farm plot owns it, so harvesting removes the crop itself.
    expect(plant.isRemoved).toBe(true);
    expect(crop.Harvest(harvester)).toBeUndefined();
  });

  it('withers for good after CROP_DARK_WITHER_TIME at night away from light, and yields cut grass', () => {
    const plant = new TestPlant();
    const crop = plant.components.crop;
    plant.components.witherable = new Witherable(plant, undefined, () => 20);
    world.cycle.set('night');

    crop.StartGrowing('carrot', 100);
    // A light within 0.7 of its radius keeps the crop growing.
    plant.lights = [{ light: { peek: () => ({ radius: 10 }) }, GetDistanceSqToPoint: () => 4 }];
    scheduler.advance(10);
    expect(crop.growthpercent).toBeCloseTo(0.1);
    expect(crop.cantgrowtime).toBe(0);

    plant.lights = [];
    scheduler.advance(720 + 2);
    expect(plant.hasTag('withered')).toBe(true);
    expect(crop.product_prefab).toBe('cutgrass');
    expect(crop.task.value).toBeUndefined();
    expect(plant.anims.at(-1)).toBe('picked');
    expect(plant.components.witherable.CanRejuvenate()).toBe(false);
    // Rain and cold never bring a crop back.
    plant.components.witherable.ForceRejuvenate();
    expect(plant.hasTag('withered')).toBe(true);

    expect(crop.Harvest()?.[1]?.prefab).toBe('cutgrass');
  });

  it('is fertilized by its fertilizer value except in freezing winter, and restores its growth from the save', () => {
    const plant = new TestPlant();
    const crop = plant.components.crop;
    crop.StartGrowing('carrot', 1000);
    const poop = { components: { fertilizer: { fertilizervalue: 300 } } };
    expect(crop.Fertilize(poop)).toBe(true);
    expect(crop.growthpercent).toBeCloseTo(0.3);

    world.season.set({ season: 'winter', progress: 0 });
    world.temperature.set(0);
    expect(crop.Fertilize(poop)).toBeUndefined();
    expect(crop.growthpercent).toBeCloseTo(0.3);
    // Below MIN_CROP_GROW_TEMP the crop does not grow at all.
    expect(crop.GetWorldGrowthRateMultiplier()).toBe(0);
    world.season.set({ season: 'autumn', progress: 0 });
    world.temperature.set(20);

    const saved = crop.OnSave();
    expect(saved).toEqual({ prefab: 'carrot', percent: expect.closeTo(0.3), rate: 0.001, matured: false });
    const loaded = new TestPlant();
    loaded.components.crop.OnLoad(saved);
    loaded.components.crop.LoadPostPass();
    expect(loaded.components.crop.task.value).toBeDefined();
    scheduler.advance(2);
    expect(loaded.components.crop.growthpercent).toBeCloseTo(0.302);
  });
});

describe('grower', () => {
  let world: World;

  beforeEach(() => {
    world = bindTestWorld();
  });
  afterEach(() => world.unbind());

  function plot() {
    const tags = new Set<string>();
    const burnt: TestProduct[] = [];
    mockSpawnPrefab((prefab, at) => {
      const product = productAt(prefab, at);
      burnt.push(product);
      return product;
    });
    const planted: unknown[] = [];
    const inst = {
      tags,
      position: new Vector3(10, 0, 20),
      addTag: (tag: string) => void tags.add(tag),
      removeTag: (tag: string) => void tags.delete(tag),
      getPosition: () => inst.position.clone(),
      ListenForEvent: vi.fn(() => () => {}),
      isValid: () => true,
      components: {} as { grower?: { RemoveCrop(crop: TestPlant): void } },
    };
    mockSpawnSaveRecord(record => {
      const plant = new TestPlant();
      plant.components.crop.OnLoad((record as unknown as ReturnType<TestPlant['GetSaveRecord']>).crop);
      return plant as never;
    });
    const grower = new Grower<typeof inst, TestPlant, TestProduct>(inst, {
      spawnCrop: () => new TestPlant(),
      itemPlanted: (doer, pos) => void planted.push([doer, pos]),
    });
    inst.components.grower = grower;
    grower.croppoints = [
      { x: 1, y: 0, z: 0 },
      { x: -1, y: 0, z: 0 },
    ];
    grower.growrate = 0.5;
    return { inst, grower, burnt, planted };
  }

  it('plants a crop at each crop point, spends a cycle when the last one is harvested and is refilled by fertilizer', () => {
    const { inst, grower, planted } = plot();
    grower.cycles_left = 3;
    expect(grower.derivedTags.value).toEqual(['fertile']);
    const seed = {
      prefab: 'carrot_seeds',
      components: { plantable: { growtime: 20, product: 'carrot' } },
      remove: vi.fn(),
    };

    expect(grower.PlantItem(seed, 'player')).toBe(true);
    expect(seed.remove).toHaveBeenCalledOnce();
    expect(planted).toEqual([['player', new Vector3(10, 0, 20)]]);
    expect(inst.tags.has('NOCLICK')).toBe(true);
    expect(grower.derivedTags.value).toEqual([]);
    const crops = [...grower.crops];
    expect(crops.map(c => c.position.toArray())).toEqual([
      [11, 0, 20],
      [9, 0, 20],
    ]);
    expect(crops.every(c => !c.persists && c.components.crop.rate === 1 / 10)).toBe(true);

    scheduler.advance(10);
    for (const c of crops) {
      c.components.crop.Harvest();
    }
    expect(crops.every(c => c.isRemoved)).toBe(true);
    expect(grower.isempty).toBe(true);
    expect(grower.cycles_left).toBe(2);
    expect(inst.tags.has('NOCLICK')).toBe(false);

    const setfertility = vi.fn();
    grower.setfertility = setfertility;
    grower.Fertilize({ components: { fertilizer: { soil_cycles: 10 } } });
    expect(grower.cycles_left).toBe(12);
    expect(grower.derivedTags.value).toEqual(['fullfertile']);
    expect(setfertility).toHaveBeenCalledWith(inst, 2);
  });

  it('saves its crops and restores them growing on the plot', () => {
    const { grower } = plot();
    grower.PlantItem({
      prefab: 'carrot_seeds',
      components: { plantable: { growtime: 20, product: 'carrot' } },
      remove() {},
    });
    scheduler.advance(4);
    const saved = grower.OnSave();
    expect(saved.crops).toHaveLength(2);
    expect(saved.cycles_left).toBe(1);

    const restored = plot();
    restored.grower.OnLoad(saved);
    const crops = [...restored.grower.crops];
    expect(crops.map(c => c.position.toArray())).toEqual([
      [11, 0, 20],
      [9, 0, 20],
    ]);
    expect(crops.every(c => !c.persists && c.components.crop.grower === restored.inst)).toBe(true);
    expect(restored.inst.tags.has('NOCLICK')).toBe(true);
    scheduler.advance(6);
    expect(crops.every(c => c.components.crop.matured)).toBe(true);
  });

  it('leaves a burnt product for each crop when the plot burns', () => {
    const { grower, burnt, inst } = plot();
    grower.PlantItem({
      prefab: 'carrot_seeds',
      components: { plantable: { growtime: 20, product: 'carrot' } },
      remove() {},
    });
    const [ripe, young] = grower.crops;
    ripe!.components.crop.Mature();
    void young;

    grower.Reset('fire');
    expect(burnt.filter(p => !p.removed).map(p => p.prefab)).toEqual(['carrot_cooked', 'seeds_cooked']);
    expect(burnt.find(p => p.prefab === 'carrot')?.removed).toBe(true);
    expect(grower.crops.size).toBe(0);
    expect(inst.tags.has('NOCLICK')).toBe(true);
    expect(inst.ListenForEvent).toHaveBeenCalledTimes(4);
  });
});
