import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { BookResult } from '../../componets/src/book';
import type { SimpleMagicGrower } from '../../componets/src/simplemagicgrower';
import type { Witherable } from '../../componets/src/witherable';
import type { BookReader, BookWorld } from './books';
import type { Pickable } from './components/pickable';
import type * as Lua from './generated/book_horticulture.schema';
import { BOOK_HORTICULTURE_CONFIG as CONFIG } from './generated/book_horticulture.schema';
import type { LeifInstance } from './leif';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';

export const BOOK_HORTICULTURE_SPELL_ID = CONFIG.spell.prefab;

/** TUNING.BOOK_GARDENING_UPGRADED_MAX_TARGETS: the most an imported spell, of either horticulture book, may have left. */
export const BOOK_GARDENING_UPGRADED_MAX_TARGETS = 15;

/** A plant a gardening book may grow. */
export type GrowthTarget = PrefabInstance & {
  components: PrefabInstance['components'] & {
    pickable?: Pickable;
    witherable?: Witherable;
    simplemagicgrower?: SimpleMagicGrower;
  };
  /** farm_plants.lua and weed_plants.lua: the delay their domagicgrowthfn starts with. */
  magic_growth_delay?: number;
};

// Not ported (Lua 33-47): MaximizePlant is reached only by book_horticulture_upgraded's maximize.

// Lua 49-113. `maximize` is always nil here: only book_horticulture_upgraded, which is not ported, sets it.
/** helper function for book_gardening */
export const trygrowth = ((inst: GrowthTarget): boolean => {
  if (
    // Lua 50-52
    !inst.isValid() ||
    inst.inlimbo ||
    inst.components.witherable?.IsWithered()
  ) {
    return false;
  }

  // Lua 57-60
  if (inst.hasTag('leif')) {
    (inst as unknown as LeifInstance).components.sleeper.GoToSleep(1000);
    return true;
  }

  // Not ported (Lua 62-64): book_horticulture_upgraded only.
  //   if maximize then
  //       MaximizePlant(inst)
  //   end

  // Lua 66
  const { growable } = inst.components;
  if (growable !== undefined) {
    // If we're a tree and not a stump, or we've explicitly allowed magic growth, do the growth.
    if (growable.magicgrowable || ((inst.hasTag('tree') || inst.hasTag('winter_tree')) && !inst.hasTag('stump'))) {
      // Lua 69
      if (inst.components.simplemagicgrower !== undefined) {
        inst.components.simplemagicgrower.StartGrowing();
        return true;
      } else if (growable.domagicgrowthfn !== undefined) {
        // Lua 74: maximize and 2 or nil
        inst.magic_growth_delay = undefined;
        growable.DoMagicGrowth();
        return true;
      } else {
        // Lua 79
        return growable.DoGrowth();
      }
    }
  }

  // Lua 84
  const { pickable } = inst.components;
  if (pickable !== undefined) {
    if (pickable.canBePicked && pickable.canInteractWith) {
      return false;
    }
    if (pickable.finishGrowing()) {
      pickable.ConsumeCycles(1); // magic grow is hard on plants
      return true;
    }
  }

  // Lua 94
  const { crop } = inst.components;
  if (crop !== undefined && (crop.rate ?? 0) > 0) {
    if (crop.DoGrow(1 / crop.rate!, true)) {
      return true;
    }
  }

  // Not ported (Lua 100-110): the harvestable component and mushroom_farm.
  //   if inst.components.harvestable ~= nil and inst.components.harvestable:CanBeHarvested() and inst:HasTag("mushroom_farm") then
  //       if inst.components.harvestable:IsMagicGrowable() then
  //           inst.components.harvestable:DoMagicGrowth()
  //           return true
  //       else
  //           if inst.components.harvestable:Grow() then
  //               return true
  //           end
  //       end
  //   end

  // Lua 112
  return false;
}) satisfies Lua.trygrowth;

/** book_horticulture_spell's inst: the plants a read has yet to grow, and how many it still may. */
export class BookHorticultureSpell extends PrefabInstance {
  _targets: GrowthTarget[] = [];
  _count = 0;
}

// Lua 115-128
const GrowNext: Lua.GrowNext = spell => {
  while (spell._targets.length > 0) {
    // Lua 117
    const target = spell._targets.shift()!;
    if (target.isValid() && trygrowth(target)) {
      if (spell._count > 1) {
        spell._count = spell._count - 1;
        spell.DoTaskInTime(0.1 + 0.3 * Math.random(), GrowNext);
        return;
      }
      break;
    }
  }
  // Lua 127
  spell.remove();
};

