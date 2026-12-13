import type { Vector3 } from 'three';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { SpriteState } from '@dontstarve-web/display';
import { Combat } from '../../componets/src/combat';
import { Deployable, type DeployMap } from '../../componets/src/deployable';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import { Fuel } from '../../componets/src/fuel';
import { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { LootDropper } from '../../componets/src/lootdropper';
import { Repairable } from '../../componets/src/repairable';
import { Repairer } from '../../componets/src/repairer';
import { Workable } from '../../componets/src/workable';
import type { BuildingPlacerSpec } from './buildingPlacer';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import type * as Lua from './generated/walls.schema';
import { WALLS_CONFIG as CONFIG } from './generated/walls.schema';
import { GROUND_ART_DEFINITIONS, groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import { PathfindingWall } from './pathfinder';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { MakeHauntableLaunch, MakeObstaclePhysics } from './standardcomponents';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import { snapWallPoint, TILE_SIZE } from './tile';
import { BurnableBinding } from './treeFire';
import { wallWorldPrefab, wallWorldSkin } from './wallSkins';
import type { PrefabWorldContext } from './worldContext';

/** DST distance unit in world units. */
const UNIT = TILE_SIZE / 4;
/** MakeObstaclePhysics(inst, .5). */
export const WALL_PHYSICS_RADIUS = CONFIG.walls.wall_stone.physicsRadius * UNIT;

const { clips: CLIPS } = CONFIG;
/** The poses of resolveanimtoplay's table. */
export type WallPose = (typeof CONFIG.healthAnims)[number]['clips'][number];
const poseClip = (pose: WallPose) => CLIPS[pose].name;
const hitClip = (pose: Exclude<WallPose, 'broken'>) => CLIPS[`${pose}_hit`].name;

/** The placed `wall_<name>` prefabs MakeWallType returns. */
export type WallPrefabId = keyof typeof CONFIG.walls;
export type WallItemId = keyof typeof CONFIG.items;
/**
 * `wall_*` is the placed world prefab, `wall_*_item` the deployable stack. Both IDs resolve to the constructed wall
 * when built or spawned.
 */
export type WallId = WallPrefabId | WallItemId;
export const WALL_PREFAB_IDS = Object.keys(CONFIG.walls) as readonly WallPrefabId[];
export const WALL_ITEM_IDS = Object.keys(CONFIG.items) as readonly WallItemId[];
export const WALL_IDS: readonly WallId[] = WALL_PREFAB_IDS.flatMap(
  prefab => [prefab, ...WALL_ITEM_IDS.filter(item => CONFIG.items[item].wall === prefab)] satisfies WallId[],
);
const isWallPrefabId = (id: string): id is WallPrefabId => Object.hasOwn(CONFIG.walls, id);
const isWallItemId = (id: string): id is WallItemId => Object.hasOwn(CONFIG.items, id);

/** The wall a wall_*_item (or the wall itself) builds. */
function wallPrefab(buildId: WallId): WallPrefabId {
  const prefab = wallWorldPrefab(buildId);
  if (!isWallPrefabId(prefab)) {
    throw new Error(`${buildId} builds no wall`);
  }
  return prefab;
}

export function isWallId(value: string): value is WallId {
  return WALL_IDS.some(wallId => wallId === value);
}

/** walls.lua walldata as the recorded fn and itemfn apply it. */
type WallData = (typeof CONFIG.walls)[WallPrefabId];
type WallItemData = (typeof CONFIG.items)[WallItemId];

/** SetBank(bank) and SetBuild("wall_"..data.name). */
const wallAssets = ({ animationArchive, archive, bank }: WallData) => ({
  animationArchive,
  buildArchives: [archive],
  bank,
});

/** AnimState:SetSymbolLightOverride("wall_segment_red", 1), of the dreadstone wall and its item; MakePlacer has none. */
const lightAssets = (data: WallData | WallItemData) =>
  'symbolLightOverride' in data
    ? { symbolLightOverrides: { [data.symbolLightOverride.symbol]: data.symbolLightOverride.value } }
    : {};

/**
 * Transform:SetEightFaced() at rotation 0: the archive sprite picks each clip's facing from the camera heading.
 * SetMultColour, for the hay wall, needs the sprite's own material copies (its assetOptions' colour).
 */
function declareWallArt(inst: PrefabInstance, data: WallData): void {
  inst.sprite.setFacingRotation(0);
  if ('multColour' in data) {
    inst.sprite.setColour(data.multColour);
  }
}

export class WallInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    health: Health;
    combat: Combat;
    lootdropper: LootDropper;
    repairable: Repairable;
    workable: Workable;
    hauntable: Hauntable;
    inspectable: Inspectable;
  };
  /** inst._ispathfinding. */
  declare _ispathfinding: boolean;
  /** inst._pfpos: the Pathfinder wall it registered, once InitializePathFinding listens. */
  declare _pfwall: PathfindingWall | undefined;
}

