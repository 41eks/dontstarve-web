import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { GetWatchWorldContent, ReadonlySignal } from '@dontstarve-web/signals';
import { FACING } from '@dontstarve-web/animation/facing';
import { SetEightFaced } from './eightFaced';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { ObjectSpawner } from '../../componets/src/objectspawner';
import { COLLISION } from '../../componets/src/physicsState';
import { PlayerProx } from '../../componets/src/playerprox';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import type { SpawnGroundItem } from './groundPrefab';
import type { WorldEventEmitter } from './worldContext';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { setMouseTargetEnabled } from './mouseTargets';
import { TILE_SIZE } from './tile';

export const CAVE_HOLE_ID = 'cave_hole' as const;
const CAVE_HOLE_SURFACE_ID = 'cave_hole_surface' as const;
const WORLD_SCALE = TILE_SIZE / 4;
const OUTER_RADIUS = 2.75;
const INNER_RADIUS = 1.5;
/** LAYER_BACKGROUND and LAYER_WORLD_BACKGROUND, both sort order 2: above turf, and the hole above the surface. */
const SURFACE_MESH_ORDER = -0.5 + (2 - 3) * 0.01;
const HOLE_MESH_ORDER = -0.4 + (2 - 3) * 0.01;
const ASSETS = { animationArchive: 'cave_hole.zip', buildArchives: ['cave_hole.zip'], bank: 'cave_hole' };

export interface CaveHoleWorld {
  getWatchWorldContent?: GetWatchWorldContent;
  /** FACING_* bit that the camera heading gives an eight-faced inst with rotation 0. */
  cameraFacing?: ReadonlySignal<number>;
  spawnGroundItem?: SpawnGroundItem;
  worldEvents?: WorldEventEmitter;
  /** SpawnPrefab for the surface child, whose display loads its art. */
  spawnPrefab(prefab: typeof CAVE_HOLE_SURFACE_ID, position: ReadonlyVector3): PrefabInstance;
}

/** build_hole_collision_mesh's walls around the origin, each segment two triangles; both loops run to `segments` inclusive. */
function ringWall(radius: number, segments: number, height: number): number[] {
  const triangles: number[] = [],
    span = (Math.PI * 2) / segments;
  for (let index = 0; index <= segments; index++) {
    const angle0 = index * span - span / 2,
      angle1 = index * span + span / 2;
    const x0 = Math.cos(angle0) * radius,
      z0 = Math.sin(angle0) * radius;
    const x1 = Math.cos(angle1) * radius,
      z1 = Math.sin(angle1) * radius;
    triangles.push(x0, 0, z0, x0, height, z0, x1, 0, z1, x1, 0, z1, x0, height, z0, x1, height, z1);
  }
  return triangles;
}

/** cave_hole.lua's physics: an outer and an inner wall, hollow between and inside them, so a soul hop can land at the centre. */
function makeHolePhysics(inst: CaveHoleInstance, radius: number, height = 6): void {
  inst.physics.SetMass(0);
  inst.physics.SetCollisionGroup(COLLISION.OBSTACLES);
  inst.physics.SetCollisionMask(COLLISION.ITEMS, COLLISION.CHARACTERS, COLLISION.GIANTS);
  inst.physics.SetTriangleMesh([...ringWall(radius, 16, height), ...ringWall(INNER_RADIUS, 8, height)]);
}

/**
 * cave_hole's left diagonals are vertical flips of its right ones, so the drawing the camera's UPLEFT step needs sits
 * under DOWNLEFT and the reverse; with the other six facings it keeps the hole a wide oval, far wall on top, at every heading.
 */
function pitFrame(facing: number): number {
  if (facing === FACING.UPLEFT) {
    return FACING.DOWNLEFT;
  }
  if (facing === FACING.DOWNLEFT) {
    return FACING.UPLEFT;
  }
  return facing;
}

/** SetOrientation(OnGround): flat art fixed in the world. Transform:SetEightFaced picks its idle by camera heading. */
function declareGroundArt(inst: PrefabInstance, world: CaveHoleWorld, hiddenLayer: string, meshOrder: number): void {
  inst.sprite.hideLayer(hiddenLayer);
  inst.sprite.playOnce('idle'); // PlayAnimation("idle"), never looping.
  SetEightFaced(inst, world.cameraFacing, pitFrame);
  inst.sprite.setGround(0);
  inst.sprite.setMeshOrder(meshOrder);
}

