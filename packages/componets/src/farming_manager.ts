import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import type { EventEmitter, ReadonlySignal } from '../../signals/src';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { EntityQuery, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { TurfMap } from '../../prefab/src/turfMap';
import type { WorldEvents } from '../../prefab/src/worldContext';
import { DataGrid, type DataGridEntry } from './datagrid';
import type { FarmSoilDrinker } from './farmsoildrinker';
import { LORDFRUITFLY_CONFIG } from '../../prefab/src/generated/lordfruitfly.schema';
import { ComponentTimer, type TimerSnapshot } from './timer';
import type { WorldSettingsTimer } from './worldsettingstimer';

/** tuning.lua STARTING_NUTRIENTS_MIN / _MAX. */
const STARTING_NUTRIENTS_MIN = 20;
const STARTING_NUTRIENTS_MAX = 40;
/** tuning.lua SOIL_MOISTURE_UPDATE_TIME. */
const SOIL_MOISTURE_UPDATE_TIME = 5;
// Lua 32-37
const SOIL_RAIN_MOD = 1.5;
const MIN_DRYING_TEMP = 0;
const MAX_DRYING_TEMP = 70;
const SOIL_MIN_TEMP_DRY_RATE = 0;
const SOIL_MAX_TEMP_DRY_RATE = -0.05;
const MAX_SOIL_MOISTURE = 100;
// Lua 52
export const LORDFRUITFLY_TIMERNAME = 'lordfruitfly_spawntime';
/** tuning.lua LORDFRUITFLY_*: when the lord comes, and how many ripe crops around one call it. */
const LORDFRUITFLY = LORDFRUITFLY_CONFIG.spawner;
/** Where a lord is spawned to land from. */
const LORDFRUITFLY_HEIGHT = dstUnitsToWorld(20);
// Lua 217
const FRUITFLYSPAWNER_MUST_TAGS = ['fruitflyspawner'];

/** The amounts of the three nutrients: growth formula, compost and manure. */
export type Nutrients = [n1: number, n2: number, n3: number];

/** The nutrients_overlay inst of a farming soil tile. */
export interface NutrientsOverlay {
  UpdateOverlay(inst: this, n1: number, n2: number, n3: number): void;
  UpdateMoisture(inst: this, percent: number): void;
  remove(): void;
}

/** The lordfruitfly inst as its spawner sets it down. */
interface LandingFly {
  setPosition(x: number, y: number, z: number): void;
  readonly physics: { Teleport(): void };
  readonly sg: { goToState(name: 'land'): void };
}

type SoilDrinker = PrefabInstance & { readonly components: { readonly farmsoildrinker: FarmSoilDrinker } };

/** TheWorld as the manager reaches it. */
export interface FarmingWorld {
  readonly map: Pick<TurfMap, 'cellRange' | 'cellsOfTile' | 'GetTileCoordsAtPoint' | 'underTileAtCell'>;
  /** WORLD_TILES.FARMING_SOIL and the map's tile size. */
  readonly farmingSoilTile: number;
  readonly tileSize: number;
  readonly worldEvents: EventEmitter<WorldEvents>;
  /** TheWorld.state.wetness, israining (a preciptype of rain) and precipitationrate. */
  readonly state: {
    readonly wetness: ReadonlySignal<number>;
    readonly preciptype: ReadonlySignal<string>;
    readonly precipitationRate: ReadonlySignal<number>;
  };
  GetTemperatureAtXZ(x: number, z: number): number;
  /** SpawnPrefab("nutrients_overlay") at a tile's centre. */
  spawnOverlay(position: Vector3): NutrientsOverlay;
  /** TheWorld.components.worldsettingstimer, which times and saves the lord of the fruit flies. */
  readonly worldsettingstimer: WorldSettingsTimer<typeof LORDFRUITFLY_TIMERNAME>;
  readonly TheSim: Pick<EntityQuery, 'FindEntities' | 'FindFirstEntityWithTag'>;
  /** EntityScript:IsNearPlayer. */
  IsNearPlayer(inst: PrefabInstance, range: number, isalive: boolean): boolean;
  /** SpawnPrefab("lordfruitfly") at a point. */
  spawnLordFruitFly(position: Vector3): LandingFly;
}

/** farming_manager.lua OnSave, version 2: the encoded nutrients and the moisture of each tile. */
export interface FarmingManagerSaveData {
  nutrientgrid: DataGridEntry<number>[];
  moisturegrid: DataGridEntry<number>[];
  /** No timer runs: the lord comes to the next farm that ripens. OnLoad takes a save without it as such, as Lua does. */
  lordfruitfly_queued_spawn?: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
/** GetRandomMinMax. */
const GetRandomMinMax = (min: number, max: number) => min + Math.random() * (max - min);
/** BitOp rounds a fraction to the nearest integer before it masks. */
const toByte = (n: number) => Math.round(n) & 0xff;

/** Lua 88-90 */
function EncodeNutrients(n1: number, n2: number, n3: number): number {
  return (toByte(n1) << 16) + (toByte(n2) << 8) + toByte(n3);
}

/** Lua 92-94 */
function DecodeNutrients(nutrients: number): Nutrients {
  return [(nutrients >> 16) & 0xff, (nutrients >> 8) & 0xff, nutrients & 0xff];
}

/**
 * Lua 25-621: components/farming_manager.lua, the nutrients and moisture of the world's farming soil. The tile under the
 * soil (undertile) is the TurfMap's, which writes and clears it with the tile itself.
 */
export class FarmingManager {
  private readonly inst: FarmingWorld;
  /** The soil's nutrients, kept when the soil is dug up. */
  private readonly _nutrientgrid: DataGrid<number>;
  private readonly _moisturegrid: DataGrid<number>;
  private readonly _drinkersgrid: DataGrid<Set<SoilDrinker>>;
  /** The overlay entity of each farming soil tile. */
  private readonly _overlaygrid: DataGrid<NutrientsOverlay>;
  private readonly refreshTimer: ComponentTimer;
  /** The periodic task that refreshes the soil's moisture. */
  readonly refresh: ReadonlySignal<TimerSnapshot>;
  private readonly listeners: (() => void)[];

  constructor(inst: FarmingWorld) {
    // Lua 43
    this.inst = inst;
    // Lua 78: TUNING.SPAWN_LORDFRUITFLY is on.
    inst.worldsettingstimer.AddTimer(LORDFRUITFLY_TIMERNAME, LORDFRUITFLY.respawnTime, true, () =>
      this.OnFruitFlyTimerFinished(),
    );
    // Lua 86
    this.StartFruitFlyTimer(LORDFRUITFLY.initialTime);
    // Lua 127-137: InitializeDataGrids, on "worldmapsetsize". The map already has its size.
    const { min, max } = inst.map.cellRange();
    const size = max - min;
    this._nutrientgrid = new DataGrid(size, size, min);
    this._moisturegrid = new DataGrid(size, size, min);
    this._drinkersgrid = new DataGrid(size, size, min);
    this._overlaygrid = new DataGrid(size, size, min);
    this.refreshTimer = new ComponentTimer(() => {
      this.refreshTimer.start(SOIL_MOISTURE_UPDATE_TIME);
      this._RefreshSoilMoisture(SOIL_MOISTURE_UPDATE_TIME);
    });
    this.refresh = this.refreshTimer.snapshot;
    this.refreshTimer.start(SOIL_MOISTURE_UPDATE_TIME);
    this.listeners = [
      // Lua 612
      inst.worldEvents.on('onterraform', data => this.OnTerraform(data)),
      // Lua 613
      inst.worldEvents.on('ms_registersoildrinker', m => this.OnRegisterSoilDrinker(m as SoilDrinker)),
      // Lua 614
      inst.worldEvents.on('ms_unregistersoildrinker', m => this.OnRemoveSoilDrinker(m as SoilDrinker)),
      // Lua 615
      inst.worldEvents.on('ms_fruitflyspawneractive', data => this.OnFruitFlySpawnerActive(data)),
      // Lua 616
      inst.worldEvents.on('ms_lordfruitflykilled', () => this.StartFruitFlyTimer(LORDFRUITFLY.respawnTime)),
      // Lua 617
      inst.worldEvents.on('ms_oncroprotted', () => this.AdvanceFruitFlyTimer(LORDFRUITFLY.cropRottedAdvance)),
    ];
    // Not ported (Lua 619): only weed_forgetmelots of weed_defs' four weeds is ported; no season day counts.
    // self:WatchWorldState("season", OnSeasonChange)
  }

  /** Lua 66-68 */
  private OnFruitFlyTimerFinished(): void {
    this.inst.worldEvents.emit('ms_fruitflytimerfinished', undefined);
  }

  /** Lua 70-72 */
  private StopFruitFlyTimer(): void {
    this.inst.worldsettingstimer.StopTimer(LORDFRUITFLY_TIMERNAME);
  }

  /** Lua 74-77 */
  private StartFruitFlyTimer(time: number): void {
    this.StopFruitFlyTimer();
    this.inst.worldsettingstimer.StartTimer(LORDFRUITFLY_TIMERNAME, time);
  }

  /** Lua 80-84 */
  private AdvanceFruitFlyTimer(time: number): void {
    const { worldsettingstimer } = this.inst;
    if (worldsettingstimer.ActiveTimerExists(LORDFRUITFLY_TIMERNAME)) {
      worldsettingstimer.SetTimeLeft(
        LORDFRUITFLY_TIMERNAME,
        Math.max(0, worldsettingstimer.GetTimeLeft(LORDFRUITFLY_TIMERNAME)! - time),
      );
    }
  }

  /** Lua 96-125 */
  private SetSoilMoisture(index: number, soil_moisture: number): void {
    const prev_moisture = this._moisturegrid.GetDataAtIndex(index);
    const new_moisture = clamp(soil_moisture, this.inst.state.wetness.value, MAX_SOIL_MOISTURE);

    if (prev_moisture !== new_moisture) {
      this._moisturegrid.SetDataAtIndex(index, new_moisture);

      const nutrients_overlay = this._overlaygrid.GetDataAtIndex(index);
      if (nutrients_overlay !== undefined) {
        nutrients_overlay.UpdateMoisture(nutrients_overlay, soil_moisture / MAX_SOIL_MOISTURE);
      }

      // Only going from 0 to non-0 and vice versa is reported.
      if (new_moisture === 0 || prev_moisture === 0) {
        const soil_drinkers = this._drinkersgrid.GetDataAtIndex(index);
        if (soil_drinkers !== undefined) {
          // A drinker's callback may remove it, or replace it with another plant.
          for (const obj of [...soil_drinkers]) {
            obj.components.farmsoildrinker.OnSoilMoistureStateChange(new_moisture > 0, (prev_moisture ?? 0) > 0);
            if (new_moisture === 0) {
              obj.removeTag('wildfireprotected');
            } else if (prev_moisture === 0) {
              obj.addTag('wildfireprotected');
            }
          }
        }
      }
    }
  }

  /** Lua 144-181 */
  private OnTerraform({ x, y, tile }: Pick<WorldEvents['onterraform'], 'x' | 'y' | 'tile'>, isloading = false): void {
    const index = this._nutrientgrid.GetIndex(x, y);
    const nutrients = this._nutrientgrid.GetDataAtIndex(index);
    const soilmoisture = this._moisturegrid.GetDataAtIndex(index);
    let nutrients_overlay = this._overlaygrid.GetDataAtIndex(index);

    if (tile === this.inst.farmingSoilTile) {
      if (!isloading) {
        if (nutrients === undefined) {
          this.SetTileNutrients(
            x,
            y,
            GetRandomMinMax(STARTING_NUTRIENTS_MIN, STARTING_NUTRIENTS_MAX),
            GetRandomMinMax(STARTING_NUTRIENTS_MIN, STARTING_NUTRIENTS_MAX),
            GetRandomMinMax(STARTING_NUTRIENTS_MIN, STARTING_NUTRIENTS_MAX),
          );
        }
        // Lua 163: undertile:SetTileUnderneath is TurfMap.plow's.
      }

      if (nutrients_overlay === undefined) {
        nutrients_overlay = this.inst.spawnOverlay(this.tileCenterPoint(x, y));
        nutrients_overlay.UpdateOverlay(nutrients_overlay, ...this.GetTileNutrients(x, y));
        this._overlaygrid.SetDataAtIndex(index, nutrients_overlay);
      }
      this.SetSoilMoisture(index, soilmoisture ?? this.inst.state.wetness.value);
    } else {
      // Lua 174: undertile:ClearTileUnderneath is TurfMap.setTile's and dig's.
      this._moisturegrid.SetDataAtIndex(index, undefined);
      if (nutrients_overlay !== undefined) {
        nutrients_overlay.remove();
        this._overlaygrid.SetDataAtIndex(index, undefined);
      }
    }
  }

  /** Map:GetTileCenterPoint. */
  private tileCenterPoint(x: number, y: number): Vector3 {
    const { tileSize } = this.inst;
    return new Vector3((x + 0.5) * tileSize, 0, (y + 0.5) * tileSize);
  }

  /** Lua 183-192 */
  private OnRemoveSoilDrinker(drinker: SoilDrinker): void {
    const { x, y, z } = drinker.getPosition();
    const index = this._drinkersgrid.GetIndex(...this.inst.map.GetTileCoordsAtPoint(x, y, z));
    const soil_drinkers = this._drinkersgrid.GetDataAtIndex(index);
    if (soil_drinkers !== undefined) {
      soil_drinkers.delete(drinker);
      if (soil_drinkers.size === 0) {
        this._drinkersgrid.SetDataAtIndex(index, undefined);
      }
    }
  }

  /** Lua 194-215 */
  private OnRegisterSoilDrinker(drinker: SoilDrinker): void {
    const { x, y, z } = drinker.getPosition();
    const index = this._drinkersgrid.GetIndex(...this.inst.map.GetTileCoordsAtPoint(x, y, z));
    let soil_drinkers = this._drinkersgrid.GetDataAtIndex(index);
    if (soil_drinkers === undefined) {
      soil_drinkers = new Set();
      this._drinkersgrid.SetDataAtIndex(index, soil_drinkers);
    }

    soil_drinkers.add(drinker);

    let soilmoisture = this._moisturegrid.GetDataAtIndex(index);
    if (soilmoisture === undefined) {
      soilmoisture = this.inst.state.wetness.value;
      this._moisturegrid.SetDataAtIndex(index, soilmoisture);
    }

    if (soilmoisture > 0) {
      drinker.addTag('wildfireprotected');
    }

    drinker.ListenForEvent('onremove', () => this.OnRemoveSoilDrinker(drinker));
  }

  /** Lua 217-236 */
  private OnFruitFlySpawnerActive(data: WorldEvents['ms_fruitflyspawneractive']): void {
    const { TheSim, worldsettingstimer } = this.inst;
    // Lua 219
    const { plant } = data;
    // Lua 220-222: TUNING.SPAWN_LORDFRUITFLY is on.
    if (
      plant.IsAsleep() ||
      worldsettingstimer.ActiveTimerExists(LORDFRUITFLY_TIMERNAME) ||
      TheSim.FindFirstEntityWithTag('lordfruitfly') !== undefined ||
      (data.check_others === true && !this.inst.IsNearPlayer(plant, dstUnitsToWorld(15), true))
    ) {
      return;
    }
    // Lua 223-224
    const { x, z } = plant.getPosition();
    const ents = TheSim.FindEntities(
      plant.getPosition(),
      dstUnitsToWorld(LORDFRUITFLY.radius),
      FRUITFLYSPAWNER_MUST_TAGS,
    );
    // Lua 225-230
    if (ents.length >= LORDFRUITFLY.count) {
      const lordfruitfly = this.inst.spawnLordFruitFly(new Vector3(x, 0, z));
      lordfruitfly.setPosition(x, LORDFRUITFLY_HEIGHT, z);
      lordfruitfly.physics.Teleport();
      lordfruitfly.sg.goToState('land');
      return;
    }
    // Lua 231-235
    if (data.check_others) {
      for (const ent of ents) {
        this.OnFruitFlySpawnerActive({ plant: ent, check_others: false });
      }
    }
  }

  // Not ported (Lua 238-293): only weed_forgetmelots of weed_defs' four weeds is ported; no season day counts.
  // local FIND_SOIL_TAG = {"soil"}
  // local WEIGHTED_SEED_TABLE = require("prefabs/weed_defs").weighted_seed_table
  //
  // local function TrySpawnWeed(x, y)
  //   local nutrients_overlay = _overlaygrid:GetDataAtPoint(x, y)
  //   if nutrients_overlay ~= nil and nutrients_overlay:IsValid() then
  //     local half_tile = TILE_SCALE * 0.9 / 2
  //
  //     local in_soil, spawn_x, spawn_y, spawn_z
  //
  //     local _x, _y, _z = nutrients_overlay.Transform:GetWorldPosition()
  //     local soils = TheSim:FindEntities(_x, _y, _z, half_tile, FIND_SOIL_TAG)
  //     if #soils > 0 then
  //       local soil = soils[#soils == 1 and 1 or math.random(#soils)]
  //       spawn_x, spawn_y, spawn_z = soil.Transform:GetWorldPosition()
  //       soil:Remove()
  //       in_soil = true
  //     else
  //       for i = 1, 4 do
  //         local offset_x, offset_z = GetRandomMinMax(-half_tile, half_tile), GetRandomMinMax(-half_tile, half_tile)
  //         if TheWorld.Map:CanTillSoilAtPoint(_x + offset_x, 0, _z + offset_z) then
  //           spawn_x, spawn_y, spawn_z = _x + offset_x, 0, _z + offset_z
  //           TheWorld.Map:CollapseSoilAtPoint(spawn_x, spawn_y, spawn_z)
  //           break
  //         end
  //       end
  //     end
  //
  //     if spawn_x ~= nil then
  //       local new_weed = SpawnPrefab(weighted_random_choice(WEIGHTED_SEED_TABLE))
  //       new_weed.Transform:SetPosition(spawn_x, spawn_y, spawn_z)
  //       new_weed:PushEvent("on_planted", {in_soil = in_soil})
  //     end
  //   end
  // end
  //
  // local function OnSeasonChange(inst, season)
  //   _remaining_weed_spawns = {}
  //
  //   local weed_chance = TUNING.SEASONAL_WEED_SPAWN_CAHNCE[season]
  //   if weed_chance ~= nil and weed_chance > 0 then
  //     local spawn_window = TheWorld.state.remainingdaysinseason * 0.25
  //
  //     -- start updating weeds
  //     for index in pairs(_overlaygrid.grid) do
  //       if math.random() < weed_chance then
  //         table.insert(_remaining_weed_spawns, {loc = index, season_time = math.random() * spawn_window})
  //       end
  //     end
  //
  //     if #_remaining_weed_spawns > 0 then
  //       table.sort(_remaining_weed_spawns, function(a, b) return a.season_time > b.season_time end) -- sort descending so we can remove from the end of the array instead of the front
  //        _weed_spawning_task = TheWorld:DoPeriodicTask(TUNING.SEG_TIME, self._UpdateWeedSpawning)
  //     end
  //   end
  // end

  /** Lua 299-330 */
  _RefreshSoilMoisture(dt: number): void {
    const { state } = this.inst;
    const rain_rate = state.preciptype.value === 'rain' ? state.precipitationRate.value : 0;
    const world_wetness = state.wetness.value;

    for (const [index, soilmoisture] of [...this._moisturegrid.grid]) {
      if (soilmoisture < world_wetness) {
        // The soil is never dryer than the ground's wetness.
        this.SetSoilMoisture(index, world_wetness);
      } else {
        const [tx, ty] = this._moisturegrid.GetXYFromIndex(index);
        const { x, z } = this.tileCenterPoint(tx, ty);

        const world_temp = this.inst.GetTemperatureAtXZ(x, z);

        // Rain adds moisture by how hard it falls; otherwise the world's temperature may do some drying.
        const world_rate =
          rain_rate > 0
            ? rain_rate * SOIL_RAIN_MOD
            : SOIL_MIN_TEMP_DRY_RATE +
              ((clamp(world_temp, MIN_DRYING_TEMP, MAX_DRYING_TEMP) - MIN_DRYING_TEMP) /
                (MAX_DRYING_TEMP - MIN_DRYING_TEMP)) *
                (SOIL_MAX_TEMP_DRY_RATE - SOIL_MIN_TEMP_DRY_RATE);

        let obj_rate = 0;

        const soil_drinkers = this._drinkersgrid.GetDataAtIndex(index);

        if (soil_drinkers !== undefined) {
          for (const obj of soil_drinkers) {
            obj_rate = obj_rate + obj.components.farmsoildrinker.GetMoistureRate();
          }
        }
        this.SetSoilMoisture(index, soilmoisture + dt * (obj_rate + world_rate));
      }
    }
  }

  // Not ported (Lua 332-352): only weed_forgetmelots of weed_defs' four weeds is ported; no season day counts.
  // function self:_UpdateWeedSpawning()
  //   local season_time = inst.state.elapseddaysinseason + inst.state.time
  //   local world_width = inst.Map:GetSize()
  //
  //   for i = #_remaining_weed_spawns, 1, -1 do
  //     local data = _remaining_weed_spawns[i]
  //     if data.season_time < season_time then
  //       local y = math.floor(data.loc / world_width)
  //       local x = math.floor((data.loc / world_width - y) * world_width + 0.5)
  //       TrySpawnWeed(x, y)
  //       _remaining_weed_spawns[i] = nil
  //     else
  //       break
  //     end
  //   end
  //
  //   if #_remaining_weed_spawns == 0 and _weed_spawning_task ~= nil then
  //     _weed_spawning_task:Cancel()
  //     _weed_spawning_task = nil
  //   end
  // end

  /** Lua 355-362 */
  LongUpdate(dt: number): void {
    this._RefreshSoilMoisture(dt);
    // Not ported (Lua 359-361): only weed_forgetmelots of weed_defs' four weeds is ported; no season day counts.
    //   if _weed_spawning_task ~= nil then
    //     self:_UpdateWeedSpawning()
    //   end
  }

  /** Lua 368-382 */
  GetTileNutrients(x: number, y: number): Nutrients {
    const nutrients = this._nutrientgrid.GetDataAtPoint(x, y);

    if (nutrients !== undefined) {
      return DecodeNutrients(nutrients);
    }
    // Not ported (Lua 374-380): no tile definition of the source has `nutrients`.
    //     local tile_info = GetTileInfo(_map:GetTile(x, y))
    //     if tile_info then
    //         nutrients = tile_info.nutrients
    //         if nutrients then
    //             return unpack(nutrients)
    //         end
    //     end
    return [0, 0, 0];
  }

  /** Lua 384-392 */
  SetTileNutrients(x: number, y: number, n1: number, n2: number, n3: number): void {
    const nutrients = EncodeNutrients(n1, n2, n3);
    this._nutrientgrid.SetDataAtPoint(x, y, nutrients);

    const nutrients_overlay = this._overlaygrid.GetDataAtPoint(x, y);
    if (nutrients_overlay !== undefined) {
      nutrients_overlay.UpdateOverlay(nutrients_overlay, n1, n2, n3);
    }
  }

  /** Lua 394-398 */
  AddTileNutrients(x: number, y: number, nutrient1: number, nutrient2: number, nutrient3: number): true {
    const [_n1, _n2, _n3] = this.GetTileNutrients(x, y);
    this.SetTileNutrients(
      x,
      y,
      clamp(_n1 + nutrient1, 0, 100),
      clamp(_n2 + nutrient2, 0, 100),
      clamp(_n3 + nutrient3, 0, 100),
    );
    return true;
  }

  /**
   * Lua 400-455: takes `consume` from the tile and gives what it took back as the nutrients set in `restore`.
   * Returns whether the soil ran short; `test_only` takes nothing.
   */
  CycleNutrientsAtPoint(
    position: ReadonlyVector3,
    consume: Readonly<Nutrients> | undefined,
    restore?: readonly (boolean | undefined)[],
    test_only = false,
  ): boolean {
    const [x, y] = this.inst.map.GetTileCoordsAtPoint(position.x, position.y, position.z);
    const nutrients_overlay = this._overlaygrid.GetDataAtPoint(x, y);
    if (nutrients_overlay === undefined) {
      // The soil is depleted.
      return true;
    }

    const nutrients = this.GetTileNutrients(x, y);

    let depleted = false;
    if (consume !== undefined) {
      const updatenutrients: Nutrients = [0, 0, 0];
      let total_restore_count = 0;
      consume.forEach((count, n_type) => {
        const consumptioncount = Math.min(nutrients[n_type]!, count);
        updatenutrients[n_type]! -= consumptioncount;
        total_restore_count = total_restore_count + consumptioncount;
        depleted = depleted || consumptioncount !== count;
      });

      if (test_only) {
        return depleted;
      }

      if (restore !== undefined) {
        // The number of nutrient types to restore, and what each of them gets.
        const nutrients_to_restore_count = restore.filter(Boolean).length;
        const nutrient_restore_count = Math.floor(total_restore_count / nutrients_to_restore_count);

        // What does not divide evenly goes to a random type: an excess of 1 to the one drawn, of 2 to all others.
        const excess_restore_count = total_restore_count - nutrient_restore_count * nutrients_to_restore_count;
        let excess_restore_rand = 1 + Math.floor(Math.random() * nutrients_to_restore_count);

        for (let n_type = 0; n_type < 3; n_type++) {
          if (restore[n_type]) {
            updatenutrients[n_type]! += nutrient_restore_count;

            excess_restore_rand = excess_restore_rand - 1;
            if (
              (excess_restore_count === 1 && excess_restore_rand === 0) ||
              (excess_restore_count === 2 && excess_restore_rand !== 0)
            ) {
              updatenutrients[n_type]! += 1;
            }
          }
        }
      }

      this.AddTileNutrients(x, y, ...updatenutrients);
    }

    return depleted;
  }

  /** Lua 457-459 */
  GetTileBelowSoil(x: number, y: number): number | undefined {
    return this.inst.map.underTileAtCell(x, y);
  }

  /** Lua 461-470 */
  AddSoilMoistureAtPoint(position: ReadonlyVector3, moisture_delta: number): void {
    if (moisture_delta !== 0) {
      const index = this._overlaygrid.GetIndex(
        ...this.inst.map.GetTileCoordsAtPoint(position.x, position.y, position.z),
      );
      // A tile that is not used for farming needs no moisture.
      const nutrients_overlay = this._overlaygrid.GetDataAtIndex(index);
      if (nutrients_overlay !== undefined) {
        const soilmoisture = this._moisturegrid.GetDataAtIndex(index);
        this.SetSoilMoisture(index, (soilmoisture ?? this.inst.state.wetness.value) + moisture_delta);
      }
    }
  }

  /** Lua 472-475 */
  IsSoilMoistAtPoint(position: ReadonlyVector3): boolean {
    const soilmoisture = this._moisturegrid.GetDataAtPoint(
      ...this.inst.map.GetTileCoordsAtPoint(position.x, position.y, position.z),
    );
    return (soilmoisture !== undefined && soilmoisture > 0) || this.inst.state.wetness.value > 0;
  }

  /** Lua 482-497 */
  OnSave(): FarmingManagerSaveData {
    // Not ported (Lua 485-487): only weed_forgetmelots of weed_defs' four weeds is ported; no season day counts.
    //   if #_remaining_weed_spawns > 0 then
    //     data.remaining_weed_spawns = _remaining_weed_spawns
    //   end
    return {
      nutrientgrid: this._nutrientgrid.Save(),
      moisturegrid: this._moisturegrid.Save(),
      // Lua 492
      lordfruitfly_queued_spawn: !this.inst.worldsettingstimer.ActiveTimerExists(LORDFRUITFLY_TIMERNAME),
    };
  }

  // Not ported (Lua 499-528): the importer accepts version 2 saves only.
  // local function LoadVersion1Tiledata(data)
  //   if data.tile_data then
  //     local tile_id_conversion_map = TheWorld.tile_id_conversion_map
  //     for x, ylist in pairs(data.tile_data) do
  //       for y, entries in pairs(ylist) do
  //         local index = _nutrientgrid:GetIndex(x, y)
  //
  //         if entries.nutrients then
  //           _nutrientgrid:SetDataAtIndex(index, entries.nutrients)
  //         end
  //
  //         if entries.soilmoisture then
  //           _moisturegrid:SetDataAtIndex(index, entries.soilmoisture)
  //         end
  //
  //         local map_tile = _map:GetTile(x, y)
  //         if map_tile == WORLD_TILES.FARMING_SOIL then
  //           local undertile = entries.belowsoiltile
  //           if undertile then
  //             if tile_id_conversion_map then
  //               undertile = tile_id_conversion_map[undertile] or undertile
  //             end
  //             TheWorld.components.undertile:SetTileUnderneath(x, y, undertile)
  //           end
  //           OnTerraform(_world, {x = x, y = y, tile = map_tile}, true)
  //         end
  //       end
  //     end
  //   end
  // end

  /** Lua 530-543 */
  private LoadVersion2Tiledata(data: FarmingManagerSaveData): void {
    this._nutrientgrid.Load(data.nutrientgrid);
    this._moisturegrid.Load(data.moisturegrid);

    for (const [x, y] of this.inst.map.cellsOfTile(this.inst.farmingSoilTile)) {
      this.OnTerraform({ x, y, tile: this.inst.farmingSoilTile }, true);
    }
  }

  /** Lua 545-568 */
  OnLoad(data: FarmingManagerSaveData): void {
    this.LoadVersion2Tiledata(data);
    // Not ported (Lua 557-562): only weed_forgetmelots of weed_defs' four weeds is ported; no season day counts.
    //   if data.remaining_weed_spawns then
    //     _remaining_weed_spawns = data.remaining_weed_spawns
    //     if _weed_spawning_task == nil then
    //       _weed_spawning_task = TheWorld:DoPeriodicTask(TUNING.SEG_TIME, self._UpdateWeedSpawning)
    //     end
    //   end
    // Not ported (Lua 563-564): lordfruitfly_spawntime, which only saves older than worldsettingstimer have.
    //   if data.lordfruitfly_spawntime then
    //     StartFruitFlyTimer(data.lordfruitfly_spawntime)
    // Lua 565-567
    if (data.lordfruitfly_queued_spawn !== false) {
      this.StopFruitFlyTimer();
    }
  }

  // Not ported (Lua 575-606): no debug panel reads the component.
  // function self:GetDebugString()
  //   local s = ""
  //
  //   local target = ConsoleCommandPlayer()
  //   if target ~= nil and target.Transform ~= nil then
  //       local x, y = _map:GetTileCoordsAtPoint(target.Transform:GetWorldPosition())
  //
  //     local index = _overlaygrid:GetIndex(x, y)
  //     local nutrients_overlay = _overlaygrid:GetDataAtIndex(index)
  //
  //     if nutrients_overlay ~= nil then
  //       local soilmoisture = _moisturegrid:GetDataAtIndex(index)
  //       if soilmoisture ~= nil then
  //         local soil_drinkers = _drinkersgrid:GetDataAtIndex(index)
  //         s = s .. "M: ".. string.format("%.3f", soilmoisture) .. " (# " .. tostring(soil_drinkers ~= nil and GetTableSize(soil_drinkers) or 0) .. ")"
  //       end
  //         local _n1, _n2, _n3 = self:GetTileNutrients(x, y)
  //       s = s .. ", N: " .. tostring(_n1) .. ", " .. tostring(_n2) .. ", " .. tostring(_n3)
  //     else
  //       s = s .. "No data"
  //     end
  //     end
  //   local spawntime = _worldsettingstimer:GetTimeLeft(LORDFRUITFLY_TIMERNAME)
  //     if spawntime then
  //         s = s .. ", LotFF spawntime: "..string.format("%0.2f", spawntime)
  //   elseif TheSim:FindFirstEntityWithTag("lordfruitfly") then
  //     s = s .. ", LotFF spawned!"
  //   else
  //         s = s .. ", LotFF spawntime: spawn pending!"
  //     end
  //   return s
  // end

  dispose(): void {
    this.refreshTimer.stop();
    for (const stop of this.listeners) {
      stop();
    }
  }
}