const OnIsPathFindingDirty: Lua.OnIsPathFindingDirty = inst => {
  inst._pfwall?.set(inst._ispathfinding);
};

/** Delayed so the wall is at its position before it is added. */
const InitializePathFinding: Lua.InitializePathFinding = inst => {
  inst._pfwall = new PathfindingWall(inst.worldServices?.pathfinder, () => inst.position);
  OnIsPathFindingDirty(inst);
};

const makeobstacle: Lua.makeobstacle = inst => {
  inst.physics.SetActive(true);
  inst._ispathfinding = true;
  OnIsPathFindingDirty(inst);
};

const clearobstacle: Lua.clearobstacle = inst => {
  inst.physics.SetActive(false);
  inst._ispathfinding = false;
  OnIsPathFindingDirty(inst);
};

/** Lua's `%`: the remainder has the divisor's sign. */
const mod = (value: number, divisor: number) => value - Math.floor(value / divisor) * divisor;

/** The full variant is stable for a world position in DST units. */
export const resolveanimtoplay: Lua.resolveanimtoplay = (inst, percent) => {
  for (const { threshold, clips } of CONFIG.healthAnims) {
    if (percent > threshold) {
      continue;
    }
    if (clips.length === 1) {
      return clips[0];
    }
    // get a stable animation, by basing it on world position
    const x = Math.floor(inst.position.x / UNIT),
      z = Math.floor(inst.position.z / UNIT);
    const q1 = clips.length + 1,
      q2 = clips.length + 4;
    return clips[mod(mod(mod(x, q1) * (x + 3), q2) + mod(mod(z, q1) * (z + 3), q2), clips.length)]!;
  }
  throw new Error(`${inst.prefab} has no pose at ${percent}`);
};

function playHit(inst: WallInstance, anim_to_play: WallPose): void {
  // Only a standing wall is hit: `broken` is the pose at zero health alone.
  if (anim_to_play !== 'broken') {
    inst.AnimState.PlayAnimation(hitClip(anim_to_play));
    inst.AnimState.PushAnimation(poseClip(anim_to_play), false);
  }
}

const onhealthchange: Lua.onhealthchange = (inst, old_percent, new_percent) => {
  const anim_to_play = resolveanimtoplay(inst, new_percent);
  if (new_percent > 0) {
    if (old_percent <= 0) {
      makeobstacle(inst);
    }
    playHit(inst, anim_to_play);
  } else {
    if (old_percent > 0) {
      clearobstacle(inst);
    }
    inst.AnimState.PlayAnimation(poseClip(anim_to_play));
  }
};

const keeptargetfn: Lua.keeptargetfn = () => false;

/** health:OnLoad has already shown the loaded health. data.gridnudge is worldgen's alone and is not ported. */
const onload: Lua.onload = inst => {
  if (inst.components.health.IsDead()) {
    clearobstacle(inst);
  }
};

/** This project's record of a wall's health, in place of health:OnSave's own shape. */
function onsave(inst: WallInstance, data: EntityPersistData): void {
  const { health } = inst.components;
  data.health = { current: health.currenthealth, maximum: health.maxhealth };
}

const onremove: Lua.onremove = inst => {
  inst._ispathfinding = false;
  OnIsPathFindingDirty(inst);
};

const PLAYER_TAGS = ['player'];
/** A broken wall over the edge of the land is not rebuilt onto a player in its cell. Placers are not found by tag. */
const ValidRepairFn: Lua.ValidRepairFn = inst => {
  if (inst.physics.IsActive()) {
    return true;
  }
  const map = inst.worldServices?.groundMap,
    { position } = inst;
  if (!map || map.isLandTileAtPoint(position)) {
    return true;
  }
  if (map.isVisualGroundAtPoint(position)) {
    const cell = (value: number) => Math.floor(value / UNIT);
    for (const v of inst.TheSim.FindEntities(position, CONFIG.repairSearchRadius * UNIT, PLAYER_TAGS)) {
      if (v !== inst && v.IsVisible() && v.entityParent === undefined) {
        const { x, z } = v.position;
        if (cell(position.x) === cell(x) && cell(position.z) === cell(z)) {
          return false;
        }
      }
    }
  }
  return true;
};

