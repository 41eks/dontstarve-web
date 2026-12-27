import { Vector3 } from 'three';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';

/** RampingSpawner:OnSave: the entity ids stand for the GUIDs of the spawns outside. */
export interface RampingSpawnerSave {
  current_wave: number;
  wave_num: number;
  spawning_on: boolean;
  spawns?: string[];
}

const Lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Lua 3-26: components/rampingspawner.lua, waves that grow each time the last one is spawned out.
 * NOTE - RampingSpawner must be hooked into a brain properly to function! Look @ Dragonfly.
 */
export class RampingSpawner<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  // Lua 6-8
  spawn_prefab = 'lavae';
  readonly spawns = new Set<PrefabInstance>();
  num_spawns = 0;
  // Lua 10-15
  current_wave = 0;
  wave_num = 0;
  min_wave = 4;
  max_wave = 10;
  waves_to_max = 6;
  wave_time = 30;
  // Lua 17-18
  spawning_on = false;
  SpawnTask?: EntityTask;

  getspawnposfn?: (inst: Inst) => Vector3;
  getspawnrotfn?: (inst: Inst) => number;
  onstartfn?: (inst: Inst) => void;
  onstopfn?: (inst: Inst) => void;
  /** SpawnPrefab(self.spawn_prefab) and its Transform:SetPosition, one write. */
  private readonly SpawnPrefab: (prefab: string, position: Vector3) => PrefabInstance;

  constructor(inst: Inst, SpawnPrefab: (prefab: string, position: Vector3) => PrefabInstance) {
    // Lua 4
    this.inst = inst;
    this.SpawnPrefab = SpawnPrefab;
  }

  // Lua 20-22
  private readonly _ondeathfn = (spawn: PrefabInstance): void => this.OnSpawnDeath(spawn);
  // Lua 23-25
  private readonly _onremovefn = (spawn: PrefabInstance): void => this.StopTrackingSpawn(spawn);

  /** Lua 28-34. */
  OnRemoveFromEntity(): void {
    // Lua 29-32
    if (this.SpawnTask !== undefined) {
      this.SpawnTask.Cancel();
      this.SpawnTask = undefined;
    }
    // Lua 33
    this.Reset();
  }

  /** Lua 36-44. */
  StopTrackingSpawn(spawn: PrefabInstance): void {
    // Lua 37
    if (this.spawns.has(spawn)) {
      // Lua 38-40
      this.inst.RemoveEventCallback('inevitabledeath', this._ondeathfn, spawn);
      this.inst.RemoveEventCallback('death', this._ondeathfn, spawn);
      this.inst.RemoveEventCallback('onremove', this._onremovefn, spawn);
      // Lua 41-42
      this.spawns.delete(spawn);
      this.num_spawns = this.num_spawns - 1;
    }
  }

  /** Lua 46-49. */
  OnSpawnDeath(spawn: PrefabInstance): void {
    // Lua 47-48
    this.StopTrackingSpawn(spawn);
    this.inst.PushEvent('rampingspawner_death', { remaining_spawns: this.num_spawns });
  }

  /** Lua 51-59. */
  TrackSpawn(spawn: PrefabInstance): void {
    // Lua 52
    if (!this.spawns.has(spawn)) {
      // Lua 53-55
      this.inst.ListenForEvent('inevitabledeath', this._ondeathfn, spawn);
      this.inst.ListenForEvent('death', this._ondeathfn, spawn);
      this.inst.ListenForEvent('onremove', this._onremovefn, spawn);
      // Lua 56-57
      this.spawns.add(spawn);
      this.num_spawns = this.num_spawns + 1;
    }
  }

  /** Lua 61-63. */
  GetCurrentWave(): number {
    // Lua 62
    return this.current_wave;
  }

  /** Lua 65-67. */
  GetWaveSize(): number {
    // Lua 66
    return Math.floor(Lerp(this.min_wave, this.max_wave, this.wave_num / this.waves_to_max));
  }

  /** Lua 69-72. */
  DoWave(): void {
    // Lua 70-71
    this.wave_num = this.wave_num + 1;
    this.current_wave = this.current_wave + this.GetWaveSize();
  }

  /** Lua 74-79. */
  GetSpawnPos(): Vector3 {
    // Lua 75-77
    if (this.getspawnposfn) {
      return this.getspawnposfn(this.inst);
    }
    // Lua 78
    return this.inst.getPosition();
  }

  /** Lua 81-86. */
  GetSpawnRot(): number {
    // Lua 82-84
    if (this.getspawnrotfn) {
      return this.getspawnrotfn(this.inst);
    }
    // Lua 85
    return this.inst.rotation;
  }

  /** Lua 88-91. */
  private readonly _OnSpawnTask = (): void => {
    // Lua 89-90
    this.SpawnTask = undefined;
    this.DoWave();
  };

  /** Lua 93-109. */
  SpawnEntity(): void {
    // Lua 94, 98
    const spawn = this.SpawnPrefab(this.spawn_prefab, this.GetSpawnPos());
    // Lua 96
    this.TrackSpawn(spawn);
    // Lua 99-101
    spawn.setRotation(this.GetSpawnRot());
    this.current_wave = this.current_wave - 1;
    this.inst.PushEvent('rampingspawner_spawn', { newent: spawn });
    // Lua 103
    if (this.GetCurrentWave() <= 0 && this.IsActive()) {
      // Lua 104-106
      if (this.SpawnTask !== undefined) {
        this.SpawnTask.Cancel();
      }
      // Lua 107
      this.SpawnTask = this.inst.DoTaskInTime(this.wave_time, this._OnSpawnTask);
    }
  }

  /** Lua 111-113. */
  IsActive(): boolean {
    // Lua 112
    return this.spawning_on;
  }

  /** Lua 115-126. */
  Start(): void {
    // Lua 116-118
    if (this.IsActive()) {
      return;
    }
    // Lua 119-120
    this.DoWave();
    this.spawning_on = true;
    // Lua 122-124
    this.onstartfn?.(this.inst);
  }

  /** Lua 128-142. */
  Stop(): void {
    // Lua 129-131
    if (!this.IsActive()) {
      return;
    }
    // Lua 133-137
    this.spawning_on = false;
    if (this.SpawnTask !== undefined) {
      this.SpawnTask.Cancel();
      this.SpawnTask = undefined;
    }
    // Lua 139-141
    this.onstopfn?.(this.inst);
  }

  /** Lua 144-149. */
  Reset(): void {
    // Lua 145-148
    this.current_wave = 0;
    for (const k of [...this.spawns]) {
      this.StopTrackingSpawn(k);
    }
  }

  /** Lua 151-170. */
  OnSave(): RampingSpawnerSave {
    // Lua 155-162: data.spawns stays nil without spawns; one that does not persist has no record to find.
    const spawns = [...this.spawns].flatMap(k => (k.entityId === undefined ? [] : [k.entityId]));
    // Lua 164-168
    return {
      current_wave: this.current_wave,
      wave_num: this.wave_num,
      spawning_on: this.spawning_on,
      ...(spawns.length > 0 ? { spawns } : {}),
    };
  }

  /** Lua 172-179. */
  OnLoad(data: RampingSpawnerSave | undefined): void {
    if (!data) {
      return;
    }
    // Lua 173-174
    this.current_wave = data.current_wave;
    this.wave_num = data.wave_num;
    // Lua 176-178
    if (data.spawning_on) {
      this.Start();
    }
  }

  /** Lua 181-191. */
  LoadPostPass(ents: (id: string) => PrefabInstance | undefined, data: RampingSpawnerSave): void {
    // Lua 182-190
    for (const v of data.spawns ?? []) {
      const spawn = ents(v);
      if (spawn) {
        this.TrackSpawn(spawn);
      }
    }
  }
}
