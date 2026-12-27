import { Vector3 } from 'three';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { DEFAULT_CAMERA_OFFSET_Y, type FocusCamera } from '../../prefab/src/followcamera';

/** What a focus source does to the camera while it is the best one. Distances are world units. */
export interface FocusUpdater<State> {
  readonly state: State;
  IsEnabled?(parent: PrefabInstance, params: FocusParams<State>, source: PrefabInstance): boolean;
  ActiveFn?(params: FocusParams<State>, parent: PrefabInstance, best_dist_sq: number): void;
  UpdateFn?(dt: number, params: FocusParams<State>, parent: PrefabInstance, best_dist_sq: number): void;
}

export interface FocusParams<State> {
  target: PrefabInstance;
  /** Focus on this as we get closer to target. */
  redirecttarget?: PrefabInstance;
  source: PrefabInstance;
  id: string;
  minrange: number;
  maxrange: number;
  priority: number;
  updater?: FocusUpdater<State>;
  offset?: Vector3;
}

/** As the component holds the sources, whose updaters each have a state of their own. */
type StoredParams = FocusParams<never>;

/** Lua 83-94, the global FocalPoint_CalcBaseOffset. */
export function FocalPoint_CalcBaseOffset(
  _dt: number,
  params: Omit<StoredParams, 'updater'>,
  parent: PrefabInstance,
  dist_sq: number,
): Vector3 {
  // Lua 84-87
  const offs = (params.redirecttarget ?? params.target).getPosition().clone().sub(parent.getPosition());
  // Lua 88
  if (dist_sq > params.minrange * params.minrange) {
    // Lua 89-90
    const range = params.maxrange - params.minrange;
    offs.multiplyScalar(range !== 0 ? (params.maxrange - Math.sqrt(dist_sq)) / range : 0);
  }
  return offs;
}

/**
 * components/focalpoint.lua: the camera's offset from the player toward the best of the sources that ask for its focus.
 * The follow camera calls CameraUpdate. Not ported: the deprecated PushTempFocus (Lua 78-80) and GetDebugString
 * (Lua 155-165).
 */
export class FocalPoint {
  readonly inst: PrefabInstance;
  /** TheCamera. */
  readonly camera: FocusCamera;
  private readonly targets = new Map<PrefabInstance, Map<string, StoredParams>>();
  private readonly _onsourceremoved: (source: PrefabInstance) => void;
  private current_focus?: StoredParams;

  constructor(inst: PrefabInstance, camera: FocusCamera) {
    // Lua 5-8
    this.inst = inst;
    this.camera = camera;
    this._onsourceremoved = source => this.StopFocusSource(source);
  }

  /** Lua 11-18. */
  Reset(no_snap?: boolean): void {
    // Lua 12
    this.current_focus = undefined;
    // Lua 14
    this.camera.SetDefault();
    // Lua 15-17
    if (!no_snap) {
      this.camera.Snap();
    }
  }

  /** Lua 23-46. `id`, `target` and the ranges as in the source; ranges are world units. */
  StartFocusSource<State = undefined>(
    source: PrefabInstance,
    id: string | undefined,
    target: PrefabInstance | undefined,
    minrange: number,
    maxrange: number,
    priority: number,
    updater?: FocusUpdater<State>,
    offset?: Vector3,
    redirecttarget?: PrefabInstance,
  ): void {
    // Lua 24
    id ??= '_default_';
    const params = {
      target: target ?? source,
      source,
      id,
      minrange,
      maxrange,
      priority,
      updater,
      offset,
      redirecttarget,
    };
    // Lua 25
    let sourcetbl = this.targets.get(source);
    // Lua 26-28
    if (sourcetbl === undefined) {
      this.targets.set(source, (sourcetbl = new Map()));
      this.inst.ListenForEvent('onremove', this._onsourceremoved, source);
    }
    const held = sourcetbl.get(id) as FocusParams<State> | undefined;
    if (held === undefined) {
      // Lua 32
      sourcetbl.set(id, params as unknown as StoredParams);
    } else {
      // Lua 34-42: the same table, so that a current focus stays current.
      held.target = params.target;
      held.redirecttarget = redirecttarget;
      held.source = source;
      held.id = id;
      held.minrange = minrange;
      held.maxrange = maxrange;
      held.priority = priority;
      held.updater = updater;
      held.offset = offset;
    }
    // Lua 45
    this.CameraUpdate(0);
  }

