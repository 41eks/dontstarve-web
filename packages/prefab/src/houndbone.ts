import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import { SpawnPrefab } from './SpawnPrefab';

export const HOUNDBONE_ID = 'houndbone' as const;
/** houndbone.lua `names`: bonetype 1..3 selects piece1..piece3. */
export const HOUNDBONE_PIECES = ['piece1', 'piece2', 'piece3'] as const;
// houndbone.lua SetSharedLootTable('houndbone', ...)
SetSharedLootTable('houndbone', [['boneshard', 1]]);

/** houndbone.lua onsave: data.bonetype. */
export interface HoundboneSaveState {
  bonetype: number;
}

/** prefabs/houndbone.lua fn: a piece of hound remains, hammered once into boneshards (and, for piece3, maybe a houndstooth). */
export class HoundboneInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { workable: Workable; lootdropper: LootDropper };
  bonetype = 1;

  constructor(position: ReadonlyVector3) {
    super(HOUNDBONE_ID, new SpriteState({ name: 'piece1', billboard: true }));
    this.setPosition(position.x, 0, position.z);
    this.sprite.playOnce('piece1');
    this.addTag('bone');

    const workable = addComponent(this, 'workable', Workable);
    workable.SetWorkAction('HAMMER');
    workable.SetWorkLeft(1);
    workable.SetOnFinishCallback(() => onhammered(this));
    const lootdropper = addComponent(this, 'lootdropper', LootDropper);
    lootdropper.SetChanceLootTable('houndbone');

    SetBoneType(this, 1 + Math.floor(Math.random() * HOUNDBONE_PIECES.length));

    // workable.savestate is false: a surviving bone reloads with its full work count.
    this.OnSave = (_inst, data) => {
      data.houndbone = { bonetype: this.bonetype };
    };
    this.OnLoad = (_inst, data) => {
      if (data.houndbone?.bonetype !== undefined) {
        SetBoneType(this, data.houndbone.bonetype);
      }
    };
  }
}

function SetBoneType(inst: HoundboneInstance, bonetype: number): void {
  if (!Number.isInteger(bonetype) || bonetype < 1 || bonetype > HOUNDBONE_PIECES.length) {
    throw new RangeError(`Unsupported houndbone type: ${bonetype}`);
  }
  inst.bonetype = bonetype;
  inst.sprite.playOnce(HOUNDBONE_PIECES[bonetype - 1]);
  inst.components.lootdropper.ClearChanceLoot();
  if (bonetype === 3) {
    inst.components.lootdropper.AddChanceLoot('houndstooth', 0.5);
  }
}

function onhammered(inst: HoundboneInstance): void {
  inst.components.lootdropper.DropLoot();
  SpawnPrefab('collapse_small', inst.position)?.SetMaterial('rock');
  inst.remove();
}

/** The Prefab houndbone.lua returns. */
export function houndbonePrefabs(): Readonly<Record<typeof HOUNDBONE_ID, PrefabEntityDefinition<HoundboneInstance>>> {
  return {
    [HOUNDBONE_ID]: {
      fn: position => new HoundboneInstance(position),
      assets: { animationArchive: 'hound_base.zip', buildArchives: ['hound_base.zip'], bank: 'houndbase' },
      assetOptions: { instancedAnimations: 'all' },
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    },
  };
}

export const houndboneRegistration = {
  create: houndbonePrefabs,
  families: { houndbones: definePrefabIds([HOUNDBONE_ID], true) },
};
