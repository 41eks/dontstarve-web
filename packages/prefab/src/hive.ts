import { ChildSpawner, type ChildSpawnerChild, type ChildSpawnerTarget } from '../../componets/src/childspawner';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Health } from '../../componets/src/health';
import { Burnable } from '../../componets/src/burnable';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import {
  LunarHailBuildup,
  LUNARHAIL_BUILDUP_DECAY_RATE,
  LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
} from '../../componets/src/lunarhailbuildup';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { GetWatchWorldContent } from '@dontstarve-web/signals';
import { addComponent } from './components';
import { type PrefabInstance } from './prefabInstance';
import {
  DefaultBurntFn,
  DefaultExtinguishFn,
  declareLunarHailBuildup,
  LUNARHAIL_SNOW_SYMBOLS,
} from './standardcomponents';
import type { SpawnGroundItem } from './groundPrefab';
import type { FireFxHost } from './treeFire';
import type { WorldFx } from './world_fx';
import type { ReadonlyVector3 } from './transform';
import { WORLD_SCALE } from './tile';

export type HiveChild = ChildSpawnerChild<PrefabInstance>;
export type HiveChildSpawner<Home extends PrefabInstance> = ChildSpawner<Home, HiveChild>;

export interface HiveWorld {
  scheduler: GameTimeScheduler;
  getWatchWorldContent?: GetWatchWorldContent;
  fx?: Pick<WorldFx, 'shatter'>;
  fire?: FireFxHost;
  spawnGroundItem?: SpawnGroundItem;
  isOcean?(position: ReadonlyVector3): boolean;
  /** ChildSpawner spawn boundary. Independent bee prefabs also supply terrain placement and targeting. */
  spawnChild?(home: PrefabInstance, prefab: string, target?: ChildSpawnerTarget): HiveChild | undefined;
}

export interface HiveBody<Home extends PrefabInstance> extends PrefabInstance {
  readonly components: PrefabInstance['components'] & {
    childspawner?: HiveChildSpawner<Home>;
    worldsettingstimer: WorldSettingsTimer;
    burnable: Burnable;
    propagator: Propagator;
    lunarhailbuildup: LunarHailBuildup;
  };
}

export function addHiveHealth(inst: PrefabInstance, world: HiveWorld, maximum: number): void {
  const { scheduler } = world;
  const health = addComponent(inst, 'health', Health, undefined, scheduler);
  health.SetMaxHealth(maximum);
  const erosion = new ErodeAway(
    scheduler,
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

export function configureHiveRelease<Home extends HiveBody<Home>>(
  inst: Home,
  spawner: HiveChildSpawner<Home>,
  world: HiveWorld,
): void {
  spawner.ConfigureRelease({
    valid: () => inst.isValid() && !inst.components.health?.IsDead(),
    nearbyPlayers: radius =>
      inst.TheSim.FindEntities(inst.position, radius * WORLD_SCALE, ['player'], ['playerghost']).length,
    spawn: (prefab, target) => world.spawnChild?.(inst, prefab, target),
    resolve: child =>
      child instanceof Object &&
      'setHome' in child &&
      typeof child.setHome === 'function' &&
      'ListenForEvent' in child &&
      typeof child.ListenForEvent === 'function' &&
      'id' in child &&
      typeof child.id === 'string' &&
      'remove' in child &&
      typeof child.remove === 'function'
        ? (child as HiveChild)
        : undefined,
  });
}

export function addHiveBurnable(
  inst: PrefabInstance,
  world: HiveWorld,
  config: { level: number; time: number; fxPrefab: string; fxOffset: readonly [number, number, number] },
): Burnable {
  const burnable = addComponent(inst, 'burnable', Burnable, world.scheduler);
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
    radius => inst.TheSim.FindEntities(inst.position, radius, undefined, PROPAGATOR_CANT_TAGS),
    WORLD_SCALE,
    world.scheduler,
    world.getWatchWorldContent,
  );
}

export function addHiveHail(
  inst: PrefabInstance,
  world: HiveWorld,
  amounts?: { work: number; moonGlass: number },
): void {
  const hail = addComponent(
    inst,
    'lunarhailbuildup',
    LunarHailBuildup,
    world.scheduler,
    LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
    LUNARHAIL_BUILDUP_DECAY_RATE,
  );
  declareLunarHailBuildup(inst, LUNARHAIL_SNOW_SYMBOLS, hail);
  if (amounts) {
    hail.SetTotalWorkAmount(amounts.work);
    hail.SetMoonGlassAmount(amounts.moonGlass);
  }
}

export function findHiveHauntTarget(
  inst: PrefabInstance,
  query: { radius: number; cant: readonly string[]; oneOf: readonly string[] },
): PrefabInstance | undefined {
  const combat = inst.components.combat;
  // Combat:CanTarget performs the _combat replica capability check.
  return inst.TheSim.FindEntities(inst.position, query.radius * WORLD_SCALE, undefined, query.cant, query.oneOf).find(
    candidate => candidate.IsVisible() && combat?.CanTarget(candidate),
  );
}
