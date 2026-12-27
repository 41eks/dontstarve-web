import { Vector3 } from 'three';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { TOTAL_DAY_TIME } from '../../componets/src/perishable';
import { Equippable } from '../../componets/src/equippable';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { HeavyObstaclePhysics } from '../../componets/src/heavyobstaclephysics';
import { LORDFRUITFLY_CONFIG } from './generated/lordfruitfly.schema';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { Submersible } from '../../componets/src/submersible';
import { SymbolSwapData } from '../../componets/src/symbolswapdata';
import { Weighable } from '../../componets/src/weighable';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import { Pickable } from './components/pickable';
import type { EquipmentArtOwner } from './equipmentVisual';
import { FARM_PLANTS_CONFIG } from './generated/farm_plants.schema';
import type * as Lua from './generated/potato_oversized.schema';
import { POTATO_OVERSIZED_CONFIG as CONFIG } from './generated/potato_oversized.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import { instLootSpawner, type ItemPrefabWorld } from './groundPrefab';
import {
  MakeHauntableWork,
  MakeHeavyObstaclePhysics,
  MakeMediumBurnable,
  MakeMediumPropagator,
} from './standardcomponents';

export { POTATO_OVERSIZED_CONFIG } from './generated/potato_oversized.schema';

/** The veggies whose fn_oversized and fn_oversized_rotten are ported. */
const NAME = CONFIG.baseName;
const ROTTEN = CONFIG.rotten;
export const OVERSIZED_VEGGIE_IDS = [CONFIG.prefab, ROTTEN.prefab] as const;

export function isOversizedVeggie(id: string): id is (typeof OVERSIZED_VEGGIE_IDS)[number] {
  return OVERSIZED_VEGGIE_IDS.some(prefab => prefab === id);
}

/** prefabs/veggies.lua fn_oversized and fn_oversized_rotten: a giant veggie, carried in the body slot. */
export class OversizedVeggie extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    heavyobstaclephysics: HeavyObstaclePhysics;
    submersible: Submersible;
    symbolswapdata: SymbolSwapData;
    lootdropper: LootDropper;
    /** Only the fresh one is weighed. */
    weighable?: Weighable;
    /** Only the rotten one is picked. */
    pickable?: Pickable;
  };
  /** What the unported gym (mightygym.lua) counts it as. */
  gymweight!: number;
  _base_name!: string;
  /** Whether a farm plant grew it, for the unported trophy scale. */
  from_plant?: boolean;
  harvested_on_day?: number;
}

for (const id of OVERSIZED_VEGGIE_IDS) {
  registerItemEntityClass(id, (...args) => new OversizedVeggie(...args));
}

/** The AnimState an equipment owner may have. */
const ownerAnimState = (owner: object) => (owner as Partial<Pick<EquipmentArtOwner, 'AnimState'>>).AnimState;

/** SpawnPrefab of the loot this project has: items, and loot_oversized_rot's fruitfly. */
const lootSpawner = (inst: OversizedVeggie): LootSpawn => {
  const spawn = instLootSpawner(inst);
  return (prefab, position, skinId) => {
    if (prefab === LORDFRUITFLY_CONFIG.minionPrefab) {
      return inst.worldServices?.spawnPrefab?.(
        prefab,
        new Vector3().copy(position),
      ) as unknown as ReturnType<LootSpawn>;
    }
    return Object.hasOwn(GROUND_ITEM_DEFINITIONS, prefab) ? spawn(prefab, position, skinId) : undefined;
  };
};

// Lua 204-210
const oversized_calcweightcoefficient: Lua.oversized_calcweightcoefficient = name => {
  const { weightData } = FARM_PLANTS_CONFIG.plants[`farm_plant_${name}` as `farm_plant_${typeof NAME}`];
  // Lua 205
  if (weightData[2] !== undefined && Math.random() < weightData[2]) {
    // Lua 206
    return (Math.random() + Math.random()) / 2;
  } else {
    // Lua 208
    return Math.random();
  }
};

// Lua 212-215
const oversized_onequip: Lua.oversized_onequip = (inst, owner) => {
  // Lua 213
  const swap = inst.components.symbolswapdata;
  // Lua 214
  ownerAnimState(owner)?.OverrideSymbol('swap_body', swap.build!, swap.symbol!);
};

// Lua 217-219
const oversized_onunequip: Lua.oversized_onunequip = (_inst, owner) => {
  // Lua 218
  ownerAnimState(owner)?.ClearOverrideSymbol('swap_body');
};

// Lua 221-224
const oversized_onfinishwork: Lua.oversized_onfinishwork = (inst, _chopper) => {
  // Lua 222
  inst.components.lootdropper.DropLoot();
  // Lua 223
  inst.remove();
};

