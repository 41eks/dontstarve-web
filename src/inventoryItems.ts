import { CARRAT_CONFIG } from '../packages/prefab/src/generated/carrat.schema';
import { SPIDER_CONFIG } from '../packages/prefab/src/generated/spider.schema';
import { SPIDER_WARRIOR_CONFIG } from '../packages/prefab/src/generated/spider_warrior.schema';
import { SPIDER_HEALER_CONFIG } from '../packages/prefab/src/generated/spider_healer.schema';
import { SPIDER_DROPPER_CONFIG } from '../packages/prefab/src/generated/spider_dropper.schema';
import { SPIDER_HIDER_CONFIG } from '../packages/prefab/src/generated/spider_hider.schema';
import { SPIDER_SPITTER_CONFIG } from '../packages/prefab/src/generated/spider_spitter.schema';
import { SPIDER_WATER_CONFIG } from '../packages/prefab/src/generated/spider_water.schema';
import { SPIDER_MOON_CONFIG } from '../packages/prefab/src/generated/spider_moon.schema';
import { BEE_CONFIG } from '../packages/prefab/src/generated/bee.schema';
import { PIGMAN_CONFIG } from '../packages/prefab/src/generated/pigman.schema';
import { TRAP_CONFIG, TRAP_ID } from '../packages/prefab/src/trap';
import { ONEMANBAND_ID, ONEMANBAND_FUEL, configureOneManBandEntity } from '../packages/prefab/src/onemanband';
import { configureRuinsRelicItem, isRelicItem } from '@dontstarve-web/prefab/ruinsrelic';
import { configureLightFlierEntity, LIGHTFLIER_PERISH_TIME } from '../packages/prefab/src/lightflier';
import { configureMoleEntity, MOLE_PERISH_TIME } from '../packages/prefab/src/mole';
import { configureRabbitEntity, RABBIT_ID, RABBIT_PERISH_TIME } from '../packages/prefab/src/rabbit';
import { configureMoleBaitEntity } from '../packages/prefab/src/molebait';
import { configureRockAvocadoFruitEntity } from '../packages/prefab/src/rock_avocado_fruit';
import { configureButterflyEntity, configureMoonButterflyEntity } from '../packages/prefab/src/butterfly';
import { configurePlantableEntity } from '@dontstarve-web/prefab/plantables';
import { configurePineconeEntity } from '@dontstarve-web/prefab/pinecone_sapling';
import { configureDockKitEntity } from '@dontstarve-web/prefab/dock_kit';
import { configureMarbleBeanEntity } from '@dontstarve-web/prefab/marblebean_sapling';
import { configureWallItemEntity } from '@dontstarve-web/prefab/walls';
import { configureTrapStarfishItemEntity } from '@dontstarve-web/prefab/trap_starfish';
import { configureBoatItemEntity } from '@dontstarve-web/prefab/boat';
import { OAR_ID, OAR_MAX_USES, OAR_USE_STEP } from '@dontstarve-web/prefab/oar';
import { configureFenceItemEntity } from '@dontstarve-web/prefab/fence';
import { configureFarmPlowItemEntity } from '@dontstarve-web/prefab/farm_plow';
import { BATHBOMB_ID, configureBathbombEntity } from '../packages/prefab/src/bathbomb';
import { configureDeerAntlerEntity, isDeerAntler } from '../packages/prefab/src/deer_antler';
import { configureNightmareFuelEntity, NIGHTMAREFUEL_ID } from '../packages/prefab/src/nightmarefuel';
import { BEDROLL_STRAW_CONFIG, configureBedrollStrawEntity } from '../packages/prefab/src/bedroll';
import { BUNDLE_CONFIG, BUNDLE_CONTAINER_SLOTS, BUNDLEWRAP_CONFIG } from '../packages/prefab/src/bundle';
import { WINONA_BATTERY_LOW_FUEL_MAX } from '../packages/prefab/src/winona_battery_low';
import {
  configureWinonaBatteryLowItemEntity,
  WINONA_BATTERY_LOW_ITEM_ID,
} from '../packages/prefab/src/winona_battery_low_item';
import {
  configureWinonaSpotlightItemEntity,
  WINONA_SPOTLIGHT_ITEM_ID,
} from '../packages/prefab/src/winona_spotlight_item';
import { configureOceanTrawlerKitEntity, OCEAN_TRAWLER_KIT_CONFIG } from '../packages/prefab/src/ocean_trawler_kit';
import { configureLunarplantKitEntity, LUNARPLANT_KIT_CONFIG } from '../packages/prefab/src/lunarplant_kit';
import { BANDAGE_ID, configureBandageEntity } from '../packages/prefab/src/bandage';
import { BLUEPRINT_ID } from '../packages/prefab/src/blueprint';
import { MANDRAKE_ID, configureMandrakeEntity } from '../packages/prefab/src/mandrake';
import {
  BANDAGE_BUTTERFLYWINGS_ID,
  configureBandageButterflywingsEntity,
} from '../packages/prefab/src/bandage_butterflywings';
import {
  configureHealingSalveAcidEntity,
  configureHealingSalveEntity,
  configureHealingSalveFumaroleEntity,
  HEALINGSALVE_ACID_ID,
  HEALINGSALVE_FUMAROLE_ID,
  HEALINGSALVE_ID,
} from '../packages/prefab/src/healingsalve';
import { configureTillweedSalveEntity, TILLWEEDSALVE_ID } from '../packages/prefab/src/tillweedsalve';
import { configureFertilizerEntity, FERTILIZER_CYCLES } from '../packages/prefab/src/fertilizers';
import { HAT_ITEM_SPECS } from '@dontstarve-web/prefab/hats';
import { GROUND_ART_DEFINITIONS, TURF_ITEM_SPECS } from '@dontstarve-web/prefab/groundItems';
import { configureLightbulbEntity, LIGHTBULB_ID } from '@dontstarve-web/prefab/lightbulb';
import {
  configureWormlightLesserEntity,
  WORMLIGHT_LESSER_CONFIG,
  WORMLIGHT_LESSER_ID,
} from '@dontstarve-web/prefab/wormlight_lesser';
import { configureMutatorWaterEntity, MUTATOR_WATER_ID } from '@dontstarve-web/prefab/spider_mutators';
import { RECORD_ID, RECORD_ITEM_SPECS } from '@dontstarve-web/prefab/records';
import { PHONOGRAPH_ID, configurePhonographEntity } from '@dontstarve-web/prefab/phonograph';
import { BOOK_ITEM_SPECS } from '@dontstarve-web/prefab/books';
import { BURNABLE_ITEM_DEFINITIONS, configureBurnableItemEntity } from '@dontstarve-web/prefab/burnableItems';
import { configureGunpowderEntity, GUNPOWDER_ID } from '../packages/prefab/src/gunpowder';
import { TORCH_FUEL } from '@dontstarve-web/prefab/torch';
import { LIGHT_STAFF_USES, isLightStaff } from '@dontstarve-web/prefab/staff';
import { configureTradableEntity, hasTradableGoldValue } from '@dontstarve-web/prefab/tradable';
import { FOSSIL_PIECE_CONFIG } from '@dontstarve-web/prefab/fossil_piece';
import { PONDFISH_ID } from '../packages/prefab/src/pondfish';
import { isMoonAltarPiece } from '../packages/prefab/src/moon_altar_pieces';
import { isOversizedVeggie, POTATO_OVERSIZED_CONFIG } from '../packages/prefab/src/veggies_oversized';
import { configureGearsEntity, GEARS_ID } from '../packages/prefab/src/gears';
import { configureMoonrockNugget } from '../packages/prefab/src/moonrocknugget';
import { configureHeatRockEntity, HEATROCK_FUEL, HEATROCK_ID } from '@dontstarve-web/prefab/heatrock';
import { configureNightmareTimepieceEntity, NIGHTMARE_TIMEPIECE_ID } from '@dontstarve-web/prefab/nightmare_timepiece';
import { configureRazorEntity, RAZOR_ID } from '@dontstarve-web/prefab/razor';
import { configurePanfluteEntity, PANFLUTE_ID, PANFLUTE_USES } from '@dontstarve-web/prefab/panflute';
import { isPocketWatch } from '@dontstarve-web/prefab/pocketwatch_common';
import { configureEquipmentEntity, getHandEquipmentDefinition } from '@dontstarve-web/prefab/handEquipment';
import { CANARY_ID, configureBirdEntity, isBirdId } from '@dontstarve-web/prefab/birds';
import { configureBackpackEntity } from '@dontstarve-web/prefab/backpack';
import {
  configureKrampusSackEntity,
  KRAMPUS_SACK_ID,
  KRAMPUS_SACK_SLOT_COUNT,
} from '../packages/prefab/src/krampus_sack';
import {
  ARMORSNURTLESHELL,
  ARMORSNURTLESHELL_ID,
  configureArmorSnurtleshellEntity,
} from '@dontstarve-web/prefab/armorsnurtleshell';
import { ARMORBRAMBLE, ARMOR_BRAMBLE_ID, configureArmorBrambleEntity } from '@dontstarve-web/prefab/armor_bramble';
import { AMULET_ID, REDAMULET_USES, configureAmuletEntity } from '@dontstarve-web/prefab/amulet';
import { configureIceEntity, ICE_ID } from '@dontstarve-web/prefab/ice';
import { PERISHABLE_FOODS, configureFoodEntity } from '@dontstarve-web/prefab/food';
import { INVENTORY_ITEM_DISPLAY_SPECS } from '../packages/ui/src/inventory-items';
import { INVENTORY_SKIN_SPECS } from '../packages/ui/src/categories/shared';
import {
  type ItemEntity,
  inventoryItemMaxStack,
  BACKPACK_SLOT_COUNT,
  type InventoryItemSpec,
} from '@dontstarve-web/inventory';

