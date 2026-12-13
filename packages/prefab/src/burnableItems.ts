import { addComponent } from './components';
import { FIRE_ART, FIRE_ART_OPTIONS } from './fire';
import type { ItemEntity } from '@dontstarve-web/inventory';
import {
  createRenderEffect,
  createSignal,
  readonlySignal,
  getBoundWatchWorldContent,
  untrack,
} from '@dontstarve-web/signals';
import { PrefabInstance } from './prefabInstance';
import { SMOKE_PLANT_ART, spawnSmokePlant } from './smoke_plant';
import { SpriteState } from '@dontstarve-web/display';
import { Burnable } from '../../componets/src/burnable';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import type { ItemPrefabWorld } from './groundPrefab';
import { GROUND_ART_DEFINITIONS, groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import { WALLS_CONFIG } from './generated/walls.schema';
import { BEDROLL_STRAW_CONFIG } from './generated/bedroll_straw.schema';
import { BUNDLE_CONFIG } from './generated/bundle.schema';
import { BUNDLEWRAP_CONFIG } from './generated/bundlewrap.schema';
import catalog from './groundItems.json' with { type: 'json' };
import { PlaySound, type SoundEventPath, type SoundHandle } from './sound';
import { TILE_SIZE } from './tile';

/** The fire is attached only while the item burns, so it is always shown. */
const SHOWN = readonlySignal(createSignal(true));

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
      propagatorSize?: 'small' | 'medium' | 'large';
      igniteSound?: SoundEventPath;
      loopSound?: SoundEventPath;
      explosive?: true;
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
  // gunpowder.lua MakeSmallBurnable(3 + math.random() * 3); SetOnBurntFn(nil) leaves removal to the explosive component.
  gunpowder: {
    burnTime: 3,
    burnTimeVariance: 3,
    tags: ['molebait', 'explosive'],
    explosive: true,
    loopSound: 'dontstarve/common/blackpowder_fuse_LP',
  },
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
  book_rain: { burnTime: 30 * 0.5, tags: [] },
  book_moon: { burnTime: 30 * 0.5, tags: [] },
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
  // boat.lua common_item_fn_pst: MakeLargeBurnable (FX level 4, 30 seconds) and MakeLargePropagator.
  boat_item: { burnTime: 30, tags: [], fxLevel: 4, propagatorSize: 'large' },
};
const ASH_MAX_STACK = 40; // ash.lua: TUNING.STACK_SIZE_SMALLITEM

/** The inst owns the burning clock and persistence; its world spawns the ash and finds the fire's neighbours. */
export class BurnableItemController {
  private readonly burntState = createSignal(false);
  readonly burnt = readonlySignal(this.burntState);
  readonly burnable: Burnable;
  readonly propagator: Propagator;
  private world?: Pick<ItemPrefabWorld, 'spawnGroundItem'>;
  private removed = false;
  private readonly entity: ItemEntity;
  /** Whether the components keep their own game-time clock, as an item outside any world does. */
  readonly ownsClock: boolean;

  constructor(entity: ItemEntity) {
    this.entity = entity;
    const {
      tags,
      burnTime,
      burnTimeVariance = 0,
      propagatorSize = 'small',
      explosive,
      flashpoint,
    } = BURNABLE_ITEM_DEFINITIONS[entity.prefab];
    for (const tag of tags) {
      entity.addTag(tag);
    }
    const scheduler = entity.components.perishable.scheduler;
    this.ownsClock = !scheduler;
    this.burnable = addComponent(entity, 'burnable', Burnable, scheduler);
    this.burnable.SetBurnTime(burnTime + Math.random() * burnTimeVariance);
    // propagator.lua OnUpdate: TheSim:FindEntities(x, y, z, prop_range, nil, TARGET_CANT_TAGS).
    this.propagator = addComponent(
      entity,
      'propagator',
      Propagator,
      propagatorSize,
      radius => entity.TheSim.FindEntities(entity.position, radius, undefined, PROPAGATOR_CANT_TAGS),
      TILE_SIZE / 4,
      scheduler,
      undefined,
      flashpoint ? { flashpoint: flashpoint.low + Math.random() * flashpoint.span } : undefined,
    );
    this.burnable.SetOnIgniteFn(() => {
      entity.persists = false;
    }); // DefaultBurnFn
    this.burnable.SetOnExtinguishFn(() => {
      entity.persists = true;
    }); // DefaultExtinguishFn
    if (!explosive) {
      this.burnable.SetOnBurntFn(() => {
        const count = Math.min(ASH_MAX_STACK, entity.components.stackable.count);
        const position = entity.transform.position.clone();
        // DefaultBurntFn creates one ash stack at the original inst's position, then removes the inst.
        const spawnGroundItem = this.world?.spawnGroundItem;
        if (!spawnGroundItem) {
          throw new Error('Burning item requires a world to spawn ash');
        }
        spawnGroundItem({ ...catalog.items.ash, itemId: 'ash', count }, position);
        this.burntState.set(true);
        entity.remove();
      });
    }
  }
  bind(world: Pick<ItemPrefabWorld, 'spawnGroundItem'>): void {
    this.world = world;
    this.propagator.setWorldContent(getBoundWatchWorldContent());
  }
  /** Advances the components' own clock; a world's scheduler advances them otherwise. */
  OnUpdate(dt: number): void {
    if (this.removed || this.entity.isRemoved || this.entity.components.inventoryitem.owner) {
      return;
    }
    this.burnable.Update(dt);
    this.propagator.Update(dt);
  }
  dispose(): void {
    if (this.removed) {
      return;
    }
    this.removed = true;
    this.burnable.SetOnExtinguishFn(undefined);
    this.burnable.dispose();
    this.propagator.dispose();
    this.world = undefined;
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
  const { igniteSound, loopSound } = BURNABLE_ITEM_DEFINITIONS[inst.prefab];
  configureBurnableItemEntity(inst);
  const controller = inst.getComponent<BurnableItemController>('burnable_item')!;
  controller.bind(world);
  if (controller.ownsClock) {
    inst.onRemove(world.componentUpdates.register(controller));
  }
  const fireSource = world.sprites.archive(FIRE_ART, FIRE_ART_OPTIONS);
  const smokeSource = world.sprites.archive(SMOKE_PLANT_ART, FIRE_ART_OPTIONS);
  controller.burnable.SetSmokeSpawner(() => spawnSmokePlant(smokeSource, inst));
  let fire: PrefabInstance | undefined;
  // Burnable:SpawnFX: fire.lua's fx entity, tags FX and HASHEATER. It only plays its level's clip, so the item draws it
  // from the fire's shared frames, with no display of its own.
  const spawnFire = () => {
    fire = new PrefabInstance(
      'fire',
      new SpriteState({ name: `level${fxLevel}`, billboard: true, plainClips: fireSource }),
      undefined,
      inst.status,
    );
    for (const tag of ['FX', 'HASHEATER']) {
      fire.addTag(tag);
    }
    fire.persists = false;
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
  let loop: SoundHandle | undefined;
  let burningNow = false;
  const clearBurning = () => {
    burningNow = false;
    untrack(killFire);
    sound?.stop();
    sound = undefined;
    loop?.stop();
    loop = undefined;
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
      if (loopSound) {
        loop = PlaySound(loopSound, inst.position);
      }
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