// Lua 226-229
const oversized_onburnt: Lua.oversized_onburnt = inst => {
  // Lua 227
  inst.components.lootdropper.DropLoot();
  // Lua 228
  inst.remove();
};

// Lua 231-235
const oversized_makeloots: Lua.oversized_makeloots = (_inst, name) => {
  // Lua 232-233
  const product = name;
  const seeds = `${name}_seeds`;
  // Lua 234
  return [product, product, seeds, seeds, Math.random() < 0.75 ? product : seeds];
};

// Lua 237-264
const oversized_onperish: Lua.oversized_onperish = inst => {
  // Lua 239
  const owner = inst.components.inventoryitem.GetGrandOwner();
  // Not ported (Lua 240, 254-256, 261-263): there is no gym, whose mightygym would take the rotten weight in its slot.
  //   local gym = owner and owner:HasTag("gym") and owner or nil
  //   slot = gym.components.inventory:GetItemSlot(inst)
  //   gym.components.mightygym:LoadWeight(rot, slot)
  // Lua 244
  if (owner) {
    // Lua 245-248
    const loots = inst.components.lootdropper.loot!.map(() => 'spoiled_food');
    // Lua 249
    inst.components.lootdropper.SetLoot(loots);
    // Lua 250: a held inst is its owner's child, so it stands where the owner does.
    inst.components.lootdropper.DropLoot(owner.getPosition());
  } else {
    // Lua 252-253
    const rot = `${inst.prefab}_rotten`;
    inst.worldServices?.spawnGroundItem?.(
      { ...GROUND_ITEM_DEFINITIONS[rot]!, itemId: rot, count: 1 },
      inst.getPosition(),
    );
  }
  // Lua 259
  inst.remove();
};

// Lua 274-277
const Oversized_OnSave: Lua.Oversized_OnSave = (inst, data) => {
  // Lua 275
  data.from_plant = inst.from_plant ?? false;
  // Lua 276
  data.harvested_on_day = inst.harvested_on_day;
};

// Lua 279-284
const Oversized_OnPreLoad: Lua.Oversized_OnPreLoad = (inst, data) => {
  // Lua 280
  inst.from_plant = data?.from_plant !== false;
  // Lua 281-283
  if (data !== undefined) {
    inst.harvested_on_day = data.harvested_on_day;
  }
};

// Not ported (Lua 286-330): displayadjectivefn, dowaxfn and the waxed veggie's wax tasks; neither beeswax nor waxable is
// ported, so nothing can wax a giant veggie.

/** The statements fn_oversized and fn_oversized_rotten share: the art, tags, heavy physics and carrying. */
function newOversized(
  world: ItemPrefabWorld,
  config: typeof CONFIG | typeof ROTTEN,
): { inst: OversizedVeggie; carry(): void } {
  const inst = world.newItem(config.prefab);
  if (!(inst instanceof OversizedVeggie)) {
    throw new Error(`Expected giant veggie ${config.prefab}`);
  }
  // Lua 842-844, 1015-1017
  inst.sprite.resetPresentation({ name: config.idle, held: !config.loop, billboard: true });
  // Lua 847-850, 1020-1024
  for (const tag of config.tags) {
    inst.addTag(tag);
  }
  // Lua 851, 1025
  inst.gymweight = config.gymweight;
  // Not ported (Lua 853-857): pumpkincarvable; only the giant pumpkin is carved.
  // Lua 859-860, 1027-1028: MakeHeavyObstaclePhysics is the definition's `physics`.
  inst.physicsRadiusOverride = config.physicsRadius;
  // Lua 862, 1030
  inst._base_name = NAME;
  bindItemWorld(inst, world);
  // Lua 872-873, 1038-1039
  addComponent(inst, 'heavyobstaclephysics', HeavyObstaclePhysics).SetRadius(config.heavyRadius);
  return {
    inst,
    /** Lua 883-890, 1056-1064. */
    carry() {
      const { inventoryitem } = inst.components;
      inventoryitem.cangoincontainer = config.cangoincontainer;
      inventoryitem.SetSinks(config.sinks);
      const equippable = addComponent(inst, 'equippable', Equippable<OversizedVeggie>, config.equipslot);
      equippable.SetOnEquip(oversized_onequip);
      equippable.SetOnUnequip(oversized_onunequip);
      equippable.walkspeedmult = config.walkspeedmult;
    },
  };
}

/** Lua 892-895, 1044-1047. */
function makeHammerable(inst: OversizedVeggie, { workable }: typeof CONFIG | typeof ROTTEN): void {
  const component = addComponent(inst, 'workable', Workable<OversizedVeggie>);
  component.SetWorkAction(workable.action);
  component.SetOnFinishCallback(oversized_onfinishwork);
  component.SetWorkLeft(workable.workLeft);
}

