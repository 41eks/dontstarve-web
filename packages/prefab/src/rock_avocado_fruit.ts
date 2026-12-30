import { addComponent } from './components';
import { createEffect, watchSignal } from '@dontstarve-web/signals';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Workable, type Worker } from '../../componets/src/workable';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import { configureTradableEntity } from './tradable';
import { bindBurnableItem, configureBurnableItemEntity } from './burnableItems';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';
import { Deployable } from '../../componets/src/deployable';
import { PlaySound } from './sound';
import { TILE_SIZE } from './tile';
import type { ArchiveSpriteCommands } from '@dontstarve-web/display';
import type { ItemPrefabWorld, SpawnGroundItem } from './groundPrefab';
import { LaunchAt } from './physics';
import catalog from './groundItems.json' with { type: 'json' };
import { SpawnPrefab } from './SpawnPrefab';

export const ROCK_AVOCADO_ITEM_IDS = [
  'rock_avocado_fruit',
  'rock_avocado_fruit_ripe',
  'rock_avocado_fruit_ripe_cooked',
  'rock_avocado_fruit_sprout',
] as const;
const PRODUCTS = ['rock_avocado_fruit_ripe', 'rock_avocado_fruit_sprout', 'rocks'] as const;
type Product = (typeof PRODUCTS)[number];
export function rockAvocadoProduct(roll: number): Product {
  return roll < 0.65 ? PRODUCTS[0] : roll < 0.66 ? PRODUCTS[1] : PRODUCTS[2];
}
/** tuning.lua TUNING.ROCK_FRUIT_LOOT: LaunchAt's angle offset, speed multiplier (negative: away from the miner) and height. */
const ROCK_FRUIT_LOOT = { ANGLE: 65, SPEED: -1.8, HEIGHT: 0.5 } as const;
interface FruitPresentation {
  sprite: ArchiveSpriteCommands;
  spawnGroundItem: SpawnGroundItem;
}