/** DefaultBurntFn: one ash at the wall, then Remove. */
function onburnt(inst: WallInstance): void {
  const world = inst.worldServices,
    position = inst.position.clone();
  const ash = world?.spawnItem?.({ itemId: 'ash', count: 1 });
  if (ash) {
    world?.dropItem?.(ash, position);
  }
  inst.remove();
}

/** MakeMediumBurnable + MakeLargePropagator, with DefaultBurnFn / DefaultExtinguishFn / DefaultBurntFn. */
function makeBurnable(
  inst: WallInstance,
  spec: Extract<WallData, { readonly burnable: unknown }>['burnable'],
  { fire, scheduler }: PrefabWorldContext,
): void {
  if (!fire) {
    throw new Error(`${inst.prefab} needs the world's fire effects`);
  }
  const burn = new BurnableBinding(
    inst,
    {
      propagator: spec.propagator,
      ...('flashpoint' in spec
        ? { propagatorValues: { flashpoint: spec.flashpoint.base + Math.random() * spec.flashpoint.random } }
        : {}),
      burnTime: spec.burnTime,
      fxLevel: spec.fxLevel,
      onIgnite: () => {
        inst.persists = false;
      },
      onExtinguish: () => {
        inst.persists = true;
      },
      onBurnt: () => onburnt(inst),
    },
    { fire, scheduler },
  );
  burn.burnable.flammability = spec.flammability;
  inst.onRemove(() => burn.dispose());
}

/** MakeWallType(data): the placed wall. */
function MakeWallType(
  prefab: WallPrefabId,
  data: WallData,
  world: PrefabWorldContext,
): PrefabEntityDefinition<WallInstance> {
  const onhammered: Lua.onhammered = inst => {
    const num_loots = Math.max(1, Math.floor(data.maxloots * inst.components.health.GetPercent()));
    for (let i = 0; i < num_loots; i++) {
      inst.components.lootdropper.SpawnLootPrefab(data.loot);
    }
    inst.worldServices?.fx?.collapse?.('small', inst.position, data.collapseMaterial);
    inst.remove();
  };

  const onhit: Lua.onhit = inst => {
    inst.SoundEmitter!.PlaySound(data.hitSound);
    const healthpercent = inst.components.health.GetPercent();
    if (healthpercent > 0) {
      playHit(inst, resolveanimtoplay(inst, healthpercent));
    }
  };

  const onrepaired: Lua.onrepaired = inst => {
    inst.SoundEmitter!.PlaySound(data.buildSound);
    makeobstacle(inst);
  };

  const fn: Lua.fn = () => {
    const inst = new WallInstance(prefab, new SpriteState({ name: CONFIG.initialClip, held: true, billboard: true }));
    inst.BindWorld(world);
    inst.AddSoundEmitter();
    inst.deploySmartRadius = data.deployRadius * UNIT;
    declareWallArt(inst, data);
    for (const tag of data.tags) {
      inst.addTag(tag);
    }
    inst._pfwall = undefined;
    inst._ispathfinding = false;
    makeobstacle(inst);
    // Delay this because makeobstacle sets pathfinding on by default, but it is handled once the position is set.
    inst.DoTaskInTime(0, InitializePathFinding);
    inst.onRemove(() => onremove(inst));

    addComponent(inst, 'inspectable', Inspectable);
    addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst), STRUCTURE_LOOT_RECIPES);
    const combat = addComponent(inst, 'combat', Combat, () => inst.worldServices?.scheduler?.now ?? 0);
    combat.SetKeepTargetFunction(keeptargetfn);
    combat.onhitfn = onhit;
    const health = addComponent(inst, 'health', Health, data.maxhealth);
    health.SetCurrentHealth(data.health);
    health.ondelta = onhealthchange;
    health.nofadeout = data.nofadeout;
    health.canheal = data.canheal;
    if ('playerAbsorption' in data) {
      health.SetAbsorptionAmountFromPlayer(data.playerAbsorption);
    }
    if ('burnable' in data) {
      makeBurnable(inst, data.burnable, world);
    } else {
      health.fire_damage_scale = 0;
    }
    const workable = addComponent(inst, 'workable', Workable);
    workable.SetWorkAction(data.workable.action);
    workable.SetWorkLeft(data.workable.workLeft);
    workable.SetOnFinishCallback(onhammered);
    workable.SetOnWorkCallback(onhit);
    // walls.lua adds it before combat; this component reads health and workable when it is made.
    const repairable = addComponent(inst, 'repairable', Repairable, workable, data.repairMaterial);
    repairable.onrepaired = () => onrepaired(inst);
    repairable.testvalidrepairfn = () => ValidRepairFn(inst);
    // MakeHauntableWork: its work attempt is commented out, so the haunt returns false.
    if (world.scheduler) {
      const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
      hauntable.SetCooldown(data.hauntCooldown);
      hauntable.SetOnHauntFn(() => false);
    }
    inst.onRemove(() => {
      combat.onhitfn = undefined;
    });
    inst.OnLoad = onload;
    inst.OnSave = onsave;
    return inst;
  };

  return {
    fn,
    assets: { ...wallAssets(data), ...lightAssets(data) },
    // Every health anim and its _hit rests on its last frame: all of them are drawn by the shared batches.
    assetOptions: { instancedAnimations: 'all', ...('multColour' in data ? { colour: [1, 1, 1] as const } : {}) },
    skins: data.skins,
    // MakeObstaclePhysics(inst, .5); inst.Physics:SetDontRemoveOnSleep(true).
    physics: {
      make: (inst, radius) => MakeObstaclePhysics(inst, radius).SetDontRemoveOnSleep(true),
      radius: data.physicsRadius,
    },
    onSpawned: inst => {
      inst.CanMouseThrough = CanMouseThroughWithoutActions;
    },
  };
}