/** Lua 914-918, 1075-1079. */
function makeFlammable(inst: OversizedVeggie): void {
  MakeMediumBurnable(inst).SetOnBurntFn(() => oversized_onburnt(inst));
  MakeMediumPropagator(inst);
  MakeHauntableWork(inst);
}

/** Lua 835-926. */
function fn_oversized(world: ItemPrefabWorld): OversizedVeggie {
  const { inst, carry } = newOversized(world, CONFIG);
  // Lua 870: TheWorld.state.cycles, the days the clock has run.
  inst.harvested_on_day = inst.harvested_on_day ?? Math.floor(GetTime() / TOTAL_DAY_TIME) + 1;
  // Lua 875-879
  const { perishable } = inst.components;
  perishable.SetPerishTime(CONFIG.perishTime);
  perishable.StartPerishing();
  perishable.onperishreplacement = undefined;
  perishable.perishfn = () => oversized_onperish(inst);
  carry();
  makeHammerable(inst, CONFIG);
  // Not ported (Lua 897-898): waxable:SetWaxfn(dowaxfn), above.
  // Lua 900-902
  addComponent(inst, 'submersible', Submersible);
  addComponent(inst, 'symbolswapdata', SymbolSwapData).SetData(...CONFIG.symbolSwapData);
  // Lua 904-909
  const [min, max] = CONFIG.weighable.minMax;
  const weighable = addComponent(inst, 'weighable', Weighable);
  weighable.type = CONFIG.weighable.type;
  weighable.Initialize(min, max);
  const coefficient = oversized_calcweightcoefficient(NAME);
  weighable.SetWeight(min + (max - min) * coefficient);
  // Lua 911-912
  addComponent(inst, 'lootdropper', LootDropper, lootSpawner(inst)).SetLoot(oversized_makeloots(inst, NAME));
  makeFlammable(inst);
  // Lua 920
  inst.from_plant = false;
  // Lua 922-923
  inst.OnSave = Oversized_OnSave;
  inst.OnPreLoad = Oversized_OnPreLoad;
  // Lua 925
  return inst;
}

// Not ported (Lua 928-1006): fn_oversized_waxed; only dowaxfn makes one.

/** Lua 1008-1082. */
function fn_oversized_rotten(world: ItemPrefabWorld): OversizedVeggie {
  const { inst, carry } = newOversized(world, ROTTEN);
  // Lua 1041-1042
  inst.components.inspectable!.nameoverride = ROTTEN.nameoverride;
  makeHammerable(inst, ROTTEN);
  // Lua 1049-1053
  const pickable = addComponent(inst, 'pickable', Pickable, undefined, undefined, 1, undefined, undefined, undefined, {
    onRemove: () => inst.remove(),
  });
  pickable.remove_when_picked = ROTTEN.pickable.removeWhenPicked;
  pickable.SetUp(undefined);
  pickable.use_lootdropper_for_product = ROTTEN.pickable.useLootdropperForProduct;
  pickable.picksound = ROTTEN.pickable.picksound;
  carry();
  // Lua 1066-1068
  addComponent(inst, 'submersible', Submersible);
  addComponent(inst, 'symbolswapdata', SymbolSwapData).SetData(...ROTTEN.symbolSwapData);
  // Lua 1070-1071
  addComponent(inst, 'lootdropper', LootDropper, lootSpawner(inst)).SetLoot(ROTTEN.loot);
  // Lua 1073
  inst.components.inventoryitem.ChangeImageName(`${ROTTEN.image}.tex`, GROUND_ITEM_DEFINITIONS[ROTTEN.prefab]!.atlas);
  makeFlammable(inst);
  // Lua 1081
  return inst;
}

/** prefabs/veggies.lua MakeVeggie's `<name>_oversized` and `<name>_oversized_rotten`. */
export function oversizedVeggiePrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  const definition = (
    config: typeof CONFIG | typeof ROTTEN,
    fn: (world: ItemPrefabWorld) => OversizedVeggie,
  ): ItemPrefabDefinition => ({
    assets: GROUND_ITEM_DEFINITIONS[config.prefab]!,
    physics: { make: MakeHeavyObstaclePhysics, radius: config.physicsRadius },
    fn: () => fn(world),
    onSpawned: inst => world.configureItem(inst),
  });
  return {
    [CONFIG.prefab]: definition(CONFIG, fn_oversized),
    [ROTTEN.prefab]: definition(ROTTEN, fn_oversized_rotten),
  };
}
