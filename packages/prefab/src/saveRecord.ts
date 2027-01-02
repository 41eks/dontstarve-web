/** Where a saved entity stands: its ground position (y = 0 unless an item lies on something) and its facing. */
export interface SavedTransform {
  position: [number, number, number];
  rotationY: number;
}

/**
 * An entity's identity and its GetPersistData / SetPersistData record: what any save keeps of an entity, whether it
 * stands in the world or is held in a container.
 */
export interface EntityPersistRecord {
  id: string;
  components: EntityPersistData;
}

/**
 * One entry of a save's `world.entities[prefab]`, GetSaveRecord's record: written by import-dst-region.py from a DST
 * snapshot's `ents[prefab]` entry (its x / z and data) and by PrefabEntityManager.exportRecords, and placed back by
 * PrefabEntityManager.restore, SpawnSaveRecord. Models are never serialized.
 */
export interface EntitySaveRecord extends EntityPersistRecord {
  transform: SavedTransform;
  /** EntityScript:GetSaveRecord's record.skinname: the entity's skin, applied before its data loads. */
  skinname?: string;
}

/**
 * GetSaveRecord of an entity another one holds, as container.lua and inventory.lua save each item: the prefab, the
 * skin and GetPersistData, without a position. The ID keeps the inst's identity across saves.
 */
export interface HeldEntityRecord extends EntityPersistRecord {
  prefab: string;
  skinname?: string;
}

/** container.lua / inventory.lua OnSave's data.items: each held item's record by its one-based slot. */
export interface SlotItemsSave {
  items: { [slot: string]: HeldEntityRecord };
}

/** inventory.lua OnSave of a creature: items by slot and, for one that wears equipment, equip by EQUIPSLOTS name. */
export interface CreatureInventorySave extends SlotItemsSave {
  equip?: { [equipslot: string]: HeldEntityRecord };
}

/** inventory.lua OnSave of a player: items by slot, equip by equip slot, and the cursor's activeitem. */
export interface PlayerInventorySave extends SlotItemsSave {
  equip: { [equipslot: string]: HeldEntityRecord };
  activeitem?: HeldEntityRecord;
}

