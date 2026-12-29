import {
  ChildSpawner,
  type ChildSpawnerChild,
  type ChildSpawnerTarget,
  type ChildSpawnerTimerName,
} from '../../componets/src/childspawner';
import { Vector3 } from 'three';
import { FindValidPositionByFan } from '../../behaviours/src/simutil';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Health } from '../../componets/src/health';
import { Burnable } from '../../componets/src/burnable';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import { LunarHailBuildup } from '../../componets/src/lunarhailbuildup';
import type { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import type { GetWatchWorldContent } from '@dontstarve-web/signals';
import { addComponent } from './components';
import { type PrefabInstance } from './prefabInstance';
import { DefaultBurntFn, DefaultExtinguishFn } from './standardcomponents';
import type { SpawnGroundItem } from './groundPrefab';
import type { FireFxHost } from './treeFire';
import type { WorldFx } from './world_fx';
import type { ReadonlyVector3 } from './transform';
import { WORLD_SCALE } from './tile';
import { TheSim } from './TheSim';

export type HiveChild = ChildSpawnerChild<PrefabInstance>;
export type HiveChildSpawner<Home extends PrefabInstance> = ChildSpawner<Home, HiveChild>;

export interface HiveWorld {
  getWatchWorldContent?: GetWatchWorldContent;
  fx?: Pick<WorldFx, 'spawn' | 'shatter'>;
  fire?: FireFxHost;
  spawnGroundItem?: SpawnGroundItem;
  isOcean?(position: ReadonlyVector3): boolean;
  /** SpawnPrefab(prefab) at `position`, for childspawner.lua DoSpawnChild. */
  spawnChild?(prefab: string, position: Vector3): unknown;
  /** FindWalkableOffset's test for DoSpawnChild's offset. */
  isWalkable?(position: Vector3): boolean;
}

export interface HiveBody<Home extends PrefabInstance> extends PrefabInstance {
  readonly components: PrefabInstance['components'] & {
    childspawner?: HiveChildSpawner<Home>;
    worldsettingstimer: WorldSettingsTimer<ChildSpawnerTimerName>;
    burnable: Burnable;
    propagator: Propagator;
    lunarhailbuildup: LunarHailBuildup;
  };
}

export function addHiveHealth(inst: PrefabInstance, maximum: number): void {
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(maximum);
  const erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
  );
  // health.lua SetVal waits two seconds, then simutil.lua ErodeAway runs for its default one second.
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    erosion.start(2);
  });
  inst.onRemove(() => erosion.dispose());
}

/**
 * childspawner.lua DoSpawnChild (Lua 532-577) for a hive without a spawnradius: SpawnPrefab(prefab) at a walkable point
 * 0.5 past the hive's physics radius, in one of 8 directions from a random start, targeting the release's target.
 * Not ported (Lua 562-564): InheritWorldWetnessAtTarget, as no bee has inventoryitemmoisture.
 */
function DoSpawnChild(
  inst: PrefabInstance,
  world: HiveWorld,
  physicsRadius: number,
  prefab: string,
  target?: ChildSpawnerTarget,
): HiveChild | undefined {
  if (!world.spawnChild) {
    return undefined;
  }
  const { x, z } = inst.getPosition();
  const at = (offset: { x: number; z: number }) => new Vector3(x + offset.x, 0, z + offset.z);
  const found = FindValidPositionByFan(
    Math.random() * 2 * Math.PI,
    (0.5 + physicsRadius) * WORLD_SCALE,
    8,
    offset => world.isWalkable?.(at(offset)) ?? true,
  );
  if (!found) {
    return undefined;
  }
  const spawned = world.spawnChild(prefab, at(found.offset));
  const child = resolveHiveChild(spawned);
  const combat = (spawned as { components?: { combat?: { SetTarget(target: unknown): void } } } | undefined)?.components
    ?.combat;
  if (child !== undefined && target !== undefined && combat !== undefined) {
    combat.SetTarget(target);
  }
  return child;
}

/** A spawned or saved child the hive can own: an entity with ChildSpawnerChild's members. */
function resolveHiveChild(child: unknown): HiveChild | undefined {
  return child instanceof Object &&
    'setHome' in child &&
    typeof child.setHome === 'function' &&
    'ListenForEvent' in child &&
    typeof child.ListenForEvent === 'function' &&
    'id' in child &&
    typeof child.id === 'string' &&
    'remove' in child &&
    typeof child.remove === 'function'
    ? (child as HiveChild)
    : undefined;
}

export function configureHiveRelease<Home extends HiveBody<Home>>(
  inst: Home,
  spawner: HiveChildSpawner<Home>,
  world: HiveWorld,
  physicsRadius: number,
): void {
  spawner.ConfigureRelease({
    valid: () => inst.isValid() && !inst.components.health?.IsDead(),
    nearbyPlayers: radius =>
      TheSim.FindEntities(
        inst.position.x,
        inst.position.y,
        inst.position.z,
        radius * WORLD_SCALE,
        ['player'],
        ['playerghost'],
      ).length,
    spawn: (prefab, target) => DoSpawnChild(inst, world, physicsRadius, prefab, target),
    resolve: resolveHiveChild,
  });
}

export function addHiveBurnable(
  inst: PrefabInstance,
  world: HiveWorld,
  config: { level: number; time: number; fxPrefab: string; fxOffset: readonly [number, number, number] },
): Burnable {
  const burnable = addComponent(inst, 'burnable', Burnable);
  burnable.SetFXLevel(config.level);
  burnable.SetBurnTime(config.time);
  const [x, y, z] = config.fxOffset;
  burnable.AddBurnFX(config.fxPrefab, { x, y, z });
  burnable.SetFXSpawner(() => world.fire?.spawn(inst));
  burnable.SetSmokeSpawner(data => world.fire?.spawnSmoke(inst, data));
  burnable.SetOnExtinguishFn(() => DefaultExtinguishFn(inst));
  burnable.SetOnBurntFn(() => {
    const { spawnGroundItem, isOcean } = world;
    if (spawnGroundItem) {
      DefaultBurntFn(inst, { spawnGroundItem, isOcean });
    } else {
      inst.remove();
    }
  });
  return burnable;
}

export function addHivePropagator(inst: PrefabInstance, world: HiveWorld, preset: 'medium' | 'large'): void {
  addComponent(
    inst,
    'propagator',
    Propagator,
    preset,
    radius =>
      TheSim.FindEntities(inst.position.x, inst.position.y, inst.position.z, radius, undefined, PROPAGATOR_CANT_TAGS),
    WORLD_SCALE,
    world.getWatchWorldContent,
  );
}

export function findHiveHauntTarget(
  inst: PrefabInstance,
  query: { radius: number; must: readonly string[]; cant: readonly string[]; oneOf: readonly string[] },
): PrefabInstance | undefined {
  const combat = inst.components.combat;
  return TheSim.FindEntities(
    inst.position.x,
    inst.position.y,
    inst.position.z,
    query.radius * WORLD_SCALE,
    query.must,
    query.cant,
    query.oneOf,
  ).find(candidate => candidate.IsVisible() && combat?.CanTarget(candidate));
}
