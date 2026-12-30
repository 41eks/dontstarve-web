import { PREPARED_FOODS } from '../../componets/src/spicedfoods';
import { GetFireHeat, FIRE_ART, FIRE_ART_OPTIONS } from './fire';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { createRenderEffect, createSignal, readonlySignal, untrack } from '@dontstarve-web/signals';
import { addComponent } from './components';
import { FireInstance } from './fireInstance';
import { TheSim } from './TheSim';
import { Heater } from '../../componets/src/heater';
import { SMOKE_PLANT_ART, spawnSmokePlant } from './smoke_plant';
import type { Burnable } from '../../componets/src/burnable';
import type { Propagator } from '../../componets/src/propagator';
import { addPropagator, DefaultBurntFn, makeBurnable, type PropagatorSize } from './standardcomponents';
import type { ItemPrefabWorld } from './groundPrefab';
import { GROUND_ART_DEFINITIONS, groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import { WALLS_CONFIG } from './generated/walls.schema';
import { BOOK_HORTICULTURE_CONFIG } from './generated/book_horticulture.schema';
import { BEDROLL_STRAW_CONFIG } from './generated/bedroll_straw.schema';
import { BUNDLEWRAP_BLUEPRINT_CONFIG } from './generated/bundlewrap_blueprint.schema';
import { BUNDLE_CONFIG } from './generated/bundle.schema';
import { BUNDLEWRAP_CONFIG } from './generated/bundlewrap.schema';
import { OCEAN_TRAWLER_KIT_CONFIG } from './generated/ocean_trawler_kit.schema';
import { MUTATOR_WATER_CONFIG } from './generated/mutator_water.schema';
import { FRUITFLYFRUIT_CONFIG } from './generated/fruitflyfruit.schema';
import { WEREITEM_GOOSE_CONFIG } from './generated/wereitem_goose.schema';
import { PlaySound, type SoundEventPath, type SoundHandle } from './sound';
import { TILE_SIZE } from './tile';

/** The fire is attached only while the item burns, so it is always shown. */
const SHOWN = readonlySignal(createSignal(true));

/** mushrooms.lua's caps and cooked caps. */
const MUSHROOM_CAPS = ['red_cap', 'green_cap', 'blue_cap'].flatMap(cap => [cap, `${cap}_cooked`]);

const WALL_ITEMS = WALLS_CONFIG.items;
// Item prefabs use MakeSmallBurnable and MakeSmallPropagator unless specified below.
export const BURNABLE_ITEM_DEFINITIONS: Readonly<
  Record<
    string,
    {
      burnTime: number;
      burnTimeVariance?: number;
      tags: readonly string[];
      fxLevel?: 2 | 3 | 4;
      /** null: the prefab calls MakeSmallBurnable alone, with no MakeSmallPropagator. */
      propagatorSize?: PropagatorSize | null;
      igniteSound?: SoundEventPath;
      /** propagator.flashpoint = low + math.random() * span, set after MakeSmallPropagator. */
      flashpoint?: { readonly low: number; readonly span: number };
    }
  >
> = {
  cutgrass: { burnTime: 30 * 0.25, tags: ['cattoy', 'renewable', 'cutgrass'] },
  // mandrake_inactive.lua commonfn: MakeSmallBurnable(inst), whose burn time defaults to 10, and MakeSmallPropagator.
  // configureMandrakeEntity adds its cookable tag.
  mandrake: { burnTime: 10, tags: [] },
  twigs: { burnTime: 30 * 0.25, tags: ['cattoy', 'renewable', 'oceanfishing_bobber', 'twigs'] },
  beefalowool: { burnTime: 30 * 0.5, tags: ['cattoy'] },
  charcoal: { burnTime: 30 * 0.5, tags: ['molebait'], fxLevel: 3, propagatorSize: 'medium' },
  log: { burnTime: 30 * 0.5, tags: ['log'] },
  livinglog: { burnTime: 30 * 0.5, tags: [], igniteSound: 'dontstarve/creatures/leif/livinglog_burn' }, // onignite scream.
  papyrus: { burnTime: 30 * 0.25, tags: ['cattoy', 'bookcabinet_item'] }, // papyrus.lua MakeSmallBurnable(SMALL_BURNTIME).
  featherpencil: { burnTime: 30 * 0.25, tags: ['cattoy'] },
  bathbomb: { burnTime: 30 * 0.5, tags: [] }, // bathbomb.lua MakeSmallBurnable(MED_BURNTIME), MakeSmallPropagator.
  poop: { burnTime: 30 * 0.5, tags: [] }, // poop.lua MakeSmallBurnable(MED_BURNTIME).
  fence_item: { burnTime: 30 * 0.5, tags: [] }, // fence.lua MakeInvItem: MakeSmallBurnable(MED_BURNTIME), MakeSmallPropagator.
  // walls.lua itemfn: MakeSmallBurnable(MED_BURNTIME), MakeSmallPropagator.
  wall_wood_item: { burnTime: WALL_ITEMS.wall_wood_item.burnable.burnTime, tags: [] },
  wall_hay_item: { burnTime: WALL_ITEMS.wall_hay_item.burnable.burnTime, tags: [] },
  // gunpowder.lua MakeSmallBurnable(3 + math.random() * 3); its tags and burnable callbacks are gunpowder.ts fn's.
  gunpowder: { burnTime: 3, burnTimeVariance: 3, tags: [] },
  rock_avocado_fruit_ripe: { burnTime: 7.5, tags: ['molebait', 'cookable'] },
  rock_avocado_fruit_ripe_cooked: { burnTime: 7.5, tags: [] },
  rock_avocado_fruit_sprout: { burnTime: 7.5, tags: ['deployedplant'] },
  dug_rock_avocado_bush: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_berrybush: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_monkeytail: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_grass: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 }, // plantables.lua LARGE_BURNTIME.
  dug_sapling: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  dug_sapling_moon: { burnTime: 30, tags: ['deployedplant'], fxLevel: 3 },
  book_silviculture: { burnTime: 30 * 0.5, tags: [] }, // books.lua tags belong to configureBookEntity.
  book_horticulture: { burnTime: BOOK_HORTICULTURE_CONFIG.burnable.burnTime, tags: [] },
  book_rain: { burnTime: 30 * 0.5, tags: [] },
  book_moon: { burnTime: 30 * 0.5, tags: [] },
  book_tentacles: { burnTime: 30 * 0.5, tags: [] },
  wateringcan: { burnTime: 30 * 0.25, tags: [] }, // wateringcan.lua MakeSmallBurnable(inst): SMALL_BURNTIME.
  // bedroll.lua common_fn: MakeSmallBurnable(inst, TUNING.LONG_BURNABLE), whose tuning is nil, so the default 10 seconds.
  bedroll_straw: {
    burnTime: BEDROLL_STRAW_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BEDROLL_STRAW_CONFIG.burnable.fxLevel,
  },
  // bundle.lua MakeBundle / MakeWrap: MakeSmallBurnable(SMALL_BURNTIME), MakeSmallPropagator, flashpoint 10 + random * 5.
  bundle: {
    burnTime: BUNDLE_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BUNDLE_CONFIG.burnable.fxLevel,
    flashpoint: BUNDLE_CONFIG.propagator.flashpoint,
  },
  bundlewrap: {
    burnTime: BUNDLEWRAP_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BUNDLEWRAP_CONFIG.burnable.fxLevel,
    flashpoint: BUNDLEWRAP_CONFIG.propagator.flashpoint,
  },
  // blueprint.lua fn: MakeSmallBurnable(SMALL_BURNTIME) and MakeSmallPropagator, unless it is a rare blueprint.
  [BUNDLEWRAP_BLUEPRINT_CONFIG.prefab]: {
    burnTime: BUNDLEWRAP_BLUEPRINT_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: BUNDLEWRAP_BLUEPRINT_CONFIG.burnable.fxLevel,
  },
  // boat.lua common_item_fn_pst: MakeLargeBurnable (FX level 4, 30 seconds) and MakeLargePropagator.
  boat_item: { burnTime: 30, tags: [], fxLevel: 4, propagatorSize: 'large' },
  // prefabutil.lua MakeDeployableKitItem: MakeSmallBurnable(inst) and MakeSmallPropagator(inst).
  ocean_trawler_kit: {
    burnTime: OCEAN_TRAWLER_KIT_CONFIG.burnable.burnTime,
    tags: [],
    fxLevel: OCEAN_TRAWLER_KIT_CONFIG.burnable.fxLevel,
  },
  // spider_mutators.lua MakeMutatorFn: MakeSmallBurnable(inst, SMALL_BURNTIME) and no propagator. Its tags and the
  // rest of its fn are spider_mutators.ts's.
  mutator_water: { burnTime: MUTATOR_WATER_CONFIG.burnable.burnTime, tags: [], propagatorSize: null },
  // pocketwatch_dismantler.lua: MakeSmallBurnable(inst, SMALL_BURNTIME) and MakeSmallPropagator.
  pocketwatch_dismantler: { burnTime: 30 * 0.25, tags: [] },
  // armor_bramble.lua: MakeSmallBurnable(inst, SMALL_BURNTIME) and MakeSmallPropagator.
  armor_bramble: { burnTime: 30 * 0.25, tags: [] },
  // wereitems.lua: MakeSmallBurnable(inst), whose burn time defaults to 10, and MakeSmallPropagator.
  wereitem_beaver: { burnTime: 10, tags: [] },
  wereitem_moose: { burnTime: 10, tags: [] },
  wereitem_goose: { burnTime: WEREITEM_GOOSE_CONFIG.burnable.burnTime, tags: [] },
  // The foods whose modules port their fn, tags included: MakeSmallBurnable(TINY_BURNTIME) and MakeSmallPropagator.
  ...Object.fromEntries(
    ['foliage', 'succulent_picked', 'petals', 'petals_evil', 'moon_cap', 'moon_cap_cooked', ...MUSHROOM_CAPS].map(
      id => [id, { burnTime: 3, tags: [] }],
    ),
  ),
  // The same with SMALL_BURNTIME.
  ...Object.fromEntries(
    [
      'seeds',
      'seeds_cooked',
      'rottenegg',
      'spoiled_food',
      'spoiled_fish',
      'spoiled_fish_small',
      'carnivalfood_corntea',
      'boatpatch_kelp',
    ].map(id => [id, { burnTime: 30 * 0.25, tags: [] }]),
  ),
  // preparedfoods.lua: MakeSmallBurnable(inst), the same 10 seconds, and MakeSmallPropagator.
  ...Object.fromEntries(Object.keys(PREPARED_FOODS).map(id => [id, { burnTime: 10, tags: [] }])),
  // tillweed.lua, forgetmelots.lua: MakeSmallBurnable(inst), whose burn time defaults to 10.
  tillweed: { burnTime: 10, tags: [] },
  forgetmelots: { burnTime: 10, tags: [] },
  // fruitfly.lua OnLoseChild: only a dead fruit is MakeSmallBurnable(SMALL_BURNTIME) and MakeSmallPropagator.
  fruitflyfruit: { burnTime: FRUITFLYFRUIT_CONFIG.dead.burnable.burnTime, tags: [] },
};

