import type { LuaFn } from './luaFn';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import {
  createSignal,
  readonlySignal,
  createEffect,
  createMemo,
  watchSignal,
  WorldContentKey,
  getBoundWatchWorldContent,
  type GetWatchWorldContent,
  type Memo,
  type PlayerPositionsSignal,
  type ReadonlySignal,
} from '../../signals/src';
import { GetTileCoordsAtPoint, TileTracker } from './tileManager';
import { TILE_SIZE } from '../../prefab/src/tile';

export interface PlayerProxInst {
  isValid(): boolean;
  getPosition(): ReadonlyVector3;
  /** The transform's tile key, which follows an entity that moves (an item dropped or carried). */
  readonly tileTracker?: { readonly tile: ReadonlySignal<number> };
}
export interface PlayerProxTarget {
  getPosition(): ReadonlyVector3;
  IsVisible(): boolean;
  hasTag(tag: string): boolean;
  readonly components: { health?: { IsDead(): boolean } };
}

/** playerprox.lua onnear(inst, player). Position-only uses can omit the target query. */
export type PlayerProxOnNearFn<Inst, Target = PlayerProxTarget> = LuaFn<[inst: Inst, target?: Target]>;
export type PlayerProxOnFarFn<Inst> = LuaFn<[inst: Inst]>;

// Unordered tile pairs share their grid distance across entities and position
// snapshots. Signed X/Z indices also distinguish tiles outside the bounded grid.
const tileDistances = new Map<string, number>();

function getTileDistance(a: readonly [number, number], b: readonly [number, number]): number {
  const aKey = `${a[0]},${a[1]}`,
    bKey = `${b[0]},${b[1]}`;
  const key = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
  let distance = tileDistances.get(key);
  if (distance === undefined) {
    // Chebyshev distance matches the conservative square used by the tile cutoff.
    distance = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    tileDistances.set(key, distance);
  }
  return distance;
}

/** playerprox.lua's AnyPlayer state and hysteresis, evaluated on position signals instead of polling. */
export class PlayerProx<
  Inst extends PlayerProxInst = PlayerProxInst,
  Target extends PlayerProxTarget = PlayerProxTarget,
> {
  private readonly close = createSignal(false);
  readonly isclose = readonlySignal(this.close);
  private enabled = false;
  private disposed = false;
  private near = 2;
  private far = 3;
  private readonly inst: Inst;
  private readonly playerpositions?: PlayerPositionsSignal;
  private readonly playerTiles?: Memo<readonly [number, number][]>;
  private stopPlayers?: () => void;
  private stopArea?: () => void;
  /** Tickingarea suspension must not undo an explicit Stop(). */
  private pausedByArea = false;
  private onnear?: PlayerProxOnNearFn<Inst, Target>;
  private aliveOnly = false;
  private findPlayers?: (radius: number) => readonly Target[];
  private onfar?: PlayerProxOnFarFn<Inst>;

  constructor(inst: Inst, getWatchWorldContent: GetWatchWorldContent | undefined = getBoundWatchWorldContent()) {
    this.inst = inst;
    // The tile key gates the player positions by tickingarea: the entity's own, or else a private key read once, for
    // an inst without a transform that must not move.
    const tile = inst.tileTracker?.tile ?? new TileTracker(() => inst.getPosition()).tile;
    this.playerpositions = getWatchWorldContent?.(
      WorldContentKey.PlayerPositions,
      stop => {
        this.stopPlayers = stop;
      },
      { tile },
    );
    if (this.playerpositions) {
      this.playerTiles = createMemo(() => this.playerpositions!.get().map(GetTileCoordsAtPoint));
    }
    if (this.playerpositions) {
      createEffect(() => {
        this.playerpositions!.get();
        this.ForceUpdate();
      });
    }
    this.Schedule();
    const area = this.playerpositions?.area;
    if (area) {
      // The private position bridge resyncs when this tile becomes active again.
      const active = watchSignal(area, stop => {
        this.stopArea = stop;
      });
      let previous = active.value;
      createEffect(() => {
        const now = active.get();
        if (now === previous) {
          return;
        }
        previous = now;
        if (!now) {
          if (this.enabled) {
            this.ForceUpdate();
            this.Stop();
            this.pausedByArea = true;
          }
        } else if (this.pausedByArea) {
          this.pausedByArea = false;
          this.Schedule();
          this.ForceUpdate();
        }
      });
    }
  }
  SetDist(near: number, far: number): void {
    this.near = near;
    this.far = far;
  }
  SetOnPlayerNear(fn: PlayerProxOnNearFn<Inst, Target> | undefined): void {
    this.onnear = fn;
  }
  SetOnPlayerFar(fn: PlayerProxOnFarFn<Inst> | undefined): void {
    this.onfar = fn;
  }
  SetPlayerAliveMode(mode: 'AliveOnly'): void {
    this.aliveOnly = mode === 'AliveOnly';
  }
  SetPlayerSearch(search: (radius: number) => readonly Target[]): void {
    this.findPlayers = search;
  }
  IsPlayerClose(): boolean {
    return this.close.value;
  }
  Schedule(): void {
    if (this.disposed) {
      return;
    }
    this.enabled = true;
  }
  ForceUpdate(): void {
    if (!this.enabled || this.disposed || !this.inst.isValid()) {
      return;
    }
    const origin = this.inst.getPosition(),
      wasClose = this.close.value;
    const distance = wasClose ? this.far : this.near;
    const tile = GetTileCoordsAtPoint(origin);
    const tileRange = Math.ceil(Math.abs(distance) / TILE_SIZE);
    const playerTiles = this.playerTiles?.value;
    const target = this.findPlayers?.(distance).find(
      player =>
        player.IsVisible() &&
        player.getPosition().distanceToSquared(origin) < distance ** 2 &&
        (!this.aliveOnly || (!player.hasTag('playerghost') && !player.components.health?.IsDead())),
    );
    const isClose = this.findPlayers
      ? target !== undefined
      : (this.playerpositions?.value.some((point, index) => {
          if (getTileDistance(tile, playerTiles![index]) > tileRange) {
            return false;
          }
          // Entities in one tile can straddle the radius boundary; only the tile
          // distance is shared, while exact distance and hysteresis remain private.
          return point.distanceToSquared(origin) < distance ** 2;
        }) ?? false);
    if (wasClose === isClose) {
      return;
    }
    this.close.set(isClose);
    if (isClose) {
      this.onnear?.(this.inst, target);
    } else {
      this.onfar?.(this.inst);
    }
  }
  Stop(): void {
    this.enabled = false;
    this.pausedByArea = false;
  }
  OnEntityWake(): void {
    this.Schedule();
    this.ForceUpdate();
  }
  OnEntitySleep(): void {
    this.ForceUpdate();
    this.Stop();
  }
  dispose(): void {
    this.disposed = true;
    this.Stop();
    this.stopArea?.();
    this.stopArea = undefined;
    this.stopPlayers?.();
    this.stopPlayers = undefined;
  }
}
