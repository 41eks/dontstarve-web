import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { ErasablePaper } from '../../componets/src/erasablepaper';
import { Fuel } from '../../componets/src/fuel';
import { luaFunction } from '../../componets/src/luaTrace';
import { Named } from '../../componets/src/named';
import { STRINGS } from '../../componets/src/stringutil';
import { addComponent } from './components';
import { SKETCH_CONFIG as CONFIG } from './generated/sketch.schema';
import type * as Lua from './generated/sketch.schema';
import catalog from './groundItems.json' with { type: 'json' };
import { bindItemWorld, GROUND_ART_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

/** SetPrefabName (Lua 116): what every sketch is, and is saved as, whichever prefab spawned it. */
export const SKETCH_ID = CONFIG.prefab;
/** Lua 6-52. A row's index + 1 is an inst's sketchid. */
const SKETCHES: readonly { readonly item: string; readonly recipe: string; readonly image?: string }[] =
  CONFIG.sketches;
/** `<item>_sketch` (Lua 185): prefabs that can be spawned or given, whose inst is a `sketch`. */
export const SPECIFIC_SKETCH_IDS: readonly string[] = SKETCHES.map(({ item }) => `${item}_sketch`);

const NAMES: Readonly<Record<string, string | undefined>> = STRINGS.NAMES;
const IMAGES: Readonly<Record<string, { readonly icon: string; readonly atlas: string } | undefined>> =
  catalog.items.sketch.inventoryImageVariants;

/** sketch.lua's inst: which statue it draws, and what sculptingtable.lua asks it. */
export class SketchInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    erasablepaper: ErasablePaper;
    named: Named;
  };
  sketchid: number = CONFIG.defaultSketchId;
  GetRecipeName!: Lua.GetRecipeName;
  GetSpecificSketchPrefab!: Lua.GetSpecificSketchPrefab;
}
registerItemEntityClass(SKETCH_ID, (...args) => new SketchInstance(...args));

/** `subfmt(STRINGS.NAMES.SKETCH, { item = STRINGS.NAMES[string.upper(recipe)] })` */
const sketchName = (recipe: string) => NAMES.SKETCH!.replace('{item}', NAMES[recipe.toUpperCase()]!);

/** The name and image of the inst's row (Lua 81-84, 163-167). */
function setSketch(inst: SketchInstance): void {
  const { recipe, image } = SKETCHES[inst.sketchid - 1];
  inst.components.named.SetName(sketchName(recipe));
  if (image !== undefined) {
    const { icon, atlas } = IMAGES[`${image}.tex`]!;
    inst.components.inventoryitem.ChangeImageName(icon, atlas);
  }
}

/** Lua 54-60. */
export const GetSketchID: Lua.GetSketchID = item => {
  // Lua 55-56
  const i = SKETCHES.findIndex(v => v.item === item);
  // Lua 57
  return i < 0 ? undefined : i + 1;
};

// Not ported (Lua 62-68, 71-72): GetSketchIDFromName, for a record without data; onsave always writes sketchitem.
// export const GetSketchIDFromName: Lua.GetSketchIDFromName = name => {};

/** Lua 70-85. */
export const onload: Lua.onload = luaFunction('onload', (inst, data) => {
  // Not ported (Lua 74-75): data.sketchid, which onsave no longer writes.
  // Lua 76
  if (data.sketchitem !== undefined) {
    // Lua 77
    inst.sketchid = GetSketchID(data.sketchitem) ?? 1;
  }
  // Lua 81-84
  setSketch(inst);
});

/** Lua 87-89. */
export const onsave: Lua.onsave = luaFunction('onsave', (inst, data) => {
  // Lua 88
  data.sketchitem = SKETCHES[inst.sketchid - 1].item;
});

/** Lua 91-93. */
export const GetRecipeName: Lua.GetRecipeName = inst => SKETCHES[inst.sketchid - 1].recipe;

/** Lua 95-97. */
export const GetSpecificSketchPrefab: Lua.GetSpecificSketchPrefab = inst =>
  `${SKETCHES[inst.sketchid - 1].item}_sketch`;

/** Lua 99-151. */
function fn(world: ItemPrefabWorld): ReturnType<Lua.fn> {
  // Lua 100, 102-104, 116
  const inst = world.newItem(SKETCH_ID, (...args) => new SketchInstance(...args));

  // Lua 108-110
  inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.idle].name, held: !CONFIG.loop, billboard: true });

  // Lua 114. `_named` (Lua 113, 129) is the replica's tag, which the MasterSim takes off before `named` is added.
  inst.addTag(CONFIG.tag);

  // Lua 118
  inst.pickupsound = CONFIG.pickupSound;

  // Lua 106, 120: MakeInventoryPhysics and MakeInventoryFloatable
  bindItemWorld(inst, world);

  // Lua 131-132, 134: every item inst has inspectable and inventoryitem.
  addComponent(inst, 'named', Named);
  // Lua 135
  addComponent(inst, 'erasablepaper', ErasablePaper);

  // Lua 137-138
  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.fuel;

  // Lua 140
  MakeHauntableLaunch(inst);

  // Lua 142
  inst.OnLoad = (_, data) => onload(inst, data);
  // Lua 143
  inst.OnSave = (_, data) => onsave(inst, data);

  // Lua 145
  inst.sketchid = CONFIG.defaultSketchId;

  // Lua 147-148
  inst.GetRecipeName = GetRecipeName;
  inst.GetSpecificSketchPrefab = GetSpecificSketchPrefab;

  // Lua 150
  return inst;
}

/** Lua 153-172. */
function MakeSketchPrefab(
  world: ItemPrefabWorld,
  sketchid: Parameters<Lua.MakeSketchPrefab>[0],
): ReturnType<Lua.MakeSketchPrefab> {
  return () => {
    // Lua 155
    const inst = fn(world);
    // Lua 161
    inst.sketchid = sketchid;
    // Lua 163-167
    setSketch(inst);
    // Lua 169
    return inst;
  };
}

/** Lua 174-187: `sketch` and one `<item>_sketch` per row. */
export function sketchPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  const prefab = (make: () => SketchInstance): ItemPrefabDefinition => ({
    fn: make,
    assets: GROUND_ART_DEFINITIONS[SKETCH_ID],
    assetOptions: { instancedAnimations: 'all' },
    onSpawned: inst => world.configureItem(inst),
  });
  return {
    [SKETCH_ID]: prefab(() => fn(world)),
    ...Object.fromEntries(SPECIFIC_SKETCH_IDS.map((id, i) => [id, prefab(MakeSketchPrefab(world, i + 1))])),
  };
}