  /** Lua 48-66. */
  StopFocusSource(source: PrefabInstance, id?: string): void {
    // Lua 49-50
    const sourcetbl = this.targets.get(source);
    if (sourcetbl !== undefined) {
      if (id !== undefined) {
        // Lua 52
        sourcetbl.delete(id);
      }
      // Lua 53-59
      if (id === undefined || sourcetbl.size === 0) {
        this.targets.delete(source);
        this.inst.RemoveEventCallback('onremove', this._onsourceremoved, source);
      }
    }
    // Lua 63
    if (this.current_focus?.source === source && (id === undefined || this.current_focus.id === id)) {
      // Lua 64
      this.Reset(true);
    }
  }

  /** Lua 68-75. */
  RemoveAllFocusSources(no_snap?: boolean): void {
    // Lua 69-72
    for (const [source, sourcetbl] of [...this.targets]) {
      for (const id of [...sourcetbl.keys()]) {
        this.StopFocusSource(source, id);
      }
    }
    // Lua 74
    this.Reset(no_snap);
  }

  /** Lua 96-104: the file's local UpdateFocus. */
  private UpdateFocus(dt: number, params: StoredParams, parent: PrefabInstance, dist_sq: number): void {
    const offs = FocalPoint_CalcBaseOffset(dt, params, parent, dist_sq);
    if (params.offset !== undefined) {
      offs.add(params.offset);
    } else {
      offs.y += DEFAULT_CAMERA_OFFSET_Y;
    }
    this.camera.SetOffset(offs);
  }

  /** Lua 105-153. */
  CameraUpdate(dt: number): void {
    // Lua 106
    const parent = this.inst.entityParent as PrefabInstance | undefined;
    // Lua 107
    if (parent !== undefined && this.targets.size > 0) {
      // Lua 108-110
      let best_focus: StoredParams | undefined;
      let best_dist_sq = Infinity;
      let best_priority = -Infinity;
      // Lua 112
      const toremove: [PrefabInstance, string][] = [];
      // Lua 113-114
      for (const [source, sourcetbl] of this.targets) {
        for (const [id, params] of sourcetbl) {
          // Lua 115
          if (params.target.isValid()) {
            // Lua 116
            const dist_sq = params.target.getPosition().distanceToSquared(parent.getPosition());
            // Lua 117
            if (
              dist_sq <= params.maxrange * params.maxrange &&
              (params.updater?.IsEnabled?.(parent, params, source) ?? true) &&
              (params.priority > best_priority || (params.priority === best_priority && dist_sq < best_dist_sq))
            ) {
              // Lua 118-120
              best_focus = params;
              best_dist_sq = dist_sq;
              best_priority = params.priority;
            }
          } else {
            // Lua 123
            toremove.push([source, id]);
          }
        }
      }
      // Lua 127-129. The source unpacks `toremove` itself, a slip for each entry.
      for (const [source, id] of toremove) {
        this.StopFocusSource(source, id);
      }
      // Lua 131
      if (best_focus !== undefined) {
        // Lua 132
        if (this.current_focus !== best_focus) {
          // Lua 133-139
          if (this.current_focus !== undefined) {
            this.Reset(true);
          }
          // Lua 140
          this.current_focus = best_focus;
          // Lua 141-143
          best_focus.updater?.ActiveFn?.(best_focus, parent, best_dist_sq);
        }
        // Lua 145-146
        if (best_focus.updater?.UpdateFn) {
          best_focus.updater.UpdateFn(dt, best_focus, parent, best_dist_sq);
        } else {
          this.UpdateFocus(dt, best_focus, parent, best_dist_sq);
        }
      } else if (this.current_focus) {
        // Lua 148
        this.Reset(true);
      }
    } else if (this.current_focus !== undefined) {
      // Lua 151
      this.Reset(true);
    }
  }
}