/** GetPersistData's record: each component's and the prefab OnSave's data, under the name it saves as. */
export interface EntityPersistData {
  /** player_common.lua OnLoad, supplied by the separate player save. */
  is_ghost?: true;
  /** wortox.lua OnSave, written by the character after player_common.lua. */
  freehops?: number;
  soulhopcost?: number;
  /** woodie.lua onsave, and his wereness and wereeater records. */
  isbeaver?: boolean;
  ismoose?: boolean;
  isgoose?: boolean;
  fullmoontriggered?: boolean;
  wereness?: import('../../componets/src/wereness').WerenessSave;
  wereeater?: import('../../componets/src/wereeater').WereEaterSave;
  /** Player component records from EntityScript:GetPersistData. */
  age?: import('../../componets/src/age').AgeSave;
  hunger?: { hunger: number };
  sanity?: import('../../componets/src/sanity').SanitySaveData;
  moisture?: import('../../componets/src/moisture').MoistureSave;
  debuffable?: import('../../componets/src/debuffable').DebuffableSave<HeldEntityRecord>;
  bundler?: import('../../componets/src/bundler').BundlerSave;
  skinner?: import('../../componets/src/skinner').SkinnerSave;
  /** multiplayer_portal.lua 391-397. Pending character replacements by user id. */
  players?: Record<string, import('./player_common').RerollData>;
  /** carrat.lua common_onsave (includes Year of the Carrat fields). */
  color?: string;
  is_burrowed?: boolean;
  beefalo_carrat?: true;
  has_trained?: boolean;
  trap?: import('./components/trap').TrapSave;
  /** healingsalve.lua buff_OnSave: seconds left on a salve buff's expiry task. */
  remaining?: number;
  /**
   * SpawnPrefab of an item from the inventory's runtime stack (a split, a craft, a drop): not a save record. Saves hold
   * the item's component records below instead.
   */
  stack?: import('@dontstarve-web/inventory').InventoryStack;
  /** stackable.lua OnSave: written for a stack of more than one. */
  stackable?: { stack: number };
  /** perishable.lua OnSave: perishremainingtime, and whether perishing is stopped. */
  perishable?: { time: number; paused?: true };
  armor?: import('../../componets/src/armor').ArmorSaveData;
  temperature?: import('../../componets/src/temperature').TemperatureSaveData;
  /** winona_battery_low.lua OnSave and winona_spotlight.lua OnSave, besides `building`. */
  winonaBatteryLow?: import('./winona_battery_low').WinonaBatteryLowSave;
  winonaSpotlight?: import('./winona_spotlight').WinonaSpotlightSave;
  /** machine.lua OnSave. */
  machine?: { ison: boolean };
  /** heatrock.lua OnSave: the temperature extreme it last reached. */
  highTemp?: number;
  lowTemp?: number;
  /** mine.lua OnSave. */
  mine?: import('../../componets/src/mine').MineSaveData;
  /** trap_starfish.lua on_save: the time left on the reset task. */
  reset_task_time_remaining?: number;
  /** boat.lua's components: boatring.lua, walkableplatform.lua and boatphysics.lua OnSave. */
  boatring?: import('../../componets/src/boatring').BoatRingSaveData;
  walkableplatform?: import('../../componets/src/walkableplatform').WalkablePlatformSaveData;
  boatphysics?: import('../../componets/src/boatphysics').BoatPhysicsSaveData;
  hull?: import('../../componets/src/hull').HullSaveData;
  /** mole.lua OnSave: seconds since it began needing a home. */
  needs_home_time?: number;
  /** The drawn branch of an item's ground art, which its prefab derives from its own saved fields (anim, glassname, …). */
  groundVariant?: string;
  phonograph?: { remainingSeconds: number };
  torch?: { lit: true };
  flower?: import('./flower').FlowerSaveState;
  ruinsRelic?: import('./ruinsrelic').RuinsRelicSaveState;
  inventoryitemmoisture?: import('../../componets/src/inventoryitemmoisture').InventoryItemMoistureSave;
  pickable?: import('./components/pickable').PickableSaveState;
  witherable?: import('../../componets/src/witherable').WitherableSave;
  growable?: import('../../componets/src/growable').GrowableSave;
  /** mushrooms.lua OnSave: the rain days left before a picked mushroom regrows. */
  mushroom?: { rain: number };
  /** cave_fern.lua and flower_evil.lua OnSave: data.anim, the chosen pose clip. */
  variant?: { anim: string };
  /** rock_avocado_bush.lua on_save: data.burning. */
  burning?: true;
  /** farmplot.lua onsave: data.burnt, a plot that burnt or is burning; cave_banana_tree.lua tree_onsave and stump_onsave. */
  burnt?: true;
  /** cave_banana_tree.lua tree_onsave (a burning tree without a banana) and burnt_onsave. */
  no_banana?: true;
  /** deer.lua onsave: the antler it carries, and whether it leaves with the herd. */
  hasantler?: import('./deer').DeerAntler;
  migrating?: true;
  /** klaus_sack.lua OnSave: the cycle from which the sack is taken away. */
  despawnday?: number;
  /** rock_ice.lua, rock_ice_temperature.lua and sharkboi_ice_hazard.lua OnSave: the ice's stage. */
  stage?: import('./rock_ice_stages').RockIceStage;
  /** rock_ice.lua onsave: the ice is gone for good once it dries up. */
  remove_on_dryup?: boolean;
  /** savedscale.lua OnSave. */
  savedscale?: import('../../componets/src/savedscale').SavedScaleSaveData;
  /** fruitdragon.lua OnSave: data._is_ripe, written whether or not the dragon is ripe. */
  _is_ripe?: boolean;
  /** hound.lua OnSave: a den's or warg's pet, and the item a hedgehound carries. */
  ispet?: true;
  hedgeitem?: string;
  /** corpses.lua OnSave; the names of the build and the bank stand for their hashes, as in `build` and `bank` before. */
  is_reviving?: true;
  bank?: string;
  build_hash?: string;
  bank_hash?: string;
  meat?: number;
  corpse_loot?: string[];
  nolunarmutate?: true;
  no_destroy_on_burn?: true;
  noburn?: true;
  /** deathloothandler.lua: what a creature that leaves a corpse would have dropped, until the corpse takes it. */
  deathloothandler?: import('../../componets/src/deathloothandler').DeathLootHandlerSaveData;
  /** prophider.lua: a warg out of the scene that ambushes its hunter. */
  prophider?: import('../../componets/src/prophider').PropHiderSave;
  /** warg.lua OnLoad: an old save's warg whose loot has dropped. */
  looted?: true;
  /** warglet.lua OnSave: the hounds it can still summon; its OnPreLoad reads them only with `reanimated`. */
  max_hound_spawns?: number;
  reanimated?: true;
  /** leif.lua onsavefn: its scale unless 1, a surprise's friendship with hounds, and its sleep. */
  leifscale?: number;
  houndfriend?: true;
  sleeping?: true;
  sleep_time?: number;
  hibernate?: true;
  /** rocky.lua onsave: which of its three colours it has. */
  colour?: number;
  /** scaler.lua OnSave. */
  scaler?: import('../../componets/src/scaler').ScalerSave;
  /** leader.lua OnSave. */
  leader?: import('../../componets/src/leader').LeaderSave;
  /** attunable.lua: the userids attuned to it. */
  attunable?: import('../../componets/src/attunable').AttunableSaveData;
  /** followermemory.lua: the player a clockwork remembers as its leader. */
  followermemory?: import('../../componets/src/followermemory').FollowerMemorySaveData;
  /** grower.lua OnSave: the farm plot's crops (their GetSaveRecord) and its fertility cycles. */
  grower?: import('../../componets/src/grower').GrowerSave<import('./plant_normal').PlantNormalRecord>;
  /** crop.lua OnSave. */
  crop?: import('../../componets/src/crop').CropSave;
  building?: { burnt?: true };
  /** savedrotation.lua OnSave: Transform:GetRotation in degrees, written when it is not 0. */
  savedrotation?: import('../../componets/src/savedrotation').SavedRotationSaveData;
  stewer?: import('../../componets/src/stewer').StewerSaveData;
  /** cookpot.lua onloadpostpass: a set piece's ingredients (map/maze_layouts.lua). No onsave writes it. */
  additems?: readonly string[];
  container?: SlotItemsSave;
  /** unwrappable.lua OnSave: the wrapped items' save records and the session that wrapped them. */
  unwrappable?: import('../../componets/src/unwrappable').UnwrappableSave;
  /** chester.lua OnSave's morph form. */
  amorphous?: import('../../componets/src/amorphous').AmorphousSaveData;
  ChesterState?: import('./chester').ChesterState;
  /** glommer.lua OnSave: its flower is gone, so it leaves the world when it next sleeps. */
  ShouldLeaveWorld?: boolean;
  /** health.lua OnSave, or a structure's own { current, maximum } record (relics, walls). */
  health?: { current: number; maximum: number } | import('../../componets/src/health').HealthSaveData;
  knownlocations?: { locations: { name: string; x: number; y: number; z: number }[] };
  periodicspawner?: { time: number };
  /** books.lua book_horticulture_spell_OnSave: the plants left to grow, by entity ID, and how many of them may. */
  targets?: string[];
  count?: number;
  /** herd.lua OnSave: its members' entity IDs. */
  herd?: import('../../componets/src/herd').HerdSave;
  /** mood.lua OnSave. */
  mood?: import('../../componets/src/mood').MoodSave;
  beard?: import('../../componets/src/beard').BeardSave;
  /** A beefalo save from before its components saved themselves; it loads and is not written. */
  beefalo?: import('./beefalo').LegacyBeefaloSave;
  fence?: import('./fenceSkins').FenceSaveState;
  /** statueglommer.lua OnSave's worked / spawned. */
  statueglommer?: { worked?: true; spawned?: true };
  sculptingtable?: { itemname: string };
  /** birdcage.lua OnSave. */
  CAGE_STATE?: import('./birdcage').CageState;
  bird_type?: string;
  occupiable?: import('./birdcage').OccupiableSave;
  livingtree?: { stump?: true; burnt?: true };
  /** oceantrawler.lua OnSave. */
  oceantrawler?: import('../../componets/src/oceantrawler').OceanTrawlerSave;
  /** rechargeable.lua and recallmark.lua OnSave of a pocket watch. */
  rechargeable?: import('../../componets/src/rechargeable').RechargeableSaveData;
  recallmark?: import('../../componets/src/recallmark').RecallMarkSaveData;
  /** possessedaxe.lua OnSave, of Lucy. */
  possessedaxe?: import('../../componets/src/possessedaxe').PossessedAxeSaveData;
  /** positionalwarp.lua OnSave of the player. */
  positionalwarp?: import('../../componets/src/positionalwarp').PositionalWarpSaveData;
  lunarhailbuildup?: import('../../componets/src/lunarhailbuildup').LunarHailBuildupSaveData;
  workable?: { workleft: number; maxwork?: number };
  /** rocks.lua rock_petrified_tree OnSave: the size 1..4. */
  treeSize?: number;
  /** resurrectionstone.lua OnSave: the touch stone id and the cooldown's state. */
  touchstoneid?: number;
  cooldown?: import('../../componets/src/cooldown').CooldownSaveState;
  /** acidlevel.lua OnSave: the acid level out of its maximum. */
  acidlevel?: import('../../componets/src/acidlevel').AcidLevelSaveState;
  /** seastack.lua OnSave: the stack shape (1..5) and the powder-monkey tint. */
  stackid?: number;
  tinted?: boolean;
  /** nightmarefissure.lua OnSave: a fissure shadowthrallmanager made for the shadow thralls. */
  temp?: boolean;
  /** catcoonden.lua onsave: the lives left, or the repair delay when empty, and the cached slots' ages. */
  lives_left?: number;
  delay_remaining?: number;
  _inv_age?: Record<number, number>;
  /** inventory.lua OnSave of a creature or a machine that holds or wears items. */
  inventory?: CreatureInventorySave;
  childspawner?: import('../../componets/src/childspawner').ChildSpawnerSave;
  fueled?: import('../../componets/src/fueled').FueledSave;
  timer?: import('../../componets/src/timer').NamedTimerSave;
  fishable?: import('../../componets/src/fishable').FishableSave;
  /** pond.lua's inst.plants: offsets from the pond, in DST units. */
  plants?: { offset: [number, number, number] }[];
  /** pond.lua's inst.nitreformations: offset x/y/z and the crystal's animation 1..3. */
  nitreformations?: [number, number, number, number][];
  finiteuses?: { uses: number };
  /** chester_eyebone.lua OnSave: the eyebone state and the remaining Chester respawn. */
  EyeboneState?: 'NORMAL' | 'SNOW' | 'SHADOW';
  /** beef_bell.lua OnSave: the bonded beefalo's GetSaveRecord, where it stands. Its clothing is not ported. */
  beef_record?: HeldEntityRecord & { x: number; z: number };
  /** sketch.lua onsave: the statue it draws. */
  sketchitem?: string;
  /** craftingstation.lua OnSave. */
  craftingstation?: import('../../componets/src/craftingstation').CraftingStationSave;
  /** blueprint.lua onsave: the recipe it teaches, and whether it is a rare blueprint. */
  recipetouse?: string;
  is_rare?: true;
  /** fruitfly.lua fruitfn OnSave: the fruit lost its friendly fruit fly. */
  deadchild?: true;
  respawntimeremaining?: number;
  moonbase?: import('./moonbase').MoonbaseSaveState;
  lightningrod?: import('./lightning_rod').LightningRodSaveState;
  lightninggoat?: import('./lightninggoat').LightningGoatSaveState;
  firepit?: import('./firepit').FirePitSaveState;
  /** campfire.lua OnSave: the fire has burnt in its top section, so it leaves charcoal. */
  queued_charcoal?: true;
  evergreen?: import('./evergreens').EvergreenSaveState;
  evergreenTimer?: import('../../componets/src/timer').NamedTimerSave;
  deciduoustree?: import('./deciduousTreeLeaves').DeciduousTreeSave;
  deciduousTimer?: import('../../componets/src/timer').NamedTimerSave;
  moonTree?: import('./moontree').MoonTreeSaveState;
  moonTreeTimer?: import('../../componets/src/timer').NamedTimerSave;
  saplingTimer?: import('../../componets/src/timer').NamedTimerSave;
  /** cave_hole.lua OnSave: data.allowspawn. */
  allowspawn?: boolean;
  objectspawner?: import('../../componets/src/objectspawner').ObjectSpawnerSave;
  shaveable?: import('../../componets/src/shaveable').ShaveableSave;
  bedazzlement?: import('../../componets/src/bedazzlement').BedazzlementSave;
  /** archive_pillar.lua OnSave: data.broken (a boolean); vault_pillar.lua OnSave: data.broken (1). */
  broken?: boolean | 1;
  /** vault_pillar.lua OnSave: data.capped. */
  capped?: 1 | 2;
  /** vault_pillar.lua OnLoad: world generation's data.random, never saved back. */
  random?: true;
  /** monkeypillar.lua OnSave: data.pillar_id, a number from a world save or the string math.random made. */
  pillar_id?: import('./monkeypillar').MonkeyPillarId;
  /** tentacle_pillar.lua OnSave: data.overtaken, when the pillar was overtaken into a hole. */
  overtaken?: true;
  /** atrium_fence.lua OnSave: the shape chosen on spawn. */
  fenceid?: number;
  atriumGate?: import('./atrium_gate').AtriumGateSaveState;
  charliecutscene?: import('../../componets/src/atriumGateSignatures').CharlieCutsceneSave;
  freezable?: { extraresist: number };
  sleeper?: import('../../componets/src/sleeper').SleeperSave;
  worldsettingstimer?: import('../../componets/src/worldsettingstimer').WorldSettingsTimerSave;
  entitytracker?: import('../../componets/src/atriumGateSignatures').EntityTrackerSave;
  /** statueruins.lua onsave: data.gem. */
  ruinsStatueMage?: import('./ruins_statue_mage').RuinsStatueSaveState;
  /** houndbone.lua onsave: data.bonetype. */
  houndbone?: import('./houndbone').HoundboneSaveState;
  /** dragonfly_spawner's childspawner and worldsettingstimer records. */
  dragonflySpawner?: import('./dragonfly_spawner').DragonflySpawnerSaveState;
  /** dragonfly.lua OnSave: it was fighting a player. */
  playercombat?: true;
  /** beequeen.lua OnSave: how far she keeps her soldiers, in DST units, while a boost wears off. */
  boost?: number;
  /** beequeenhive.lua OnBaseSave: its queen was killed and has not been removed yet. */
  queenkilled?: true;
  rampingspawner?: import('../../componets/src/rampingspawner').RampingSpawnerSave;
  explosiveresist?: import('../../componets/src/explosiveresist').ExplosiveResistSave;
  /** rocks.lua on_save_moonglass: data.rock_type. */
  rock_type?: import('./rocks').MoonglassRockType;
  /** archive_props.lua OnSave: the statues' data.anim and the rune statues' data.storyprogress. */
  archiveProp?: import('./archive_props').ArchivePropSaveState;
  /** marbleshrub.lua onsave: shapenumber (when not 1) and color. */
  marbleShrub?: import('./marbleshrub').MarbleShrubSaveState;
  /** flower_cave.lua OnSave's light_state and plantname, with the pickable state and the light timer. */
  bulbPlant?: import('./bulb_plant').BulbPlantSaveState;
  /** grotto_pool_big.lua / grotto_pool_small.lua on_save. */
  grottoPool?: import('./grotto_pool').GrottoPoolSaveState;
  /** The grotto props' workable.savestate. */
  grottoGlass?: import('./grotto_pool').GrottoGlassSaveState;
  /** mushtree.lua onsave: stump, burnt, treestate, and the stump's decay timer. */
  mushtree?: import('./mushtree').MushtreeSaveState;
  /** skeleton.lua OnSave / Player_OnSave. */
  skeleton?: import('./skeleton').SkeletonSaveState;
  /** hotspring.lua OnSave. */
  hotspring?: import('./hotspring').HotspringSaveState;
  /** lava_pond.lua OnSave. */
  lavaPond?: import('./lava_pond').LavaPondSaveState;
  build?: string;
  named?: { name: string };
  _pigtokeninitialized?: boolean;
  /** Legacy bunnyman field present in Cluster_65. */
  _vampireinitialized?: boolean;
  vampire?: boolean;
  /** merm.lua OnSave: it lost its leader and heads home, and it is or was a Hallowed Nights mummy. */
  wantstoteleport?: boolean;
  mummy?: boolean;
  mermcandidate?: import('../../componets/src/mermcandidate').MermCandidateSave;
  _frankeninitialized?: boolean;
  franken?: boolean;
  werebeast?: { time: number };
  nightmare?: boolean;
  eater?: { time_since_eat: number };
  /** nightmaregrowth.lua OnSave's crack_rotation. */
  nightmareGrowth?: import('./nightmaregrowth').NightmareGrowthSaveState;
  spawner?: import('./molehill').SpawnerSave;
  caveinBoulder?: import('./cavein_boulder').CaveinBoulderSave;
  /** farm_plants.lua OnSave and its components. */
  farmPlant?: import('./farm_plants').FarmPlantSaveState;
  farmplantstress?: import('../../componets/src/farmplantstress').FarmPlantStressSaveData;
  farmsoildrinker?: import('../../componets/src/farmsoildrinker').FarmSoilDrinkerSaveData;
  farmplanttendable?: import('../../componets/src/farmplanttendable').FarmPlantTendableSaveData;
  /** farm_plow.lua's drilling timer and deploy_item, farm_soil.lua and farm_soil_debris.lua OnSave. */
  farmPlow?: import('./farm_plow').FarmPlowSaveState;
  farmSoil?: import('./farm_plow').FarmSoilSaveState;
  farmDebris?: import('./farm_plow').FarmDebrisSaveState;
  /** weed_plants.lua OnSave, beside its growable, timer, farmsoildrinker and farmplanttendable. */
  from_seed?: boolean;
  mature?: boolean;
  magicgrowthtime?: number;
  magic_tending?: boolean;
  /** lightflier_flower.lua onsave_single, with its pickable, childspawner and timer. */
  lightflierFlower?: import('./lightflier_flower').LightFlierFlowerSave;
  /** watertree_pillar.lua OnSave, with its childspawner and timer records. */
  watertreePillar?: import('./watertree_pillar').WatertreePillarSaveState;
  /** oceantree.lua onsave. */
  oceantree?: import('./oceantree').OceanTreeSaveState;
  /** atrium_overgrowth.lua rune_onsave. */
  atriumOvergrowth?: import('./atrium_overgrowth').AtriumOvergrowthSaveState;
  /** atrium_rubble.lua OnSave. */
  fossiltype?: import('./fossil_piece').FossilType;
  fossilStalker?: import('./fossil_stalker').FossilStalkerSaveState;
  moonAltar?: import('./moon_altar').MoonAltarSaveState;
  atriumRubble?: import('./atrium_rubble').AtriumRubbleSaveState;
  /** statue_marble.lua OnSave: data.typeid. */
  typeid?: import('./statue_marble').StatueMarbleTypeId;
  /** statuemaxwell.lua OnSave: charlies_work and charlie_test, each written only when true. */
  statueMaxwell?: import('./statuemaxwell').StatueMaxwellSaveState;
  /** mast.lua onsave of mast_malbatross, and its skin. */
  mastMalbatross?: import('./mast_malbatross').MastMalbatrossSaveState;
  upgradeable?: import('../../componets/src/upgradeable').UpgradeableSave;
  /** support_pillar.lua OnSave, and constructionsite:OnSave. */
  supportPillar?: import('./support_pillar').SupportPillarSaveState;
  /** oasislake.lua OnSave: data.regrowth. */
  oasislake?: import('./oasislake').OasislakeSaveState;
  constructionsite?: import('../../componets/src/constructionsite').ConstructionSiteSave;
  /** oceantree_pillar.lua OnSave. */
  oceantreePillar?: import('./oceantree_pillar').OceanTreePillarSaveState;
  /** oceanvine_deco.lua onsave: data.animnum, the idle_N clip. */
  animnum?: import('./oceanvine_deco').OceanVineDecoAnimNum;
  /** worldmigrator.lua OnSave: the portal's id and the portal id it receives from. */
  worldmigrator?: import('../../componets/src/worldmigrator').WorldMigratorSave;
  /** furnituredecortaker.lua OnSave: the decor item's saved entity ID. */
  furnituredecortaker?: import('../../componets/src/furnituredecortaker').FurnitureDecorTakerSave;
  /** furniture_tables.lua OnSave: a controlled burner lit the table, so its decor item will not catch fire. */
  controlled_burn?: true;
  /** teleporter.lua OnSave: the linked teleporter's saved entity ID. */
  teleporter?: import('../../componets/src/teleporter').TeleporterSave;
  /** chessjunk.lua OnSave. */
  chessJunk?: import('./chessjunk').ChessJunkSaveState;
  /** chesspieces.lua onsave and submersible.lua OnSave. */
  chesspiece?: import('./chesspieces').ChesspieceSaveState;
  submersible?: import('./chesspieces').SubmersibleSaveState;
  weighable?: import('../../componets/src/weighable').WeighableSaveData;
  /** veggies.lua Oversized_OnSave: whether a farm plant grew it, and the day it was harvested. */
  from_plant?: boolean;
  harvested_on_day?: number;
}

/** A structure's own { current, maximum } health record, as relics, walls, hives and Bernie save it. */
export function structureHealth(data: EntityPersistData): { current: number; maximum: number } | undefined {
  const health = data.health;
  return health && 'current' in health ? health : undefined;
}

/** Empties an OnSave's record in place, for a prefab that writes its whole record itself. */
export function clearPersistData(data: EntityPersistData): void {
  for (const key of Object.keys(data)) {
    Reflect.deleteProperty(data, key);
  }
}

/** Removes the sprite's visual offset and flat-ground raycast rounding residue. */
export function saveGroundPosition(
  position: { x: number; y: number; z: number },
  visualOffset: number,
): [number, number, number] {
  const height = position.y - visualOffset;
  return [position.x, Math.abs(height) < 1e-6 ? 0 : height, position.z];
}

export { newItemEntityId as newEntityId } from '@dontstarve-web/inventory';