export interface InventoryItemDefinition {
  slot_index: number;
  id: string;
  num: number;
}

function withTradable(
  itemId: string,
  configure: ((entity: ItemEntity) => void) | undefined,
): ((entity: ItemEntity) => void) | undefined {
  return entity => {
    configure?.(entity);
    configureFoodEntity(entity);
    configureMoleBaitEntity(entity);
    configurePlantableEntity(entity);
    configurePineconeEntity(entity);
    configureRockAvocadoFruitEntity(entity);
    configureDockKitEntity(entity);
    configureFarmPlowItemEntity(entity);
    configureWallItemEntity(entity);
    configureTrapStarfishItemEntity(entity);
    configureBoatItemEntity(entity);
    configureFenceItemEntity(entity);
    configureMarbleBeanEntity(entity);
    if (Object.hasOwn(FERTILIZER_CYCLES, itemId)) {
      configureFertilizerEntity(entity);
    }
    if (itemId === OCEAN_TRAWLER_KIT_CONFIG.prefab) {
      configureOceanTrawlerKitEntity(entity);
    }
    if (itemId === WINONA_BATTERY_LOW_ITEM_ID) {
      configureWinonaBatteryLowItemEntity(entity);
    }
    if (itemId === WINONA_SPOTLIGHT_ITEM_ID) {
      configureWinonaSpotlightItemEntity(entity);
    }
    if (itemId === ARMOR_BRAMBLE_ID) {
      configureArmorBrambleEntity(entity);
    }
    if (itemId === ONEMANBAND_ID) {
      configureOneManBandEntity(entity);
    }
    if (itemId === NIGHTMAREFUEL_ID) {
      configureNightmareFuelEntity(entity);
    }
    if (itemId === BATHBOMB_ID) {
      configureBathbombEntity(entity);
    }
    if (isDeerAntler(itemId)) {
      configureDeerAntlerEntity(entity);
    }
    if (itemId === BANDAGE_ID) {
      configureBandageEntity(entity);
    }
    if (itemId === MANDRAKE_ID) {
      configureMandrakeEntity(entity);
    }
    if (itemId === BANDAGE_BUTTERFLYWINGS_ID) {
      configureBandageButterflywingsEntity(entity);
    }
    if (itemId === HEALINGSALVE_ID) {
      configureHealingSalveEntity(entity);
    }
    if (itemId === HEALINGSALVE_ACID_ID) {
      configureHealingSalveAcidEntity(entity);
    }
    if (itemId === HEALINGSALVE_FUMAROLE_ID) {
      configureHealingSalveFumaroleEntity(entity);
    }
    if (itemId === TILLWEEDSALVE_ID) {
      configureTillweedSalveEntity(entity);
    }
    if (hasTradableGoldValue(itemId)) {
      configureTradableEntity(entity);
    }
  };
}