/** The inst owns the burning clock and persistence; its world spawns the ash and finds the fire's neighbours. */
export class BurnableItemController {
  private readonly burntState = createSignal(false);
  readonly burnt = readonlySignal(this.burntState);
  readonly burnable: Burnable;
  readonly propagator?: Propagator;
  private removed = false;

  constructor(entity: ItemEntity) {
    const {
      tags,
      burnTime,
      burnTimeVariance = 0,
      fxLevel = 2,
      propagatorSize = 'small',
      flashpoint,
    } = BURNABLE_ITEM_DEFINITIONS[entity.prefab];
    for (const tag of tags) {
      entity.addTag(tag);
    }
    this.burnable = makeBurnable(
      entity,
      fxLevel,
      burnTime + Math.random() * burnTimeVariance,
      undefined,
      false,
      undefined,
    );
    this.propagator =
      propagatorSize === null
        ? undefined
        : addPropagator(
            entity,
            propagatorSize,
            flashpoint ? { flashpoint: flashpoint.low + Math.random() * flashpoint.span } : undefined,
          );
    this.burnable.SetOnBurntFn(() => DefaultBurntFn(entity, () => this.burntState.set(true)));
  }
  dispose(): void {
    if (this.removed) {
      return;
    }
    this.removed = true;
  }
}