/** cave_hole.lua fn. Player flicking is outside the current port. */
export class CaveHoleInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    objectspawner: ObjectSpawner<CaveHoleInstance, PrefabInstance>;
  };
  /** OnSave / OnLoad. */
  allowspawn = true;

  constructor(world: CaveHoleWorld, position: ReadonlyVector3) {
    super(CAVE_HOLE_ID, new SpriteState({ name: 'idle' }));
    // PlayerProx reads the position once.
    this.setPosition(position.x, 0, position.z);
    for (const tag of ['groundhole', 'blocker', 'blinkfocus']) {
      this.addTag(tag);
    }
    this._groundhole_innerradius = INNER_RADIUS * WORLD_SCALE;
    this._groundhole_outerradius = OUTER_RADIUS * WORLD_SCALE;
    this._groundhole_rangeoverride = 0;
    this.deploySmartRadius = 3 * WORLD_SCALE;
    declareGroundArt(this, world, 'surface', HOLE_MESH_ORDER);

    // CreateSurfaceAnim: a non-networked child that is never saved.
    const surface = world.spawnPrefab(CAVE_HOLE_SURFACE_ID, position);
    surface.entityParent = this;

    const objectspawner = addComponent(
      this,
      'objectspawner',
      ObjectSpawner<CaveHoleInstance, PrefabInstance>,
      (prefab, skinId) =>
        world.spawnGroundItem?.(
          { ...GROUND_ITEM_DEFINITIONS[prefab], itemId: prefab, count: 1, skinId },
          this.getPosition(),
        ),
    );
    objectspawner.onnewobjectfn = SetObjectInHole;
    const playerprox = addComponent(this, 'playerprox', PlayerProx, world.getWatchWorldContent);
    playerprox.SetDist(OUTER_RADIUS * WORLD_SCALE, OUTER_RADIUS * WORLD_SCALE);

    this.OnSave = (_inst, data) => {
      data.allowspawn = this.allowspawn;
    };
    this.OnLoad = (_inst, data) => {
      if (data.allowspawn !== undefined) {
        this.allowspawn = data.allowspawn;
      }
    };
  }
}

/** cave_hole.lua's weighted loot table, ordered for the draw. */
const LOOT = [
  ['greengem', 0.1],
  ['yellowgem', 0.4],
  ['orangegem', 0.4],
  ['purplegem', 0.4],
  ['thulecite', 1],
  ['thulecite_pieces', 1],
  ['nightmare_timepiece', 0.1],
] as const;
const TOTAL_WEIGHT = LOOT.reduce((total, [_, weight]) => total + weight, 0);

function SetObjectInHole(inst: CaveHoleInstance, object: PrefabInstance): void {
  object.physics.SetActive(false);
  object.addTag('outofreach');
  const stopRemove = inst.ListenForEvent('onremove', () => inst.components.objectspawner.ReleaseObject(object), object);
  const stopPickup = inst.ListenForEvent(
    'onpickup',
    () => {
      object.physics.SetActive(true);
      object.removeTag('outofreach');
      inst.components.objectspawner.ReleaseObject(object);
      stopRemove();
      stopPickup();
    },
    object,
  );
}

function tryspawn(inst: CaveHoleInstance): void {
  if (inst.allowspawn && inst.components.objectspawner.objects.length === 0) {
    let draw = Math.random() * TOTAL_WEIGHT;
    for (const [prefab, weight] of LOOT) {
      draw -= weight;
      if (draw > 0) {
        continue;
      }
      const item = inst.components.objectspawner.SpawnObject(prefab);
      if (item?.components.stackable) {
        if (prefab === 'thulecite') {
          item.components.stackable.stacksize = 1 + Math.floor(Math.random() * 3);
        } else if (prefab === 'thulecite_pieces') {
          item.components.stackable.stacksize = 5 + Math.floor(Math.random() * 3);
        }
      }
      if (!item) {
        return;
      }
      break;
    }
  }
  inst.allowspawn = false;
}

function createSurfaceAnim(world: CaveHoleWorld): PrefabInstance {
  const inst = new PrefabInstance(CAVE_HOLE_SURFACE_ID, new SpriteState({ name: 'idle' }));
  inst.addTag('DECOR');
  inst.addTag('NOCLICK');
  inst.persists = false;
  declareGroundArt(inst, world, 'hole', SURFACE_MESH_ORDER);
  return inst;
}

/** The Prefab cave_hole.lua returns, and its surface child. */
export function caveHolePrefabs(
  world: CaveHoleWorld,
): Readonly<
  Record<typeof CAVE_HOLE_ID, PrefabEntityDefinition<CaveHoleInstance>> &
    Record<typeof CAVE_HOLE_SURFACE_ID, PrefabEntityDefinition<PrefabInstance>>
> {
  return {
    [CAVE_HOLE_ID]: {
      fn: position => new CaveHoleInstance(world, position),
      assets: ASSETS,
      physics: { make: makeHolePhysics, radius: OUTER_RADIUS, height: 6 },
      minimapIcon: 'cave_hole.png',
      // Nothing here has a scene action, and a hit on the hole would hide the ground point that BLINK needs (GetRightClickActions).
      onSpawned: inst => {
        setMouseTargetEnabled(inst.transform.model, false);
        if (world.spawnGroundItem) {
          inst.DoTaskInTime(0, tryspawn);
          if (world.worldEvents) {
            inst.onRemove(
              world.worldEvents.on('resetruins', () => {
                inst.allowspawn = true;
                inst.DoTaskInTime(Math.random() * 0.75, tryspawn);
              }),
            );
          }
        }
      },
    },
    [CAVE_HOLE_SURFACE_ID]: { fn: () => createSurfaceAnim(world), assets: ASSETS, targetable: false },
  };
}

export const caveHoleRegistration = {
  create: caveHolePrefabs,
  families: { caveHoles: definePrefabIds([CAVE_HOLE_ID], true) },
};
