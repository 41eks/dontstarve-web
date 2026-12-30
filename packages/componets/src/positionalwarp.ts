import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** What SetMarker spawns: pocketwatch.lua's warp marker, whose HideMarker and ShowMarker are its own. */
export interface WarpMarker extends PrefabInstance {
  inuse?: boolean;
  HideMarker(): void;
  ShowMarker(): void;
  SetMarkerViewer?(viewer: PrefabInstance): void;
}

/** positionalwarp.lua OnSave. The positions are in world units. */
export interface PositionalWarpSaveData {
  history_x: number[];
  history_y: number[];
  history_z: number[];
  cur: number;
  back: number;
}

/** Lua 1-34: components/positionalwarp.lua `PositionalWarp`. The history is a ring buffer of 0-based indices. */
export class PositionalWarp {
  readonly inst: PrefabInstance;
  // Lua 4-7
  showmarker = false;
  markers: (WarpMarker | undefined)[] = [];
  private cur_marker = 0;
  private readonly marker_cache_size = 3;
  // Lua 9-16
  private history_x: number[] = [];
  private history_y: number[] = [];
  private history_z: number[] = [];
  private history_rollback_dist = 1;
  private readonly history_max = 60;
  private history_cur = 0;
  private history_back = 0;
  // Lua 18
  private readonly update_dist_sq = dstUnitsToWorld(2) ** 2;
  private updatetask?: EntityTask;
  private inittask?: EntityTask;

  constructor(inst: PrefabInstance) {
    this.inst = inst;
    // Lua 19
    this.updatetask = inst.DoPeriodicTask(0.1, () => this.CachePosition());
    // Lua 21
    this.inittask = inst.DoTaskInTime(0, () => {
      this.inittask = undefined;
      this.Reset();
    });
    // Lua 23-27
    for (let i = 0; i < this.history_max; i++) {
      this.history_x.push(0);
      this.history_y.push(0);
      this.history_z.push(0);
    }
  }

  /** Lua 31-41. */
  OnRemoveFromEntity(): void {
    this.updatetask?.Cancel();
    this.updatetask = undefined;
    // Lua's pending inittask would still run on the removed component; it has nothing to reset here.
    this.inittask?.Cancel();
    this.inittask = undefined;
    this.removeMarkers();
  }

  /** Lua 43-48. */
  OnRemoveEntity(): void {
    this.removeMarkers();
  }

  private removeMarkers(): void {
    const { markers } = this;
    // The onremove listener must not make a marker again, so the list goes first.
    this.markers = [];
    for (const v of markers) {
      v?.remove();
    }
  }

  /** Lua 50-59. */
  _MakeMarker(i: number, prefab: string): void {
    // Lua 51-53. Its onremove makes the replacement in Lua too, which this one then replaces.
    const old = this.markers[i];
    if (old !== undefined && old.isValid()) {
      this.markers[i] = undefined;
      old.remove();
    }
    // Lua 54
    const marker = SpawnPrefab(prefab, this.inst.getPosition().clone()) as WarpMarker | undefined;
    if (marker === undefined) {
      return;
    }
    this.markers[i] = marker;
    // Lua 55-57
    marker.SetMarkerViewer?.(this.inst);
    // Lua 58
    const { markers } = this;
    marker.ListenForEvent('onremove', () => {
      if (this.markers === markers && this.markers[i] === marker) {
        this.markers[i] = undefined;
        this._MakeMarker(i, prefab);
      }
    });
  }

  /** Lua 61-67. */
  SetMarker(prefab: string): void {
    for (let i = 0; i < this.marker_cache_size; i++) {
      this._MakeMarker(i, prefab);
    }
    this.UpdateMarker();
  }

  /** Lua 69-72. */
  SetWarpBackDist(num_cache_points: number): void {
    this.history_rollback_dist = num_cache_points;
    this.UpdateMarker();
  }