/** rock_avocado_fruit.lua on_mine and stack_size_changed; the inst owns work and consumption. */
export class RockAvocadoFruit {
  readonly workable: Workable;
  private readonly entity: ItemEntity;
  private readonly cleanups: (() => void)[] = [];
  private presentation?: FruitPresentation;
  constructor(entity: ItemEntity) {
    this.entity = entity;
    entity.addTag('molebait');
    entity.addTag('quakedebris');
    this.workable = addComponent(entity, 'workable', Workable);
    this.workable.SetWorkAction('MINE');
    this.workable.SetOnWorkCallback((_inst, worker, _remaining, workdone) => this.mine(worker, workdone));
    // Explosions knock around these fruits in specific.
    this.cleanups.push(entity.ListenForEvent('explosion', (_inst, data) => this.explode(data)));
    const count = watchSignal(entity.components.stackable.size, stop => this.cleanups.push(stop));
    createEffect(() => this.workable.SetWorkLeft(count.get()));
  }
  bind(presentation: FruitPresentation): void {
    this.presentation = presentation;
  }
  release(presentation: FruitPresentation): void {
    if (this.presentation === presentation) {
      this.presentation = undefined;
    }
  }
  private mine(worker: Worker, workdone: number): void {
    const presentation = this.presentation;
    if (!presentation) {
      throw new Error('Stone fruit mining requires a world to spawn its products');
    }
    const count = this.entity.components.stackable.stacksize;
    const worked = Math.max(1, Math.min(count, Math.ceil(workdone)));
    if (count > worked) {
      presentation.sprite.playOnce('mined', () => presentation.sprite.playOnce('idle'));
    }
    const counts = new Map<Product, number>(PRODUCTS.map(id => [id, 0]));
    for (let i = 0; i < worked; i++) {
      const id = rockAvocadoProduct(Math.random());
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const origin = this.entity.getPosition();
    const miner = worker;
    for (const [prefab, amount] of counts) {
      if (!amount) {
        continue;
      }
      const product = presentation.spawnGroundItem({ ...catalog.items[prefab], itemId: prefab, count: amount }, origin);
      LaunchAt(
        product,
        this.entity,
        miner,
        ROCK_FRUIT_LOOT.SPEED,
        ROCK_FRUIT_LOOT.HEIGHT,
        undefined,
        ROCK_FRUIT_LOOT.ANGLE,
      );
      if (prefab === 'rock_avocado_fruit_ripe') {
        product?.PushEvent('split_open', undefined);
      }
    }
    if (worked === count) {
      this.entity.remove();
    } else {
      this.entity.components.stackable.stacksize = count - worked;
      this.workable.SetWorkLeft(count - worked);
    }
  }
  /** OnExplosion_rock_avocado_fruit_full: a fruit that survives the blast is thrown away from it. */
  private explode(data: { explosive?: Worker } | undefined): void {
    const miner = data?.explosive;
    if (miner) {
      LaunchAt(
        this.entity,
        this.entity,
        miner,
        ROCK_FRUIT_LOOT.SPEED,
        ROCK_FRUIT_LOOT.HEIGHT,
        undefined,
        ROCK_FRUIT_LOOT.ANGLE,
      );
    }
  }
  dispose(): void {
    this.cleanups.splice(0).forEach(stop => stop());
    this.workable.dispose();
    this.presentation = undefined;
  }
}

export function configureRockAvocadoFruitEntity(entity: ItemEntity): void {
  if (!ROCK_AVOCADO_ITEM_IDS.some(known => known === entity.prefab)) {
    return;
  }
  configureTradableEntity(entity);
  if (entity.prefab === 'rock_avocado_fruit_sprout' && !entity.components.deployable) {
    configureBurnableItemEntity(entity);
    entity.addTag('deployedplant');
    addComponent(
      entity,
      'deployable',
      Deployable,
      point => {
        // rock_avocado_fruit.lua on_deploy_fn.
        if (!SpawnPrefab('rock_avocado_fruit_sprout_sapling', point)) {
          return false;
        }
        entity.remove();
        PlaySound('dontstarve/wilson/plant_tree', point);
        return true;
      },
      {
        mode: 'PLANT',
        spacing: 2 * (TILE_SIZE / 4),
        placer: {
          bank: 'rock_avo_fruit_master',
          build: 'rock_avocado_fruit_build',
          animationArchive: 'rock_avocado_fruit.zip',
          animation: 'idle_buried_seed',
        },
      },
    );
  }
  if (entity.prefab === 'rock_avocado_fruit') {
    entity.component('rock_avocado_fruit', () => new RockAvocadoFruit(entity));
  } else if (entity.prefab === 'rock_avocado_fruit_ripe') {
    entity.addTag('molebait');
    entity.addTag('cookable');
  }
}

/** rock_avocado_fruit.lua: a stack spawns its products when it is mined; the ripe fruit burns and splits open. */
export function rockAvocadoFruitPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    rock_avocado_fruit_ripe: groundItemPrefab('rock_avocado_fruit_ripe', world, {
      configure: inst => {
        bindBurnableItem(inst, world);
        // Lua 227: MakeHauntableLaunchAndPerish(inst)
        MakeHauntableLaunchAndPerish(inst);
        inst.ListenForEvent('split_open', () =>
          inst.sprite.playOnce('split_open', () => inst.sprite.playOnce('idle_split_open')),
        );
      },
    }),
    rock_avocado_fruit: groundItemPrefab('rock_avocado_fruit', world, {
      configure: inst => {
        const { spawnGroundItem } = world;
        if (!spawnGroundItem) {
          throw new Error('Stone fruit needs a world to spawn its products');
        }
        configureRockAvocadoFruitEntity(inst);
        const controller = inst.getComponent<RockAvocadoFruit>('rock_avocado_fruit')!;
        const presentation = { sprite: inst.sprite, spawnGroundItem };
        controller.bind(presentation);
        inst.onRemove(() => controller.release(presentation));
      },
    }),
  };
}