export const INVENTORY_ITEM_SPECS: Readonly<Record<string, InventoryItemSpec>> = {
  [PIGMAN_CONFIG.token]: {
    name: GROUND_ART_DEFINITIONS[PIGMAN_CONFIG.token].name,
    icon: `${PIGMAN_CONFIG.token}.tex`,
    atlas: GROUND_ART_DEFINITIONS[PIGMAN_CONFIG.token].atlas,
    maxStack: PIGMAN_CONFIG.tuning.STACK_SIZE_SMALLITEM,
    configureEntity: withTradable(PIGMAN_CONFIG.token, undefined),
  },
  ...Object.fromEntries(
    Object.entries(INVENTORY_ITEM_DISPLAY_SPECS).map(([itemId, display]): [string, InventoryItemSpec] => {
      const handEquipment = getHandEquipmentDefinition(itemId)?.definition;
      return [
        itemId,
        {
          ...display,
          maxStack:
            itemId === FOSSIL_PIECE_CONFIG.prefab
              ? FOSSIL_PIECE_CONFIG.stackSize
              : itemId === BEDROLL_STRAW_CONFIG.prefab
                ? BEDROLL_STRAW_CONFIG.stackSize
                : itemId === BUNDLEWRAP_CONFIG.prefab
                  ? BUNDLEWRAP_CONFIG.stackSize
                  : itemId === LUNARPLANT_KIT_CONFIG.prefab
                    ? LUNARPLANT_KIT_CONFIG.stackSize
                    : itemId === OAR_ID || isRelicItem(itemId) || isMoonAltarPiece(itemId) || isOversizedVeggie(itemId)
                      ? 1
                      : inventoryItemMaxStack(itemId),
          configureEntity: withTradable(
            itemId,
            isRelicItem(itemId)
              ? configureRuinsRelicItem
              : isBirdId(itemId)
                ? configureBirdEntity
                : itemId === 'butterfly'
                  ? configureButterflyEntity
                  : itemId === 'moonbutterfly'
                    ? configureMoonButterflyEntity
                    : itemId === 'mole'
                      ? configureMoleEntity
                      : itemId === 'lightflier'
                        ? configureLightFlierEntity
                        : itemId === RABBIT_ID
                          ? configureRabbitEntity
                          : itemId === 'backpack'
                            ? configureBackpackEntity
                            : itemId === ARMORSNURTLESHELL_ID
                              ? configureArmorSnurtleshellEntity
                              : itemId === AMULET_ID
                                ? configureAmuletEntity
                                : itemId === LIGHTBULB_ID
                                  ? configureLightbulbEntity
                                  : itemId === WORMLIGHT_LESSER_ID
                                    ? configureWormlightLesserEntity
                                    : itemId === MUTATOR_WATER_ID
                                      ? configureMutatorWaterEntity
                                      : itemId === HEATROCK_ID
                                        ? configureHeatRockEntity
                                        : itemId === NIGHTMARE_TIMEPIECE_ID
                                          ? configureNightmareTimepieceEntity
                                          : itemId === RAZOR_ID
                                            ? configureRazorEntity
                                            : itemId === PANFLUTE_ID
                                              ? configurePanfluteEntity
                                              : itemId === PHONOGRAPH_ID
                                                ? configurePhonographEntity
                                                : itemId === 'moonrocknugget'
                                                  ? configureMoonrockNugget
                                                  : itemId === ICE_ID
                                                    ? configureIceEntity
                                                    : itemId === BEDROLL_STRAW_CONFIG.prefab
                                                      ? configureBedrollStrawEntity
                                                      : itemId === LUNARPLANT_KIT_CONFIG.prefab
                                                        ? configureLunarplantKitEntity
                                                        : itemId === GUNPOWDER_ID
                                                          ? configureGunpowderEntity
                                                          : itemId === GEARS_ID
                                                            ? configureGearsEntity
                                                            : handEquipment
                                                              ? configureEquipmentEntity
                                                              : itemId !== BLUEPRINT_ID && // Its prefab decides whether it burns.
                                                                  Object.hasOwn(BURNABLE_ITEM_DEFINITIONS, itemId)
                                                                ? configureBurnableItemEntity
                                                                : undefined,
          ),
          ...(handEquipment ? { equippable: 'hand' } : {}),
          ...(itemId === TRAP_ID ? { maxUses: TRAP_CONFIG.maxUses } : {}),
          ...(itemId === OAR_ID ? { equippable: 'hand', maxUses: OAR_MAX_USES, useStep: OAR_USE_STEP } : {}),
          ...(handEquipment?.maxUses === undefined ? {} : { maxUses: handEquipment.maxUses }),
          ...(handEquipment?.useStep === undefined ? {} : { useStep: handEquipment.useStep }),
          ...(handEquipment?.keepsDepleted ? { keepsDepleted: true as const } : {}),
          ...(itemId === 'backpack'
            ? { equippable: 'body', canGoInContainer: false, containerSlots: BACKPACK_SLOT_COUNT }
            : {}),
          ...(itemId === ARMORSNURTLESHELL_ID ? { equippable: 'body', maxArmor: ARMORSNURTLESHELL } : {}),
          ...(itemId === ARMOR_BRAMBLE_ID ? { equippable: 'body', maxArmor: ARMORBRAMBLE } : {}),
          ...(isMoonAltarPiece(itemId) ? { equippable: 'body', canGoInContainer: false, savesSubmersible: true } : {}),
          ...(isOversizedVeggie(itemId) ? { equippable: 'body', canGoInContainer: false, savesSubmersible: true } : {}),
          ...(itemId === POTATO_OVERSIZED_CONFIG.prefab
            ? { perishTime: POTATO_OVERSIZED_CONFIG.perishTime, savesHarvest: true, savesWeight: true }
            : {}),
          ...(itemId === PONDFISH_ID ? { savesWeight: true as const } : {}),
          ...(itemId === 'mole' ? { perishTime: MOLE_PERISH_TIME, creatureState: 'mole' as const } : {}),
          ...(itemId === 'lightflier'
            ? { perishTime: LIGHTFLIER_PERISH_TIME, creatureState: 'lightflier' as const }
            : {}),
          ...(itemId === PHONOGRAPH_ID ? { holds: { itemId: RECORD_ID, slots: 1 } } : {}),
          ...(itemId === WORMLIGHT_LESSER_ID
            ? {
                maxStack: WORMLIGHT_LESSER_CONFIG.stackSize,
                perishTime: WORMLIGHT_LESSER_CONFIG.perishable.perishTime,
                perishReplacement: WORMLIGHT_LESSER_CONFIG.perishable.onPerishReplacement,
              }
            : {}),
          ...(itemId === 'butterfly' ? { creatureState: 'butterfly' as const } : {}),
          ...(itemId === CARRAT_CONFIG.prefab
            ? { perishTime: CARRAT_CONFIG.tuning.PERISH_TIME, creatureState: 'carrat' as const }
            : {}),
          ...(itemId === RABBIT_ID ? { perishTime: RABBIT_PERISH_TIME, creatureState: 'rabbit' as const } : {}),
          // spider.lua create_common: every ported spider shares its perish time and saved fields.
          ...(itemId === SPIDER_CONFIG.prefab ||
          itemId === SPIDER_WARRIOR_CONFIG.prefab ||
          itemId === SPIDER_DROPPER_CONFIG.prefab ||
          itemId === SPIDER_HEALER_CONFIG.prefab ||
          itemId === SPIDER_HIDER_CONFIG.prefab ||
          itemId === SPIDER_SPITTER_CONFIG.prefab ||
          itemId === SPIDER_WATER_CONFIG.prefab ||
          itemId === SPIDER_MOON_CONFIG.prefab
            ? { perishTime: SPIDER_CONFIG.perishTime, creatureState: 'spider' as const }
            : {}),
          // bee.lua commonfn: MakeFeedableSmallLivestock(TUNING.TOTAL_DAY_TIME * 2) for both bees.
          ...(itemId === 'bee' || itemId === 'killerbee'
            ? { perishTime: BEE_CONFIG.perishTime, creatureState: 'bee' as const }
            : {}),
          ...(itemId === CANARY_ID ? { creatureState: 'canary' as const } : {}),
          ...(itemId === 'farm_plow_item' ? { maxUses: 4 } : {}),
          ...(itemId === AMULET_ID ? { equippable: 'body', maxUses: REDAMULET_USES } : {}),
          ...(itemId === PANFLUTE_ID ? { maxUses: PANFLUTE_USES } : {}),
          ...(isLightStaff(itemId) ? { maxUses: LIGHT_STAFF_USES[itemId] } : {}),
          ...(itemId === ONEMANBAND_ID ? { maxFuel: ONEMANBAND_FUEL, maxStack: 1 } : {}),
          ...(itemId === WINONA_BATTERY_LOW_ITEM_ID
            ? { maxFuel: WINONA_BATTERY_LOW_FUEL_MAX, savesShadowFuel: true as const }
            : {}),
          ...(itemId === 'torch' ? { maxFuel: TORCH_FUEL } : {}),
          ...(isPocketWatch(itemId) ? { savesCharge: true as const } : {}),
          ...(itemId === 'pocketwatch_recall' || itemId === 'pocketwatch_portal'
            ? { savesRecallMark: true as const }
            : {}),
          ...(itemId === 'lucy' ? { savesPossessedAxe: true as const } : {}),
          ...(itemId === HEATROCK_ID ? { maxFuel: HEATROCK_FUEL, savesTemperature: true as const } : {}),
          ...(handEquipment?.maxFuel === undefined ? {} : { maxFuel: handEquipment.maxFuel }),
          ...(Object.hasOwn(PERISHABLE_FOODS, itemId)
            ? {
                perishTime: PERISHABLE_FOODS[itemId].perishTime,
                perishReplacement: PERISHABLE_FOODS[itemId].replacement,
              }
            : {}),
        },
      ];
    }),
  ),
  [KRAMPUS_SACK_ID]: {
    ...INVENTORY_ITEM_DISPLAY_SPECS[KRAMPUS_SACK_ID],
    configureEntity: configureKrampusSackEntity,
    equippable: 'body',
    maxStack: 1,
    canGoInContainer: false,
    containerSlots: KRAMPUS_SACK_SLOT_COUNT,
  },
  // bundle.lua MakeBundle: no recipe makes the bundle, so its name and default image are its ground art's. It has no
  // stackable, and bundle_container's four slots bound what it wraps.
  [BUNDLE_CONFIG.prefab]: {
    name: GROUND_ART_DEFINITIONS[BUNDLE_CONFIG.prefab].name,
    icon: `${BUNDLE_CONFIG.inventoryImage}.tex`,
    atlas: GROUND_ART_DEFINITIONS[BUNDLE_CONFIG.prefab].atlas,
    maxStack: 1,
    wrapsItems: BUNDLE_CONTAINER_SLOTS,
  },
  ...HAT_ITEM_SPECS,
  ...RECORD_ITEM_SPECS,
  ...BOOK_ITEM_SPECS,
  ...TURF_ITEM_SPECS,
};

export { INVENTORY_SKIN_SPECS };
