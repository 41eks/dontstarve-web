import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { addComponent } from './components';
import { Pickable } from './components/pickable';
import {
  BULLKELP_PLANT_CONFIG as CONFIG,
  type CheckBeached as CheckBeachedSignature,
  type fn as Fn,
  type makeemptyfn as MakeEmptyFn,
  type OnCollide as OnCollideSignature,
  type onpickedfn as OnPickedFn,
  type onregenfn as OnRegenFn,
  type underwaterleafsfn as UnderwaterLeavesFn,
} from './generated/bullkelp_plant.schema';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { createArchiveEntity, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { SpringGrowthMod } from './simutil';
import { DefaultBurnFn, DefaultBurntFn, DefaultExtinguishFn } from './standardcomponents';
import { WORLD_SCALE } from './tile';
import { BurnableBinding } from './treeFire';
import type { PlantPrefabWorld } from './worldContext';
import type { TurfMap } from './turfMap';

interface BullkelpWorld extends PlantPrefabWorld {
  map: Pick<TurfMap, 'isOceanAtPoint' | 'isVisualGroundAtPoint'>;
}

export class BullkelpPlantInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    inspectable: Inspectable;
    hauntable: Hauntable;
  };

  declare underwater: ReturnType<UnderwaterLeavesFn>;
  declare _checkgroundtask?: EntityTask;
  declare world: BullkelpWorld;
}

const LEAVES = CONFIG.leaves;
const ASSETS = {
  animationArchive: CONFIG.archive,
  bank: CONFIG.bank,
  buildArchives: [CONFIG.archive, CONFIG.ripple.archive],
};
const LEAF_ASSETS = { animationArchive: LEAVES.archive, bank: LEAVES.bank, buildArchives: [LEAVES.archive] };
const LEAVES_SHOWN = readonlySignal(createSignal(true));

const onpickedfn: OnPickedFn = inst => {
  const [start, end] = CONFIG.playback.onpickedfn;
  inst.AnimState.PlayAnimation(CONFIG.clips[start.clip].name, start.loop);
  inst.AnimState.PushAnimation(CONFIG.clips[end.clip].name, end.loop);
  const [leafStart, leafEnd] = LEAVES.playback.onpickedfn;
  inst.underwater.AnimState.PlayAnimation(LEAVES.clips[leafStart.clip].name, leafStart.loop);
  inst.underwater.AnimState.PushAnimation(LEAVES.clips[leafEnd.clip].name, leafEnd.loop);
};

const onregenfn: OnRegenFn = inst => {
  const [start, end] = CONFIG.playback.onregenfn;
  inst.AnimState.PlayAnimation(CONFIG.clips[start.clip].name, start.loop);
  inst.AnimState.PushAnimation(CONFIG.clips[end.clip].name, end.loop);
  const [leafStart, leafEnd] = LEAVES.playback.onregenfn;
  inst.underwater.AnimState.PlayAnimation(LEAVES.clips[leafStart.clip].name, leafStart.loop);
  inst.underwater.AnimState.PushAnimation(LEAVES.clips[leafEnd.clip].name, leafEnd.loop);
};

const makeemptyfn: MakeEmptyFn = inst => {
  const [empty] = CONFIG.playback.makeemptyfn;
  const [leafEmpty] = LEAVES.playback.makeemptyfn;
  const clip = CONFIG.clips[empty.clip];
  inst.AnimState.PlayAnimation(clip.name, empty.loop);
  inst.underwater.AnimState.PlayAnimation(LEAVES.clips[leafEmpty.clip].name, leafEmpty.loop);
  const frame = Math.floor(Math.random() * clip.frames);
  inst.sprite.setFrame(frame);
  inst.underwater.sprite.setFrame(frame);
};

const CheckBeached: CheckBeachedSignature = inst => {
  inst._checkgroundtask = undefined;
  const position = inst.getPosition();
  if (!inst.world.map.isVisualGroundAtPoint(position)) {
    return;
  }
  // Pick(TheWorld) gives the product to a picker with no inventory, so it drops at the plant.
  const { spawnGroundItem } = inst.world;
  inst.components.pickable?.Pick({
    giveItem(itemId, count, sourcePosition) {
      spawnGroundItem({ ...GROUND_ITEM_DEFINITIONS[itemId], itemId, count }, sourcePosition);
      return true;
    },
  });
  inst.remove();
  // bullkelp_root has no item implementation yet.
  const rootPrefab = CONFIG.beach.rootPrefab;
  const root = GROUND_ITEM_DEFINITIONS[rootPrefab];
  if (root) {
    spawnGroundItem({ ...root, itemId: rootPrefab, count: 1 }, position);
  }
};

const OnCollide: OnCollideSignature = inst => {
  const { min, span } = CONFIG.beach.delay;
  if (!inst._checkgroundtask) {
    inst._checkgroundtask = inst.DoTaskInTime(min + Math.random() * span, CheckBeached);
  }
};

