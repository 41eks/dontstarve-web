import { definePrefabIds } from '@dontstarve-web/prefab/prefabRegistration';
import { FENCE_ITEM_ID } from '@dontstarve-web/prefab/fenceSkins';
import type { PlayerPlacement } from '@dontstarve-web/stategraphs';
import { COOK_POT_ID, COOK_POT_PLACER, cookPotPrefabs } from '@dontstarve-web/prefab/cook_pot';
import type { StewerDoer } from '../packages/componets/src/stewer';
import { performCookAction } from '@dontstarve-web/stategraphs/cook';
import { performWrapBundleAction, type WrapBundleDoer } from '../packages/stategraphs/src/bundle';
import { RESEARCH_LAB_PLACERS, researchLabPrefabs } from '@dontstarve-web/prefab/scienceprototyper';
import { TREASURE_CHEST_ID, TREASURE_CHEST_PLACER, treasureChestPrefabs } from '@dontstarve-web/prefab/treasurechest';
import { WALL_IDS, wallPrefabs, type WallId } from '@dontstarve-web/prefab/walls';
import { wallWorldPrefab, wallWorldSkin } from '@dontstarve-web/prefab/wallSkins';
import {
  FENCE_ID,
  FENCE_IDS,
  fencePrefabs,
  fenceWorldSkin,
  isFenceId,
  type FenceId,
} from '@dontstarve-web/prefab/fence';
import { snapWallPoint } from '@dontstarve-web/prefab/tile';
import type { WorldContext } from '@dontstarve-web/prefab/worldContext';
import type { EntitySaveRecord } from '@dontstarve-web/prefab/saveRecord';
import { SIESTAHUT_ID, SIESTAHUT_PLACER, TENT_ID, TENT_PLACER, tentPrefabs } from '@dontstarve-web/prefab/tent';
import { PANDORAS_CHEST_ID, PANDORAS_CHEST_PLACER, pandorasChestPrefabs } from '@dontstarve-web/prefab/pandoraschest';
import { MOONBASE_ID, MOONBASE_PLACER, moonbasePrefabs } from '@dontstarve-web/prefab/moonbase';
import {
  SCULPTING_TABLE_ID,
  SCULPTING_TABLE_PLACER,
  sculptingTablePrefabs,
} from '@dontstarve-web/prefab/sculptingtable';
import { WARDROBE_ID, WARDROBE_PLACER, wardrobePrefabs } from '@dontstarve-web/prefab/wardrobe';
import { BuildingPlacer } from '@dontstarve-web/prefab/buildingPlacer';
import { prefabInstance, type PrefabEntityManager, type PrefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import type { Group, Object3D, Vector3 } from 'three';
import type { ReadonlyVector3 } from '../packages/prefab/src/transform';
import { FIRE_PIT_ID, FIRE_PIT_PLACER, firePitPrefabs } from '@dontstarve-web/prefab/firepit';
import {
  WINONA_BATTERY_LOW_ID,
  WINONA_BATTERY_LOW_PLACER,
  winonaBatteryLowPrefabs,
} from '@dontstarve-web/prefab/winona_battery_low';
import {
  WINONA_SPOTLIGHT_ID,
  WINONA_SPOTLIGHT_PLACER,
  winonaSpotlightPrefabs,
} from '@dontstarve-web/prefab/winona_spotlight';
import { FIRESUPPRESSOR_ID, FIRESUPPRESSOR_PLACER, fireSuppressorPrefabs } from '@dontstarve-web/prefab/firesuppressor';
import { ICE_BOX_ID, ICE_BOX_PLACER, iceBoxPrefabs } from '@dontstarve-web/prefab/icebox';
import {
  DRAGONFLY_CHEST_ID,
  DRAGONFLY_CHEST_PLACER,
  dragonflyChestPrefabs,
} from '@dontstarve-web/prefab/dragonfly_chest';
import {
  DRAGONFLY_FURNACE_ID,
  DRAGONFLY_FURNACE_PLACER,
  dragonflyFurnacePrefabs,
} from '@dontstarve-web/prefab/dragonfly_furnace';
import type { ContainerButtonAction } from '@dontstarve-web/prefab/containers';
import { BOOKSTATION_ID, BOOKSTATION_PLACER, bookstationPrefabs } from '@dontstarve-web/prefab/bookstation';
import { CAMPFIRE_ID, CAMPFIRE_PLACER, campfirePrefabs } from '@dontstarve-web/prefab/campfire';
import { SALT_BOX_ID, SALT_BOX_PLACER, saltBoxPrefabs } from '@dontstarve-web/prefab/saltbox';
import { MAGICIAN_CHEST_ID, MAGICIAN_CHEST_PLACER, magicianChestPrefabs } from '@dontstarve-web/prefab/magician_chest';
import { NIGHT_LIGHT_ID, NIGHT_LIGHT_PLACER, nightLightPrefabs } from '@dontstarve-web/prefab/nightlight';
import {
  RESURRECTIONSTATUE_ID,
  RESURRECTIONSTATUE_PLACER,
  resurrectionStatuePrefabs,
} from '@dontstarve-web/prefab/resurrectionstatue';
import { PIG_HOUSE_ID, PIG_HOUSE_PLACER, pigHousePrefabs } from '@dontstarve-web/prefab/pighouse';
import { RABBITHOUSE_ID, RABBITHOUSE_PLACER, rabbitHousePrefabs } from '@dontstarve-web/prefab/rabbithouse';
import { BIRDCAGE_ID, BIRDCAGE_PLACER, birdcagePrefabs } from '@dontstarve-web/prefab/birdcage';
import { MOONDIAL_ID, MOONDIAL_PLACER, moondialPrefabs } from '@dontstarve-web/prefab/moondial';
import { WOOD_CHAIR_ID, WOOD_CHAIR_PLACER, woodChairPrefabs } from '@dontstarve-web/prefab/furniture_chairs';
import { FURNITURE_TABLE_PLACERS, furnitureTablePrefabs } from '@dontstarve-web/prefab/furniture_tables';
import {
  SEWING_MANNEQUIN_ID,
  SEWING_MANNEQUIN_PLACER,
  sewingMannequinPrefabs,
} from '@dontstarve-web/prefab/sewing_mannequin';
import { PUNCHINGBAG_PLACERS, punchingBagPrefabs } from '@dontstarve-web/prefab/punchingbag';
import { STICK_HEAD_PLACERS, stickHeadPrefabs } from '@dontstarve-web/prefab/stickheads';
import { WINTEROMETER_ID, WINTEROMETER_PLACER, winterometerPrefabs } from '@dontstarve-web/prefab/winterometer';
import { LIGHTNING_ROD_ID, LIGHTNING_ROD_PLACER, lightningRodPrefabs } from '@dontstarve-web/prefab/lightning_rod';
import { OCEAN_TRAWLER_ID, OCEAN_TRAWLER_PLACER, oceanTrawlerPrefabs } from '../packages/prefab/src/ocean_trawler';
import { MUSHROOM_LIGHT_PLACERS, mushroomLightPrefabs } from '@dontstarve-web/prefab/mushroom_light';

export { TREASURE_CHEST_ID } from '@dontstarve-web/prefab/treasurechest';

export { SIESTAHUT_ID, TENT_ID } from '@dontstarve-web/prefab/tent';

/** Buildings declared on the shared PrefabEntityManager; the rest move here as they migrate. */
const MANAGED_BUILDING_PLACERS = {
  [WARDROBE_ID]: WARDROBE_PLACER,
  [CAMPFIRE_ID]: CAMPFIRE_PLACER,
  [NIGHT_LIGHT_ID]: NIGHT_LIGHT_PLACER,
  [RESURRECTIONSTATUE_ID]: RESURRECTIONSTATUE_PLACER,
  [MAGICIAN_CHEST_ID]: MAGICIAN_CHEST_PLACER,
  [PIG_HOUSE_ID]: PIG_HOUSE_PLACER,
  [RABBITHOUSE_ID]: RABBITHOUSE_PLACER,
  [TREASURE_CHEST_ID]: TREASURE_CHEST_PLACER,
  [PANDORAS_CHEST_ID]: PANDORAS_CHEST_PLACER,
  [ICE_BOX_ID]: ICE_BOX_PLACER,
  [DRAGONFLY_CHEST_ID]: DRAGONFLY_CHEST_PLACER,
  [DRAGONFLY_FURNACE_ID]: DRAGONFLY_FURNACE_PLACER,
  [SALT_BOX_ID]: SALT_BOX_PLACER,
  ...MUSHROOM_LIGHT_PLACERS,
  [OCEAN_TRAWLER_ID]: OCEAN_TRAWLER_PLACER,
  [FIRE_PIT_ID]: FIRE_PIT_PLACER,
  [FIRESUPPRESSOR_ID]: FIRESUPPRESSOR_PLACER,
  [WINONA_SPOTLIGHT_ID]: WINONA_SPOTLIGHT_PLACER,
  [WINONA_BATTERY_LOW_ID]: WINONA_BATTERY_LOW_PLACER,
  [TENT_ID]: TENT_PLACER,
  [SIESTAHUT_ID]: SIESTAHUT_PLACER,
  [MOONBASE_ID]: MOONBASE_PLACER,
  [MOONDIAL_ID]: MOONDIAL_PLACER,
  [WOOD_CHAIR_ID]: WOOD_CHAIR_PLACER,
  ...FURNITURE_TABLE_PLACERS,
  [SEWING_MANNEQUIN_ID]: SEWING_MANNEQUIN_PLACER,
  ...PUNCHINGBAG_PLACERS,
  [SCULPTING_TABLE_ID]: SCULPTING_TABLE_PLACER,
  [WINTEROMETER_ID]: WINTEROMETER_PLACER,
  [LIGHTNING_ROD_ID]: LIGHTNING_ROD_PLACER,
  ...STICK_HEAD_PLACERS,
  [BIRDCAGE_ID]: BIRDCAGE_PLACER,
  ...RESEARCH_LAB_PLACERS,
  [COOK_POT_ID]: COOK_POT_PLACER,
  [BOOKSTATION_ID]: BOOKSTATION_PLACER,
} as const;
export type ManagedBuildingId = keyof typeof MANAGED_BUILDING_PLACERS;
export const isManagedBuildingId = (value: string): value is ManagedBuildingId =>
  Object.hasOwn(MANAGED_BUILDING_PLACERS, value);
export type PlaceableBuildingId = ManagedBuildingId | WallId | FenceId;
/** A building container's onopen / onclose, for the storage panel that follows it. */
export interface PlaceableBuildingInteractionChange {
  buildId: string;
  containerId?: string;
  isOpen: boolean;
  model: Group;
}

export const PLACEABLE_BUILDING_IDS: readonly PlaceableBuildingId[] = [
  ...(Object.keys(MANAGED_BUILDING_PLACERS) as ManagedBuildingId[]),
  ...WALL_IDS,
  ...FENCE_IDS,
];

// fence_item is registered with the ground items; only fence is placed by c_spawn.
export const BUILDING_PREFAB_IDS = definePrefabIds(
  PLACEABLE_BUILDING_IDS.filter(id => !id.endsWith('_item')),
  PLACEABLE_BUILDING_IDS.filter(id => id !== FENCE_ITEM_ID),
);

export function isPlaceableBuildingId(value: string): value is PlaceableBuildingId {
  return PLACEABLE_BUILDING_IDS.some(buildingId => buildingId === value);
}

/**
 * Registers structures on the shared PrefabEntityManager and previews placeable recipes.
 */
export class PlaceableBuildingPlacement implements PlayerPlacement {
  private readonly managed: BuildingPlacer<ManagedBuildingId>;
  private readonly prefabs: Pick<
    PrefabEntityManager<string, PrefabInstance>,
    'spawn' | 'restore' | 'register' | 'track'
  >;

  constructor(
    world: WorldContext,
    canBuildAtPoint: (recipe: ManagedBuildingId, point: ReadonlyVector3, skin?: string) => boolean,
    onInteractionChange: ((change: PlaceableBuildingInteractionChange) => void) | undefined,
    prefabs: Pick<PrefabEntityManager<string, PrefabInstance>, 'spawn' | 'restore' | 'register' | 'track'>,
  ) {
    this.prefabs = prefabs;
    const { scene: _scene, ...rest } = world;
    const services = { ...rest, onContainerInteraction: onInteractionChange as WorldContext['onContainerInteraction'] };
    prefabs.register({
      ...wardrobePrefabs(world),
      ...campfirePrefabs(services),
      ...nightLightPrefabs(services),
      ...resurrectionStatuePrefabs(services),
      ...magicianChestPrefabs(services),
      ...pigHousePrefabs(services),
      ...rabbitHousePrefabs(services),
      ...treasureChestPrefabs(services),
      ...pandorasChestPrefabs(services),
      ...iceBoxPrefabs(services),
      ...dragonflyChestPrefabs(services),
      ...dragonflyFurnacePrefabs(services),
      ...saltBoxPrefabs(services),
      ...mushroomLightPrefabs(services),
      ...oceanTrawlerPrefabs(services),
      ...firePitPrefabs(services),
      ...fireSuppressorPrefabs(services),
      ...winonaSpotlightPrefabs(services),
      ...winonaBatteryLowPrefabs(services),
      ...tentPrefabs(services),
      ...moonbasePrefabs(services),
      ...moondialPrefabs(services),
      ...woodChairPrefabs(services),
      ...furnitureTablePrefabs(services),
      ...sewingMannequinPrefabs(services),
      ...punchingBagPrefabs(services),
      ...sculptingTablePrefabs(services),
      ...winterometerPrefabs(services),
      ...lightningRodPrefabs(services),
      ...stickHeadPrefabs(services),
      ...birdcagePrefabs(services),
      ...researchLabPrefabs(services),
      ...cookPotPrefabs(services),
      ...bookstationPrefabs(services),
      ...fencePrefabs(services),
    });
    const walls = wallPrefabs(services);
    prefabs.register(walls.prefabs);
    this.managed = new BuildingPlacer(world, buildId => MANAGED_BUILDING_PLACERS[buildId], canBuildAtPoint, prefabs);
  }

  /** Every build draws its placer at once; its display draws the preview once the art has loaded. */
  async begin(buildId: ManagedBuildingId, skinId?: string): Promise<void> {
    return this.managed.begin(buildId, skinId);
  }

  /** c_spawn: SpawnPrefab at ConsoleWorldPosition; fences (at rotation 0) and walls stand on the wall slot there. */
  async spawn(buildId: PlaceableBuildingId, position: Vector3, skinId?: string): Promise<void> {
    if (isManagedBuildingId(buildId)) {
      this.prefabs.spawn(buildId, position, undefined, skinId);
      return;
    }
    if (isFenceId(buildId)) {
      this.prefabs.spawn(FENCE_ID, snapWallPoint(position), undefined, fenceWorldSkin(buildId, skinId));
      return;
    }
    this.prefabs.spawn(wallWorldPrefab(buildId), snapWallPoint(position), undefined, wallWorldSkin(buildId, skinId));
  }

  /** The saved world prefabs; a fence or wall item in the save is an ordinary item and is not restored here. */
  spawnFromSave(buildId: PlaceableBuildingId, record: EntitySaveRecord) {
    return this.prefabs.restore(buildId, record).transform.model;
  }

  /** Every placed prefab is saved by the shared PrefabEntityManager. */
  exportRecords(): readonly never[] {
    return [];
  }

  /**
   * The container widget's button: BufferedAction(doer, inst, ACTIONS.COOK / ACTIONS.INCINERATE):Do() on the entity
   * whose container is open.
   */
  performContainerAction(model: Object3D, action: ContainerButtonAction, doer: object): boolean {
    const inst = prefabInstance(model);
    if (inst === undefined || inst.isRemoved || !model.visible) {
      return false;
    }
    if (action === 'WRAPBUNDLE') {
      // containers.lua bundle_container button: BufferedAction(doer, inst, ACTIONS.WRAPBUNDLE):Do().
      return performWrapBundleAction(inst, doer as WrapBundleDoer);
    }
    return action === 'COOK'
      ? performCookAction(inst, doer as StewerDoer)
      : (inst.components.incinerator?.Incinerate(doer) ?? false);
  }

  dispose(): void {
    this.managed.dispose();
  }

  get active(): boolean {
    return this.managed.active;
  }

  getPlacement(...args: Parameters<PlayerPlacement['getPlacement']>): ReturnType<PlayerPlacement['getPlacement']> {
    return this.managed.getPlacement(...args);
  }

  cancel(): void {
    this.managed.cancel();
  }

  get renderEntities() {
    return this.managed.renderEntities;
  }

  update(dt: number): void {
    this.managed.update(dt);
  }
}