  /** Lua 74-95. */
  UpdateMarker(): void {
    // Lua 75
    if (this.markers[0] === undefined) {
      return;
    }
    // Lua 76
    const position = this.GetHistoryPosition(false);
    // Lua 77-80
    if (position === undefined || !this.showmarker) {
      for (const v of this.markers) {
        v?.HideMarker();
      }
      return;
    }
    // Lua 82-84
    let marker = this.markers[this.cur_marker];
    if (!marker?.inuse || marker.getPosition().distanceToSquared(position) > dstUnitsToWorld(0.1) ** 2) {
      // Lua 85-91
      marker?.HideMarker();
      this.cur_marker = (this.cur_marker + 1) % this.marker_cache_size;
      marker = this.markers[this.cur_marker];
      marker?.setPosition(position.x, position.y, position.z);
      marker?.ShowMarker();
    }
  }

  /** Lua 97-122. */
  CachePosition(): void {
    // Lua 98
    if (this.inst.sg === undefined || this.inst.sg.hasStateTag('jumping')) {
      return;
    }
    // Lua 102-105
    const position = this.inst.getPosition();
    if (position.distanceToSquared(this.historyAt(this.history_cur)) > this.update_dist_sq) {
      // Not ported (Lua 107-109): no vault or wagpunk arena is ported, so teleporting is always permitted.
      //   if not IsTeleportingPermittedFromPointToPoint(x, y, z, x, y, z) then return end
      // Lua 111-114
      this.history_cur = (this.history_cur + 1) % this.history_max;
      if (this.history_cur === this.history_back) {
        this.history_back = (this.history_back + 1) % this.history_max;
      }
      // Lua 115-119
      this.setHistory(this.history_cur, position.x, position.y, position.z);
      this.UpdateMarker();
    }
  }

  private historyAt(index: number): Vector3 {
    return new Vector3(this.history_x[index], this.history_y[index], this.history_z[index]);
  }

  private setHistory(index: number, x: number, y: number, z: number): void {
    this.history_x[index] = x;
    this.history_y[index] = y;
    this.history_z[index] = z;
  }

  /** Lua 124-143. */
  GetHistoryPosition(rewind: boolean): Vector3 | undefined {
    // Lua 125
    if (this.history_cur === this.history_back) {
      return undefined;
    }
    // Lua 129-135
    let cur = this.history_cur;
    for (let i = 1; i <= this.history_rollback_dist; i++) {
      if (cur === this.history_back) {
        break;
      }
      cur = (cur - 1 + this.history_max) % this.history_max;
    }
    // Lua 137-140
    if (rewind) {
      this.history_cur = cur;
      this.UpdateMarker();
    }
    // Lua 142
    return this.historyAt(cur);
  }

  /** Lua 145-156. */
  Reset(): void {
    const { x, y, z } = this.inst.getPosition();
    // Lua 148-149. Not ported (Lua 150-152): a place that refuses teleporting, which no ported world has.
    this.setHistory(0, x, y, z);
    // Lua 153-155
    this.history_cur = 0;
    this.history_back = 0;
    this.UpdateMarker();
  }

  /** Lua 158-161. */
  EnableMarker(enable: boolean): void {
    this.showmarker = enable;
    this.UpdateMarker();
  }

  /** Lua 163-171. */
  OnSave(): PositionalWarpSaveData {
    return {
      history_x: [...this.history_x],
      history_y: [...this.history_y],
      history_z: [...this.history_z],
      cur: this.history_cur,
      back: this.history_back,
    };
  }

  /** Lua 173-186. The shard loader drops the record of a player that changed shards (inst.migration). */
  OnLoad(data: PositionalWarpSaveData | undefined): void {
    if (data === undefined) {
      return;
    }
    // Lua 175-179
    this.history_x = [...data.history_x];
    this.history_y = [...data.history_y];
    this.history_z = [...data.history_z];
    this.history_cur = data.cur;
    this.history_back = data.back;
    // Lua 181-184
    this.inittask?.Cancel();
    this.inittask = undefined;
  }

  // Not ported (Lua 188-190): GetDebugString.
}
