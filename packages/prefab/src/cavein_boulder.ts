import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { definePrefabIds } from './prefabRegistration';
import { Workable } from '../../componets/src/workable';
import * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import { MakeHeavyObstaclePhysics } from './standardcomponents';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { addComponent } from './components';
import type { SpawnGroundItem } from './groundPrefab';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { PlaySound } from './sound';
import { LaunchAt } from './physics';

export const CAVEIN_BOULDER_ID = 'cavein_boulder' as const;
/** cavein_boulder.lua OnSave: symbol variation and the ground/raised formation pose. */
export interface CaveinBoulderSave {
  variation: number;
  raised?: true;
  formed?: true;
}

const NUM_VARIATIONS = 8;
const PHYSICS_RADIUS = 0.75;
/** tuning.lua CAVEIN_BOULDER_MINE. */
const CAVEIN_BOULDER_MINE = 3;

SetSharedLootTable(CAVEIN_BOULDER_ID, [
  ['rocks', 1],
  ['rocks', 1],
  ['rocks', 0.4],
  ['flint', 0.1],
]);

export interface CaveinBoulderWorld {
  /** lootdropper:SpawnLootPrefab; the loot's display loads its art. */
  spawnGroundItem: SpawnGroundItem;
}

interface Worker {
  sg?: { hasStateTag(tag: string): boolean };
  getPosition?(): { x: number; z: number };
}

/**
 * cavein_boulder.lua fn, for a boulder standing in the world: carrying, falling, wobbling and the formation's
 * entity tracking are not ported.
 */
export class CaveinBoulderInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { lootdropper: LootDropper };
  variation = 1;
  raised?: true;
  formed?: true;
  readonly world: CaveinBoulderWorld;

  constructor(world: CaveinBoulderWorld) {
    super(CAVEIN_BOULDER_ID, new SpriteState({ name: 'idle', billboard: true }));
    this.world = world;
    this.sprite.playOnce('idle');
    this.addTag('heavy');
    this.addTag('boulder');
    this.addTag('caveindebris');
    const lootdropper = addComponent(this, 'lootdropper', LootDropper, (loot, position) =>
      world.spawnGroundItem(
        { ...GROUND_ITEM_DEFINITIONS[loot], itemId: loot, count: 1 },
        new THREE.Vector3(position.x, position.y, position.z),
      ),
    );
    lootdropper.SetChanceLootTable(CAVEIN_BOULDER_ID);

    const workable = addComponent(this, 'workable', Workable);
    workable.SetWorkAction('MINE');
    workable.SetWorkLeft(CAVEIN_BOULDER_MINE);
    workable.SetOnFinishCallback(OnWorked);
    SetVariation(this, 1 + Math.floor(Math.random() * NUM_VARIATIONS));
  }
}

/** cavein_boulder.lua OnWorked: rock_break_fx has no art, so its local proxy only plays this sound. */
function OnWorked(inst: CaveinBoulderInstance, worker: Worker): void {
  PlaySound('dontstarve/wilson/rock_break', inst.position);
  const { lootdropper } = inst.components;
  if (inst.raised) {
    lootdropper.DropLoot(new THREE.Vector3(inst.position.x, dstUnitsToWorld(2), inst.position.z));
  } else if (inst.formed && worker.sg?.hasStateTag('working')) {
    for (const v of lootdropper.GenerateLoot()) {
      const loot = inst.world.spawnGroundItem({ ...GROUND_ITEM_DEFINITIONS[v], itemId: v, count: 1 }, inst.position);
      // Not ported (Lua 110): the boulder has no inventoryitem moisture to inherit.
      //   loot.components.inventoryitem:InheritMoisture(inst.components.inventoryitem:GetMoisture(), inst.components.inventoryitem:IsWet())
      LaunchAt(loot, inst, worker, 1, 1);
    }
  } else {
    lootdropper.DropLoot(inst.position);
  }
  inst.remove();
}

/** cavein_boulder.lua SetVariation: variation 1 is the build's own swap_boulder symbol. */
function SetVariation(inst: CaveinBoulderInstance, variation: number): void {
  const overridden = inst.variation > 1;
  inst.variation = variation;
  if (variation > 1) {
    inst.sprite.setSymbolOverride('swap_boulder', 'swap_cavein_boulder.zip', `swap_boulder${variation}`);
  }
  // ClearOverrideSymbol: back to the build's own symbol.
  else if (overridden) {
    inst.sprite.setSymbolOverride('swap_boulder', 'swap_cavein_boulder.zip', 'swap_boulder');
  }
}

/** cavein_boulder.lua SetRaised(inst, true) for a boulder in the world, and its UpdateActions. */
function SetRaised(inst: CaveinBoulderInstance): void {
  if (inst.raised) {
    return;
  }
  inst.raised = true;
  inst.sprite.playOnce('idle_raised');
  inst.components.workable!.SetWorkable(false);
}

function OnSave(inst: CaveinBoulderInstance, data: EntityPersistData): void {
  data.caveinBoulder = {
    variation: inst.variation,
    ...(inst.raised && { raised: true }),
    ...(inst.formed && !inst.raised && { formed: true }),
  };
}

/** cavein_boulder.lua OnPreLoad; the falling position is not ported. */
function OnPreLoad(inst: CaveinBoulderInstance, { caveinBoulder: data }: EntityPersistData): void {
  SetVariation(inst, Math.floor(data?.variation ?? 1 + Math.random() * NUM_VARIATIONS));
  if (data?.raised) {
    SetRaised(inst);
  }
  if (data?.formed || data?.raised) {
    inst.formed = true;
  }
}

/** The cavein_boulder Prefab; its dust FX prefabs are not ported. */
export function caveinBoulderPrefabs(
  world: CaveinBoulderWorld,
): Readonly<Record<typeof CAVEIN_BOULDER_ID, PrefabEntityDefinition<CaveinBoulderInstance>>> {
  return {
    [CAVEIN_BOULDER_ID]: {
      fn: () => {
        const inst = new CaveinBoulderInstance(world);
        inst.OnSave = OnSave;
        inst.OnPreLoad = OnPreLoad;
        return inst;
      },
      assets: {
        animationArchive: 'cavein_boulder.zip',
        buildArchives: ['swap_cavein_boulder.zip'],
        bank: 'cavein_boulder',
      },
      assetOptions: { instancedAnimations: 'all' },
      physics: { make: MakeHeavyObstaclePhysics, radius: PHYSICS_RADIUS },
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    },
  };
}

export const caveinBoulderRegistration = {
  create: caveinBoulderPrefabs,
  families: { caveinBoulders: definePrefabIds([CAVEIN_BOULDER_ID], true) },
};