// Lua 130-139
const book_horticulture_spell_OnSave: Lua.book_horticulture_spell_OnSave = (inst, data) => {
  const refs: string[] = [];
  for (const v of inst._targets) {
    if (v.entityId !== undefined) {
      refs.push(v.entityId);
    }
  }
  data.targets = refs;
  data.count = inst._count;
  // Not ported (Lua 137): data.maximize = inst._maximize, set by book_horticulture_upgraded only.
  return refs;
};

// Lua 141-154
const book_horticulture_spell_OnLoadPostPass: Lua.book_horticulture_spell_OnLoadPostPass = (inst, newents, data) => {
  inst._count = data.count ?? 0;
  // Lua 143 reads inst.maximize, not data.maximize, so the source loads every spell as an unmaximized one.
  inst._targets = [];
  if (data.targets !== undefined) {
    for (const id of data.targets) {
      const v = newents(id);
      if (v !== undefined) {
        inst._targets.push(v as GrowthTarget);
      }
    }
  }
  // Lua 153
  inst.DoTaskInTime(0.3 * Math.random(), GrowNext);
};

// Lua 156-177. Its client branch (159-164) removes the entity: this world is always the MasterSim.
function book_horticulture_spell_fn(position: ReadonlyVector3): BookHorticultureSpell {
  const inst = new BookHorticultureSpell(BOOK_HORTICULTURE_SPELL_ID, new SpriteState({ name: '', billboard: false }));
  inst.setPosition(position.x, 0, position.z);

  /* Non-networked entity */
  // Lua 169: inst.entity:Hide(): the definition declares no assets, so nothing is drawn.

  // Lua 171
  for (const tag of CONFIG.spell.tags) {
    inst.addTag(tag);
  }

  inst.OnSave = book_horticulture_spell_OnSave;
  inst.OnLoadPostPass = book_horticulture_spell_OnLoadPostPass;

  return inst;
}

const { radius, cantTags: HORTICULTURE_CANT_TAGS, oneofTags: HORTICULTURE_ONEOF_TAGS } = CONFIG.spell;

/** Lua 179-203, from the read book's inst, whose TheSim and the reader's world stand for the globals. */
export function do_book_horticulture_spell(
  inst: ItemEntity,
  reader: BookReader,
  world: Pick<BookWorld, 'spawnPrefab'>,
  max_targets: number,
): BookResult {
  const { x, z } = reader.getPosition();
  const position = reader.getPosition().clone().set(x, 0, z);
  // Lua 180
  const ents = inst.TheSim.FindEntities(
    position,
    dstUnitsToWorld(radius),
    undefined,
    HORTICULTURE_CANT_TAGS,
    HORTICULTURE_ONEOF_TAGS,
  );
  const targets: GrowthTarget[] = [];
  for (const v of ents) {
    if (
      // Lua 183. Not ported: `or v.components.harvestable ~= nil`, the component does not exist.
      v.components.pickable !== undefined ||
      v.components.crop !== undefined ||
      v.components.growable !== undefined
    ) {
      targets.push(v);
    }
  }

  // Lua 188
  if (targets.length === 0) {
    return [false, CONFIG.failReason];
  }

  // Lua 192
  const spell = world.spawnPrefab(BOOK_HORTICULTURE_SPELL_ID, position) as BookHorticultureSpell;
  spell._targets = targets;
  spell._count = max_targets;

  GrowNext(spell);

  return [true];
}

export function bookHorticultureSpellPrefabs(): Readonly<
  Record<typeof BOOK_HORTICULTURE_SPELL_ID, PrefabEntityDefinition<BookHorticultureSpell>>
> {
  return {
    [BOOK_HORTICULTURE_SPELL_ID]: { fn: book_horticulture_spell_fn, targetable: false, alwaysActive: true },
  };
}

/** Only a read spawns it: c_spawn would leave a spell without the _targets its Lua OnSave iterates. */
export const bookHorticultureSpellRegistration = {
  create: bookHorticultureSpellPrefabs,
  families: { bookHorticultureSpells: definePrefabIds([BOOK_HORTICULTURE_SPELL_ID]) },
};
