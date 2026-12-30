import { ResetPostUpdates, UpdateLooper_PostUpdate } from '../../componets/src/updatelooper';

/** What EntityScript:StartUpdatingComponent takes: a component, or any table, whose OnUpdate(dt) runs each update. */
export interface UpdatingComponent {
  OnUpdate?(dt: number): void;
}

/** EntityScript:StartWallUpdatingComponent registers a component for the wall-time pass. */
export interface WallUpdatingComponent {
  /** `paused`: TheNet:IsServerPaused(). */
  OnWallUpdate?(dt: number, paused?: boolean): void;
}

export interface WallUpdatingEntity {
  wallupdatecomponents?: Map<WallUpdatingComponent, string>;
}

export const WallUpdatingEnts = new Set<WallUpdatingEntity>();
export const NewWallUpdatingEnts = new Set<WallUpdatingEntity>();

/** update.lua WallUpdate, Lua 53-69: wall updates also run while paused. */
export function WallUpdate(dt: number, paused = false): void {
  // Lua 54-62: each entity's wall components.
  for (const entity of WallUpdatingEnts) {
    for (const cmp of entity.wallupdatecomponents?.keys() ?? []) {
      cmp.OnWallUpdate?.(dt, paused);
    }
  }
  // Lua 63-68: newly registered entities join after this pass.
  if (NewWallUpdatingEnts.size > 0) {
    for (const entity of NewWallUpdatingEnts) {
      WallUpdatingEnts.add(entity);
    }
    NewWallUpdatingEnts.clear();
  }
}

/** The entity side of an update: PrefabInstance. */
export interface UpdatingEntity {
  updatecomponents?: Map<UpdatingComponent, string>;
  StopUpdatingComponent_Deferred(cmp: UpdatingComponent): void;
}

/** main.lua UpdatingEnts: the entities whose updatecomponents the update visits. */
export const UpdatingEnts = new Set<UpdatingEntity>();
/** main.lua NewUpdatingEnts: entities that started updating, visited from the next update on. */
export const NewUpdatingEnts = new Set<UpdatingEntity>();
/** entityscript.lua StopUpdatingComponents: stops asked for, applied after the update visited every entity. */
export const StopUpdatingComponents = new Map<UpdatingComponent, UpdatingEntity>();

/**
 * update.lua Update(dt)'s "updating components" pass. The caller has run the scheduler up to this frame first, as
 * RunScheduler does; SGManager and BrainManager run on the scheduler's ticks.
 */
export function Update(dt: number): void {
  // Lua 256-268: each updating entity's components, skipping those asked to stop.
  for (const v of UpdatingEnts) {
    if (v.updatecomponents) {
      for (const cmp of v.updatecomponents.keys()) {
        if (cmp.OnUpdate && !StopUpdatingComponents.has(cmp)) {
          cmp.OnUpdate(dt);
        }
      }
    }
  }
  // Lua 270-275: the entities that started updating join for the next update.
  if (NewUpdatingEnts.size > 0) {
    for (const v of NewUpdatingEnts) {
      UpdatingEnts.add(v);
    }
    NewUpdatingEnts.clear();
  }
  // Lua 277-282: the deferred stops.
  if (StopUpdatingComponents.size > 0) {
    const stops = [...StopUpdatingComponents];
    StopUpdatingComponents.clear();
    for (const [k, v] of stops) {
      v.StopUpdatingComponent_Deferred(k);
    }
  }
}

/**
 * update.lua PostUpdate, Lua 142-147: runs after the frame's updates, with every clip at the frame that is drawn. Not
 * ported (Lua 144): EmitterManager:PostUpdate.
 */
export function PostUpdate(): void {
  // Lua 145
  UpdateLooper_PostUpdate();
}

/** main.lua starts a world session with empty tables, as it does for the scheduler. */
export function ResetUpdatingEnts(): void {
  for (const set of [UpdatingEnts, NewUpdatingEnts]) {
    for (const inst of set) {
      inst.updatecomponents = undefined;
    }
    set.clear();
  }
  StopUpdatingComponents.clear();
  ResetPostUpdates();
  for (const set of [WallUpdatingEnts, NewWallUpdatingEnts]) {
    for (const inst of set) {
      inst.wallupdatecomponents = undefined;
    }
    set.clear();
  }
}