function underwaterleafsfn(owner: BullkelpPlantInstance, sprites: SpriteResources) {
  const source = sprites.archive(LEAF_ASSETS, { instancedAnimations: 'all', staticBillboard: true });
  const leaf: ReturnType<UnderwaterLeavesFn> = new PrefabInstance(
    LEAVES.prefab,
    new SpriteState({ name: LEAVES.clips[LEAVES.initialClip].name, billboard: true }),
    undefined,
    owner.status,
  );
  return createArchiveEntity(
    LEAVES.prefab,
    source,
    { name: LEAVES.clips[LEAVES.initialClip].name, billboard: true, instance: leaf },
    LEAVES.prefab,
    inst => {
      inst.AnimState.PlayAnimation(LEAVES.clips[LEAVES.initialClip].name, LEAVES.loop);
      inst.sprite.setLayer(LEAVES.layer);
      for (const tag of LEAVES.tags) {
        inst.addTag(tag);
      }
      inst.persists = LEAVES.persists;
    },
  );
}

function makeInventoryPhysics(inst: BullkelpPlantInstance): void {
  const { mass, friction, damping, restitution, group, mask, radius } = CONFIG.physics;
  inst.physics.SetMass(mass);
  inst.physics.SetFriction(friction);
  inst.physics.SetDamping(damping);
  inst.physics.SetRestitution(restitution);
  inst.physics.SetCollisionGroup(group);
  inst.physics.SetCollisionMask(...mask);
  inst.physics.SetSphere(radius);
}

function fn(world: BullkelpWorld, sprites: SpriteResources): ReturnType<Fn> {
  const inst = new BullkelpPlantInstance(
    CONFIG.prefab,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  // The manager will set the initial tile activity after it places the plant.
  inst.setActive(false);
  inst.world = world;
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.loop);
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);
  inst.sprite.setSymbolOverride(CONFIG.ripple.symbol, CONFIG.ripple.archive, CONFIG.ripple.source);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  const { instance: leaves, display } = underwaterleafsfn(inst, sprites);
  inst.underwater = leaves;
  leaves.entityParent = inst;
  leaves.setPosition(...LEAVES.position);
  inst.AddChild(leaves);
  inst.sprite.attachFx(LEAVES.prefab, {
    sprite: leaves.sprite,
    display,
    active: LEAVES_SHOWN,
    background: true,
    sortLayer: 0,
  });
  inst.onRemove(() => inst.sprite.detachFx(LEAVES.prefab));

  const frame = Math.floor(Math.random() * CONFIG.clips[CONFIG.initialClip].frames);
  inst.sprite.setFrame(frame);
  leaves.sprite.setFrame(frame);
  const color = CONFIG.shade.min + Math.random() * CONFIG.shade.span;
  inst.AnimState.SetMultColour(color, color, color, 1);

  const pickable = addComponent(
    inst,
    'pickable',
    Pickable,
    undefined,
    undefined,
    1,
    undefined,
    () => onregenfn(inst),
    undefined,
    {
      scheduler: world.scheduler,
      growthDuration: SpringGrowthMod(inst, world.getWatchWorldContent),
      onEmpty: () => makeemptyfn(inst),
    },
  );
  pickable.picksound = CONFIG.pickable.sound;
  pickable.savesCanInteractWith = CONFIG.pickable.savesCanInteractWith;
  pickable.SetUp(CONFIG.pickable.product, CONFIG.pickable.regrowTime);
  pickable.onpickedfn = () => onpickedfn(inst);

  addComponent(inst, 'inspectable', Inspectable);

  new BurnableBinding(
    inst,
    {
      burnTime: CONFIG.burnable.burnTime,
      fxLevel: CONFIG.burnable.fxLevel,
      fx: CONFIG.burnable,
      propagator: CONFIG.propagator,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () =>
        DefaultBurntFn(inst, {
          spawnGroundItem: world.spawnGroundItem,
          isOcean: position => world.map.isOceanAtPoint(position),
        }),
    },
    world,
  );
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(CONFIG.hauntCooldown);
  // standardcomponents.lua MakeHauntableIgnite: HAUNTFIX leaves the callback returning false.
  hauntable.SetOnHauntFn(() => false);

  inst.physics.SetCollisionCallback(other => OnCollide(inst, other));
  const { min, span } = CONFIG.beach.delay;
  inst.DoTaskInTime(min + Math.random() * span, CheckBeached);
  return inst;
}

export const BULLKELP_PLANT_ARCHIVES = [CONFIG.archive, CONFIG.ripple.archive, LEAVES.archive];
export const BULLKELP_PLANT_REGROW_TIME = CONFIG.pickable.regrowTime;

export function bullkelpPlantPrefabs(
  world: BullkelpWorld,
): Readonly<Record<typeof CONFIG.prefab, PrefabEntityDefinition<BullkelpPlantInstance>>> {
  return {
    [CONFIG.prefab]: {
      fn: (_position, sprites) => fn(world, sprites),
      assets: ASSETS,
      assetOptions: { instancedAnimations: 'all', staticBillboard: true, colour: [1, 1, 1] },
      physics: { make: makeInventoryPhysics, radius: CONFIG.physics.radius, followBody: true },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const bullkelpPlantRegistration = {
  create: bullkelpPlantPrefabs,
  families: { bullkelpPlants: definePrefabIds([CONFIG.prefab], true) },
};
