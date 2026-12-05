import * as THREE from 'three';
import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable, HAUNT_COOLDOWN_SMALL } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { ObjectSpawner } from '../../componets/src/objectspawner';
import { SavedRotation } from '../../componets/src/savedrotation';
import { Workable } from '../../componets/src/workable';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import type { SpawnGroundItem } from './groundPrefab';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';

export const TELEBASE_ID = 'telebase' as const;
/** prefabskins.lua PREFAB_SKINS.telebase; telebase_init_fn swaps the build, keeping the staff_purple_base_ground bank. */
export const TELEBASE_SKINS = ['telebase_crystal', 'telebase_hallowpylon', 'telebase_mystical'] as const;

/** commonfn SetWorkLeft(4). */
const TELEBASE_WORK = 4;
/** LAYER_BACKGROUND with SetSortOrder(3): flat on the ground above the turf. */
const BACKGROUND_MESH_ORDER = -0.5 + (3 - 3) * 0.01;

export interface TelebaseWorld {
  /** hauntable.lua's cooldown timer. */
  scheduler: GameTimeScheduler;
  /** lootdropper:SpawnLootPrefab; the loot's display loads its art. */
  spawnGroundItem: SpawnGroundItem;
}

/**
 * telebase.lua commonfn. Not ported: every callback it registers (workable's onhit / ondestroyed, objectspawner's
 * NewObject, inspectable's getstatus, MakeHauntableWork's haunt fn, the onbuilt / ondeconstructstructure / onremove
 * listeners), `inst.onteleto` / `inst.canteleto`, the TELEBASES registry and FindNearestActiveTelebase, the gemsocket
 * prefab it spawns, the vault orb destination and the telebase_placer.
 */
export class TelebaseInstance extends PrefabInstance {
  declare readonly prefab: typeof TELEBASE_ID;
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    workable: Workable;
    hauntable: Hauntable;
    lootdropper: LootDropper;
    objectspawner: ObjectSpawner<TelebaseInstance, PrefabInstance>;
    savedrotation: SavedRotation;
  };
  /** commonfn inst.scrapbook_speechstatus. */
  scrapbook_speechstatus?: string;
}

function commonfn(world: TelebaseWorld): TelebaseInstance {
  // SetBuild / SetBank("staff_purple_base_ground") are the definition's assets; PlayAnimation("idle") plays once.
  const inst = new TelebaseInstance(TELEBASE_ID, new SpriteState({ name: 'idle' }));
  inst.sprite.playOnce('idle');
  // MiniMapEntity:SetIcon("telebase.png"): the definition's minimapIcon.
  inst.addTag('telebase');
  // SetOrientation(ANIM_ORIENTATION.OnGround), SetLayer(LAYER_BACKGROUND), SetSortOrder(3).
  inst.sprite.setGround(0);
  inst.sprite.setMeshOrder(BACKGROUND_MESH_ORDER);

  inst.scrapbook_speechstatus = 'VALID';

  addComponent(inst, 'inspectable', Inspectable);

  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction('HAMMER');
  workable.SetWorkLeft(TELEBASE_WORK);

  // MakeHauntableWork(inst): the cooldown; its haunt fn is not registered.
  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetCooldown(HAUNT_COOLDOWN_SMALL);

  addComponent(inst, 'lootdropper', LootDropper, (prefab, position) =>
    world.spawnGroundItem(
      { ...GROUND_ITEM_DEFINITIONS[prefab], itemId: prefab, count: 1 },
      new THREE.Vector3(position.x, position.y, position.z),
    ),
  );

  // SpawnObject("gemsocket"): gemsocket is not ported, so no object is spawned.
  addComponent(inst, 'objectspawner', ObjectSpawner<TelebaseInstance, PrefabInstance>, () => undefined);

  addComponent(inst, 'savedrotation', SavedRotation);
  return inst;
}

/** The Prefab telebase.lua returns, with its PREFAB_SKINS. */
export function telebasePrefabs(
  world: TelebaseWorld,
): Readonly<Record<typeof TELEBASE_ID, PrefabEntityDefinition<TelebaseInstance>>> {
  return {
    [TELEBASE_ID]: {
      fn: () => commonfn(world),
      assets: {
        animationArchive: 'staff_purple_base_ground.zip',
        buildArchives: ['staff_purple_base_ground.zip'],
        bank: 'staff_purple_base_ground',
      },
      skins: Object.fromEntries(TELEBASE_SKINS.map(id => [id, `dynamic/${id}.zip`])),
      minimapIcon: 'telebase.png',
    },
  };
}

export const telebaseRegistration = {
  create: telebasePrefabs,
  families: { telebases: definePrefabIds([TELEBASE_ID], true) },
};
