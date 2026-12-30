import { SpriteState } from '@dontstarve-web/display';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Wardrobe } from '../../componets/src/wardrobe';
import { Workable } from '../../componets/src/workable';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { buildingPlacer, buildingPrefab, MakeBuildingPersist, SaveBuilding } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import { PrefabInstance } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import type { SoundEmitter } from './soundEmitter';
import {
  DefaultBurntStructureFn,
  onloadBurnt,
  onsaveBurnt,
  PreventCharacterCollisionsWithPlacedObjects,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import { BurnableBinding } from './treeFire';
import type { PrefabWorldContext } from './worldContext';
import { SpawnPrefab } from './SpawnPrefab';

export const WARDROBE_ID = 'wardrobe' as const;

const declaration = definitions.animatedBuildings.wardrobe;

/** wardrobe.lua MakePlacer("wardrobe_placer", "wardrobe", "wardrobe", "closed"). */
export const WARDROBE_PLACER = buildingPlacer(declaration, 'wardrobe');

/** The inst wardrobe.lua's fn returns. */
export class WardrobeInstance extends PrefabInstance {
  declare readonly components: Omit<PrefabInstance['components'], 'wardrobe'> & {
    wardrobe?: Wardrobe<WardrobeInstance>;
    inspectable?: Inspectable;
  };
  declare SoundEmitter: SoundEmitter;
}

/** Lua 13-19 */
function onchangein(inst: WardrobeInstance): void {
  // Lua 14
  if (!inst.hasTag('burnt')) {
    // Lua 15-17
    inst.AnimState.PlayAnimation('active');
    inst.AnimState.PushAnimation('closed', false);
    inst.SoundEmitter.PlaySound('dontstarve/common/wardrobe_active');
  }
}

/** Lua 21-26 */
function onopen(inst: WardrobeInstance): void {
  // Lua 22
  if (!inst.hasTag('burnt')) {
    // Lua 23-24
    inst.AnimState.PlayAnimation('open');
    inst.SoundEmitter.PlaySound('dontstarve/common/wardrobe_open');
  }
}

/** Lua 28-35 */
function onclose(inst: WardrobeInstance): void {
  // Lua 29-30
  if (!inst.hasTag('burnt')) {
    if (inst.AnimState.IsCurrentAnimation('open')) {
      // Lua 31-32
      inst.AnimState.PlayAnimation('cancel');
      inst.SoundEmitter.PlaySound('dontstarve/common/wardrobe_close');
    }
  }
}

/** Lua 37-47 */
function onhammered(inst: WardrobeInstance): void {
  // Lua 38-40
  if (inst.components.burnable?.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  // Lua 41
  inst.components.lootdropper!.DropLoot();
  // Lua 43-45: SpawnPrefab("collapse_big"), SetMaterial("wood")
  SpawnPrefab('collapse_big', inst.position)?.SetMaterial('wood');
  // Lua 46
  inst.remove();
}

/** Lua 49-58 */
function onhit(inst: WardrobeInstance): void {
  // Lua 50-54
  if (!inst.hasTag('burnt')) {
    inst.AnimState.PlayAnimation('hit');
    inst.AnimState.PushAnimation('closed', false);
    inst.SoundEmitter.PlaySound('dontstarve/common/wardrobe_hit');
  }
  // Lua 55-57
  inst.components.wardrobe?.EndAllChanging();
}

/** Lua 60-65 */
function onbuilt(inst: WardrobeInstance): void {
  // Lua 61-63
  inst.AnimState.PlayAnimation('place');
  inst.AnimState.PushAnimation('closed', false);
  inst.SoundEmitter.PlaySound('dontstarve/common/wardrobe_craft');
  // Lua 64; MakeObstaclePhysics' default height of 2.
  PreventCharacterCollisionsWithPlacedObjects(inst, 2);
}

/** Lua 67-71, with the skin the building save shape keeps beside data.burnt. */
function onsave(inst: PrefabInstance, data: EntityPersistData): void {
  SaveBuilding(inst, data);
  // Lua 68-70
  onsaveBurnt(inst, data);
}

/** Lua 73-77 */
function onload(inst: PrefabInstance, data: EntityPersistData): void {
  // Lua 74-76
  onloadBurnt(inst, data);
}

/** Lua 79-139 */
function fn(world: PrefabWorldContext): WardrobeInstance {
  const { fire } = world;
  if (!fire) {
    throw new Error("A wardrobe needs the world's fire effects");
  }
  const inst = new WardrobeInstance(
    WARDROBE_ID,
    new SpriteState({ name: declaration.idleAnimation, held: true, billboard: true }),
  );
  inst.BindWorld(world);
  MakeBuildingPersist(inst);
  // Lua 84
  inst.AddSoundEmitter();
  // Lua 88-90 and 101: the obstacle of radius .75 and the minimap icon are the building declaration's below.
  // Lua 92
  inst.addTag('structure');
  // Lua 95: wardrobe (from wardrobe component) added to pristine state for optimization
  inst.addTag('wardrobe');
  // Lua 97-99
  inst.AnimState.PlayAnimation('closed');
  //@LUA 103: snow cover is not ported for buildings.

  // Lua 113
  addComponent(inst, 'inspectable', Inspectable);
  // Lua 114-118
  const wardrobe = addComponent(inst, 'wardrobe', Wardrobe<WardrobeInstance>);
  wardrobe.SetChangeInDelay(20 * FRAMES);
  wardrobe.onchangeinfn = onchangein;
  wardrobe.onopenfn = onopen;
  wardrobe.onclosefn = onclose;

  // Lua 120
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst));
  // Lua 121-125
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction('HAMMER');
  workable.SetWorkLeft(4);
  workable.SetOnFinishCallback(onhammered);
  workable.SetOnWorkCallback(onhit);

  // Lua 127-128: MakeLargeBurnable(inst, nil, nil, true) and MakeMediumPropagator(inst)
  const burn = new BurnableBinding(
    inst,
    {
      burnTime: 30,
      fxLevel: 4,
      propagator: 'medium',
      onExtinguish: () => {
        inst.SoundEmitter.PlaySound('dontstarve/common/fireOut');
      },
      onBurnt: () => {
        DefaultBurntStructureFn(inst);
        burn.dispose();
      },
    },
    { fire },
  );
  inst.onRemove(() => burn.dispose());

  // Lua 130
  inst.ListenForEvent('onbuilt', onbuilt);

  // Lua 132-133
  inst.OnSave = onsave;
  inst.OnLoad = onload;

  // Not ported (Lua 135): MakeSnowCovered(inst), as above.
  // Lua 136: MakeHauntableWork's work attempt is commented out in the source (#HAUNTFIX), so a haunt does nothing.
  return inst;
}

/** The Prefab table wardrobe.lua returns; the placer is the build flow's. */
export function wardrobePrefabs(world: PrefabWorldContext) {
  return {
    [WARDROBE_ID]: {
      ...buildingPrefab(declaration, 'wardrobe', 0.75, () => fn(world)),
      minimapIcon: 'wardrobe.png',
    },
  };
}
