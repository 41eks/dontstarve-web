import type { EntitySaveRecord, SavedTransform } from '@dontstarve-web/prefab/saveRecord';
import type { TurfTileSave } from '@dontstarve-web/prefab/turfMap';
import type { WorldTemperatureSaveData } from '../../packages/componets/src/worldtemperature';
import type { WeatherSaveData } from '../../packages/componets/src/weather';
import type { FarmingManagerSaveData, LORDFRUITFLY_TIMERNAME } from '../../packages/componets/src/farming_manager';
import type { WorldSettingsTimerSave } from '../../packages/componets/src/worldsettingstimer';
import type { KlausSackLootSave } from '../../packages/componets/src/klaussackloot';
import type { DeerHerdingSave } from '../../packages/componets/src/deerherding';
import type { DeerHerdSpawnerSave } from '../../packages/componets/src/deerherdspawner';
import type { NightmareClockSaveData } from '../../packages/componets/src/nightmareclock';

/** One TheWorld.topology.nodes entry: node.x / node.y are the centre's world X and Z. */
export type WorldTopologyNode = import('@dontstarve-web/prefab/topology').TopologyNode;

export interface SavedPlayer {
  prefab: import('@dontstarve-web/prefab/characters').CharacterId;
  age?: import('../../packages/componets/src/age').AgeSave;
  shardId: string;
  transform: SavedTransform;
  /** inventory.lua OnSave of the player. */
  inventory: import('@dontstarve-web/prefab/saveRecord').PlayerInventorySave;
  /** builder.lua's buffered builds. */
  builder: { bufferedBuilds: { recipeId: string; skinId?: string }[] };
  stats?: {
    health: number;
    hunger: number;
    sanity: number;
    moisture?: number;
    /** temperature.lua OnSave `current`. */
    temperature?: number;
    /** temperature.lua OnSave `bellytemperaturedelta` and `bellytime`, while the player digests a hot or cold food. */
    belly?: { delta: number; time: number };
    penalty?: number;
    sanitySane?: boolean;
    sanityMode?: 0 | 1;
    /** debuffable.lua OnSave: each buff the player holds, by its debuff name. */
    debuffable?: import('../../packages/componets/src/debuffable').DebuffableSave<
      import('@dontstarve-web/prefab/saveRecord').HeldEntityRecord
    >;
  };
  /** player_common.lua OnSave `is_ghost`: the player resumes as a ghost on load. */
  ghost?: true;
  /** wortox.lua OnSave counters; the transient finishportalhoptask is not saved. */
  wortox?: import('../../packages/prefab/src/wortox').WortoxSave;
  /** woodie.lua onsave, and his wereness and wereeater components' records. */
  woodie?: Pick<
    import('@dontstarve-web/prefab/saveRecord').EntityPersistData,
    'isbeaver' | 'ismoose' | 'isgoose' | 'fullmoontriggered' | 'wereness' | 'wereeater'
  >;
  /** positionalwarp.lua OnSave: the points a backstep watch goes back through, in world units. */
  positionalwarp?: import('../../packages/componets/src/positionalwarp').PositionalWarpSaveData;
  /** bundler.lua OnSave: the wrap being bundled, and the bundling container's items when it has any. */
  bundler?: import('../../packages/componets/src/bundler').BundlerSave;
  /** skinner.lua OnSave: the base skin and clothing the player wears. */
  skinner?: import('../../packages/componets/src/skinner').SkinnerSave;
}

/** The project's JSON counterpart of a DST per-shard Session player file. */
export interface SavedPlayerSessionFile {
  player: SavedPlayer;
  migration?: { worldid: string; portalid: number; sessionid: string } | null;
}

export interface SaveDocument {
  format: 'three-roaming-save';
  schemaVersion: 1;
  gameVersion: string;
  session: { id: string; createdAt: string; playerFile?: string };
  snapshot: { id: string; parentId: string | null; savedAt: string; reason: string };
  world: {
    shardId: string;
    prefab: 'forest' | 'cave';
    seed?: string;
    elapsedSeconds: number;
    systems: {
      clock?: { day: number; phase: 'day' | 'dusk' | 'night' | 'full_moon'; phaseProgress: number };
      season?: { name: 'autumn' | 'winter' | 'spring' | 'summer'; daysRemaining: number };
      worldtemperature?: WorldTemperatureSaveData;
      weather?: WeatherSaveData;
      nightmareclock?: NightmareClockSaveData;
      /** Absent in saves made before the component: their farming soil has no nutrients. */
      farming_manager?: FarmingManagerSaveData;
      /** TheWorld.components.klaussackloot: what the next Loot Stash holds; absent in saves made before the component. */
      klaussackloot?: KlausSackLootSave;
      /** TheWorld.components.deerherding, once a herd has come: where it is and whether it grazes. */
      deerherding?: DeerHerdingSave;
      /** TheWorld.components.deerherdspawner: the herd's countdowns and members; a forest's only. */
      deerherdspawner?: DeerHerdSpawnerSave;
      /** TheWorld.components.worldsettingstimer: only the farming_manager's timer is ported. */
      worldsettingstimer?: WorldSettingsTimerSave<typeof LORDFRUITFLY_TIMERNAME>;
      /** clock.lua OnSave mooomphasecycle: one-based index into the 20-step moon cycle. */
      moon?: { mooomphasecycle: number };
      random?: { algorithm: 'xoshiro128ss'; state: number[] };
    };
    map: {
      kind: 'generated';
      /** Missing cells use this tile; omitted in legacy forest saves. */
      defaultTileId?: number;
      tiles?: TurfTileSave[];
      generator: {
        id: string;
        seed?: string;
        options: { size: number; moonTreeCount: number; moonTreeExclusionRadiusSquared: number };
      };
      /** TheWorld.topology: each node's centre, NODE_TYPE and tags, and the map's per-tile node IDs. */
      topology?: import('@dontstarve-web/prefab/topology').TopologySave;
    };
    entities: Record<string, EntitySaveRecord[]>;
  };
  players: { local: SavedPlayer };
}