export function configureBurnableItemEntity(entity: ItemEntity): void {
  if (!Object.hasOwn(BURNABLE_ITEM_DEFINITIONS, entity.prefab)) {
    return;
  }
  entity.component('burnable_item', () => new BurnableItemController(entity));
}

/**
 * MakeSmallBurnable's presentation on the item: Burnable:SpawnFX spawns the fire as the item's effect when it ignites,
 * and KillFX removes it when it stops burning; an item that is not burning has no fire. Sound and light follow the same
 * burning signal.
 */
export function bindBurnableItem(
  inst: ItemEntity,
  world: ItemPrefabWorld,
  fxLevel: 2 | 3 | 4 = BURNABLE_ITEM_DEFINITIONS[inst.prefab].fxLevel ?? 2,
): void {
  const { igniteSound } = BURNABLE_ITEM_DEFINITIONS[inst.prefab];
  configureBurnableItemEntity(inst);
  const controller = inst.getComponent<BurnableItemController>('burnable_item')!;
  const fireSource = world.sprites.archive(FIRE_ART, FIRE_ART_OPTIONS);
  const smokeSource = world.sprites.archive(SMOKE_PLANT_ART, FIRE_ART_OPTIONS);
  controller.burnable.SetSmokeSpawner(() => spawnSmokePlant(smokeSource, inst));
  let fire: FireInstance | undefined;
  // Burnable:SpawnFX: fire.lua's fx entity, tags FX and HASHEATER. It only plays its level's clip, so the item draws it
  // from the fire's shared frames, with no display of its own.
  const spawnFire = () => {
    fire = new FireInstance('fire', { name: `level${fxLevel}`, billboard: true }, fireSource, inst);
    for (const tag of ['FX', 'HASHEATER']) {
      fire.addTag(tag);
    }
    addComponent(fire, 'heater', Heater).SetHeatFn(() => GetFireHeat(fxLevel));
    TheSim.track(fire);
    inst.sprite.attachFx('fire', { sprite: fire.sprite, active: SHOWN, sortLayer: 2 });
  };
  // Burnable:KillFX.
  const killFire = () => {
    if (!fire) {
      return;
    }
    inst.sprite.detachFx('fire');
    fire.remove();
    fire = undefined;
  };
  let sound: SoundHandle | undefined;
  let burningNow = false;
  const clearBurning = () => {
    burningNow = false;
    untrack(killFire);
    sound?.stop();
    sound = undefined;
    inst.light.set(null);
  };
  // Runs only when the burning state flips; a rerun from another value read by the sounds or light changes nothing.
  const syncBurning = (burning: boolean) => {
    if (burning === burningNow) {
      return;
    }
    if (burning) {
      burningNow = true;
      // The fire's own signals are not the burning effect's.
      untrack(spawnFire);
      sound = PlaySound('dontstarve/common/campfire', inst.position);
      inst.light.set({
        colour: [1, 1, 192 / 255],
        radius: (fxLevel + 1) * (TILE_SIZE / 4),
        intensity: 0.8,
        falloff: 0.33,
      });
    } else {
      const wasBurning = burningNow;
      clearBurning();
      if (wasBurning) {
        PlaySound('dontstarve/common/fireOut', inst.position);
      }
    }
  };
  const stopBurning = createRenderEffect(() => syncBurning(controller.burnable.burning.get()));
  // inst:ListenForEvent("onignite", ...) fires only on a new ignition, not when a burning save is restored.
  const stopIgnite = igniteSound
    ? inst.ListenForEvent('onignite', () => {
        PlaySound(igniteSound, inst.position);
      })
    : undefined;
  inst.onRemove(() => {
    stopBurning();
    stopIgnite?.();
    clearBurning();
  });
}

/** The burnable items without a module of their own. */
export function burnableItemPrefabs(
  world: ItemPrefabWorld,
  exclude: readonly string[],
): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    Object.keys(BURNABLE_ITEM_DEFINITIONS)
      .filter(id => !exclude.includes(id) && Object.hasOwn(GROUND_ART_DEFINITIONS, id))
      .map(id => [id, groundItemPrefab(id, world, { configure: inst => bindBurnableItem(inst, world) })]),
  );
}
