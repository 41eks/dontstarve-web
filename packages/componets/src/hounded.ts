import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { WorldSeason } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { FindValidPositionByFan, PI2 } from '../../behaviours/src/simutil';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** What hounded.lua reads of TheWorld, and SpawnPrefab with the position it is teleported to. */
export interface HoundedWorld {
  /** TheWorld.has_ocean: the forest's. */
  readonly has_ocean: boolean;
  /** TheWorld.state's season. */
  getSeason(): WorldSeason;
  /** _activeplayers. */
  getPlayers(): readonly PrefabInstance[];
  /** Map:IsAboveGroundAtPoint(x, y, z, allow_water). */
  isAboveGroundAtPoint(point: Vector3, allow_water: boolean): boolean;
  /** Map:IsPointNearHole. */
  isPointNearHole(point: Vector3): boolean;
  /** SpawnPrefab: undefined for a prefab that is not ported. */
  spawnPrefab(prefab: string, position: Vector3): PrefabInstance | undefined;
}

/** The prefabs of hounded:SetSpawnData. */
export interface HoundedSpawnData {
  readonly base_prefab: string;
  readonly winter_prefab: string;
  readonly summer_prefab: string;
}

// Lua 19
const SPAWN_DIST = dstUnitsToWorld(30);
/** TUNING.HOUND_SPECIAL_CHANCE */
const HOUND_SPECIAL_CHANCE = [
  { minday: 0, chance: 0 },
  { minday: 15, chance: 0.1 },
  { minday: 30, chance: 0.2 },
  { minday: 50, chance: 0.333 },
  { minday: 75, chance: 0.5 },
] as const;
/** prefabs/cave.lua wormspawn. */
export const WORM_SPAWN: HoundedSpawnData = { base_prefab: 'worm', winter_prefab: 'worm', summer_prefab: 'worm' };

/**
 * components/hounded.lua: only SummonSpawn, with which a warglet's howl calls hounds. Not ported: the attacks
 * themselves (planning, warnings and waves, Lua 110-342 and 437 onwards, with their saves), their warglet upgrade
 * (upgrade_spawn), and the winter and summer variant switches, which world settings turn off.
 */
export class Hounded {
  private readonly world: HoundedWorld;
  // Lua 44-49
  private _spawndata: HoundedSpawnData = {
    base_prefab: 'hound',
    winter_prefab: 'icehound',
    summer_prefab: 'firehound',
  };

  constructor(world: HoundedWorld) {
    this.world = world;
  }

  // Lua 711-713
  SetSpawnData(data: HoundedSpawnData): void {
    this._spawndata = data;
  }

  // Lua 110-116
  private GetAveragePlayerAgeInDays(): number {
    const players = this.world.getPlayers();
    const sum = players.reduce((days, v) => days + v.components.age!.GetAgeInDays(), 0);
    return sum > 0 ? sum / players.length : 0;
  }

  // Lua 347-376
  private GetSpawnPoint(pt: Vector3, radius_override = SPAWN_DIST): Vector3 | undefined {
    const { world } = this;
    // With an ocean, NoHoles asks about the point of the call; without one FindWalkableOffset asks about each candidate.
    // Not ported (Lua 364-366): FindNearbyLand for a point over a cave's void, and the walls check_los asks for.
    const found = FindValidPositionByFan(Math.random() * PI2, radius_override, 12, offset => {
      const at = new Vector3(pt.x + offset.x, pt.y + offset.y, pt.z + offset.z);
      return world.isAboveGroundAtPoint(at, world.has_ocean) && !world.isPointNearHole(world.has_ocean ? pt : at);
    });
    return found && new Vector3(pt.x + found.offset.x, 0, pt.z + found.offset.z);
  }

  // Lua 378-389
  private GetSpecialSpawnChance(): number {
    const day = this.GetAveragePlayerAgeInDays();
    let chance = 0;
    for (const v of HOUND_SPECIAL_CHANCE) {
      if (day > v.minday) {
        chance = v.chance;
      } else {
        return chance;
      }
    }
    return this.world.getSeason() === 'summer' ? chance * 1.5 : chance;
  }

  // Lua 391-408
  private GetSpawnPrefab(): string {
    const do_seasonal_spawn = Math.random() < this.GetSpecialSpawnChance();
    const { base_prefab, winter_prefab, summer_prefab } = this._spawndata;
    if (do_seasonal_spawn) {
      const season = this.world.getSeason();
      return season === 'winter' || season === 'spring' ? winter_prefab : summer_prefab;
    }
    return base_prefab;
  }

  // Lua 410-435, 793-796. Not ported (Lua 416-421): hounded_overridelocation, the worm boss's.
  /** A hound near `pt`, at `radius_override` world units from it. */
  SummonSpawn(pt: Vector3, radius_override?: number): PrefabInstance | undefined {
    const spawn_pt = this.GetSpawnPoint(pt, radius_override);
    if (spawn_pt !== undefined) {
      const spawn = this.world.spawnPrefab(this.GetSpawnPrefab(), spawn_pt);
      if (spawn !== undefined) {
        spawn.FacePoint(pt);
        if (spawn.components.spawnfader !== undefined) {
          spawn.components.spawnfader.FadeIn();
        }
        return spawn;
      }
    }
    return undefined;
  }
}
