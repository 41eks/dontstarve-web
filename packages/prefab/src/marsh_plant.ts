import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { TileStateQuery } from '@dontstarve-web/signals';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable, HAUNT_COOLDOWN_MEDIUM } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import type { SpawnGroundItem } from './groundPrefab';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { DefaultBurnFn, DefaultBurntFn, DefaultExtinguishFn } from './standardcomponents';
import { BurnableBinding, type FireFxHost } from './treeFire';

export const MARSH_PLANT_ID = 'marsh_plant' as const;
/** marsh_plant.lua's second Prefab, the plant around a cave pond. */
export const POND_ALGAE_ID = 'pond_algae' as const;
export const MARSH_PLANT_IDS = [MARSH_PLANT_ID, POND_ALGAE_ID] as const;
export type MarshPlantId = (typeof MARSH_PLANT_IDS)[number];
/** MakeMediumBurnable's defaults. */
const BURN_TIME = 20;
const BURN_FX_LEVEL = 3;

/** marsh_plant.lua fn(bank, build): the two Prefabs differ only in their art. */
const VARIANTS: Readonly<Record<MarshPlantId, { archive: string; bank: string; build: string }>> = {
  marsh_plant: { archive: 'marsh_plant.zip', bank: 'marsh_plant', build: 'marsh_plant' },
  pond_algae: { archive: 'pond_plant_cave.zip', bank: 'pond_rock', build: 'pond_plant_cave' },
};

/** What the scene injects into every plant. */
export interface MarshPlantWorld {
  scheduler: GameTimeScheduler;
  /** The fire art's owner, injected and disposed by the application. */
  fire: FireFxHost;
  spawnGroundItem: SpawnGroundItem;
  tickingarea?: TileStateQuery;
}

/** marsh_plant.lua fn("marsh_plant", "marsh_plant") and fn("pond_rock", "pond_plant_cave"). */
export class MarshPlantInstance extends PrefabInstance {
  readonly variant: (typeof VARIANTS)[MarshPlantId];

  constructor(id: MarshPlantId, world: MarshPlantWorld) {
    const variant = VARIANTS[id];
    super(id, new SpriteState({ name: 'idle', billboard: true }));
    this.variant = variant;
    this.addTag('plant');
    // MakeMediumBurnable(inst) + MakeSmallPropagator(inst).
    const burn = new BurnableBinding(
      this,
      {
        propagator: 'small',
        burnTime: BURN_TIME,
        fxLevel: BURN_FX_LEVEL,
        onIgnite: () => DefaultBurnFn(this),
        onExtinguish: () => DefaultExtinguishFn(this),
        onBurnt: () => DefaultBurntFn(this, world),
      },
      world,
    );
    // MakeHauntableIgnite: the source's #HAUNTFIX comments out igniting, so a haunt only fails.
    const hauntable = addComponent(this, 'hauntable', Hauntable, world.scheduler);
    hauntable.SetCooldown(HAUNT_COOLDOWN_MEDIUM);
    hauntable.SetOnHauntFn(() => false);
    addComponent(this, 'inspectable', Inspectable);
    this.addTag('inspectable');
    this.onRemove(() => {
      burn.dispose();
    });
  }
}

/** The Prefab table marsh_plant.lua returns. */
export function marshPlantPrefabs(
  world: MarshPlantWorld,
): Readonly<Record<MarshPlantId, PrefabEntityDefinition<MarshPlantInstance>>> {
  const prefab = (id: MarshPlantId): PrefabEntityDefinition<MarshPlantInstance> => {
    const variant = VARIANTS[id];
    return {
      fn: () => new MarshPlantInstance(id, world),
      assets: { animationArchive: variant.archive, buildArchives: [variant.archive], bank: variant.bank },
      assetOptions: { instancedAnimations: 'all', staticBillboard: true },
    };
  };
  return { marsh_plant: prefab(MARSH_PLANT_ID), pond_algae: prefab(POND_ALGAE_ID) };
}

export const marshPlantRegistration = {
  create: marshPlantPrefabs,
  families: { marshPlants: definePrefabIds(MARSH_PLANT_IDS, true) },
};