/** MakePlacer: the half-height pose of the placed wall, with the item's linked skin. */
export function wallPlacer(buildId: WallId): BuildingPlacerSpec {
  const prefab = wallPrefab(buildId);
  const data = CONFIG.walls[prefab];
  const { buildLabel, name } = definitions.walls[prefab];
  return {
    buildLabel,
    name,
    animation: CONFIG.initialClip,
    art: (resources, skin) => ({
      archive: wallAssets(data),
      initialize: entity => {
        entity.skinId = wallWorldSkin(buildId, skin);
        entity.sprite.setSkinSource({ art: resources.archives, archives: data.skins });
        declareWallArt(entity, data);
      },
    }),
  };
}

/**
 * The detached stack unit makes the wall at the snapped position. The generated signature has no map, which this port's
 * Deployable hands its ondeploy in place of the TheWorld global, and no result.
 */
function ondeploywall(
  inst: ItemEntity,
  pt: Vector3,
  _deployer: Parameters<Lua.ondeploywall>[2],
  map: DeployMap,
): boolean {
  const { prefab } = inst;
  if (!isWallItemId(prefab)) {
    throw new Error(`${prefab} builds no wall`);
  }
  const data = CONFIG.items[prefab];
  const wall = map.SpawnPrefab(data.wall, snapWallPoint(pt), wallWorldSkin(prefab, inst.skinId));
  if (!wall) {
    return false;
  }
  inst.remove();
  wall.SoundEmitter?.PlaySound(data.buildSound);
  return true;
}

/** itemfn's components; the stack and the inventory item come from the item metadata. */
export function configureWallItemEntity(inst: ItemEntity): void {
  const { prefab } = inst;
  if (!isWallItemId(prefab)) {
    return;
  }
  const data: WallItemData = CONFIG.items[prefab];
  for (const tag of data.tags) {
    inst.addTag(tag);
  }
  addComponent(inst, 'repairer', Repairer, data.repairer.material, 0, data.repairer.healthValue);
  if ('fuel' in data) {
    const fuel = addComponent(inst, 'fuel', Fuel);
    fuel.fuelvalue = data.fuel;
    fuel.fueltype = 'BURNABLE';
  }
  addComponent(inst, 'deployable', Deployable, (pt, deployer, map) => ondeploywall(inst, pt, deployer, map), {
    mode: 'WALL',
  });
}

/**
 * The wall items on the ground: ground art and floater from the catalog, burning, and MakeHauntableLaunch. The catalog
 * has no wall_stone_2_item or wall_ruins_2_item.
 */
export function wallItemPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    WALL_ITEM_IDS.filter(id => Object.hasOwn(GROUND_ART_DEFINITIONS, id)).map(id => {
      const data: WallItemData = CONFIG.items[id];
      const configure = (inst: ItemEntity) => {
        if ('burnable' in data) {
          bindBurnableItem(inst, world);
        }
        MakeHauntableLaunch(inst, world.scheduler, data.haunt);
      };
      return [id, groundItemPrefab(id, world, { configure, ...lightAssets(data) })];
    }),
  );
}

/** The placed walls the world's PrefabEntityManager registers. */
export function wallPrefabs(world: PrefabWorldContext) {
  return {
    prefabs: Object.fromEntries(
      WALL_PREFAB_IDS.map(prefab => [prefab, MakeWallType(prefab, CONFIG.walls[prefab], world)]),
    ) as Readonly<Record<WallPrefabId, PrefabEntityDefinition<WallInstance>>>,
  };
}
