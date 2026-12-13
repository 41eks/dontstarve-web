import { SpriteState } from '@dontstarve-web/display';
import { twoFacingFromRotation } from '@dontstarve-web/animation/facing';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createMemo, createRenderEffect, watchSignal } from '@dontstarve-web/signals';
import { addComponent } from './components';
import { Pickable } from './components/pickable';
import type { Burnable } from '../../componets/src/burnable';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import type { Propagator } from '../../componets/src/propagator';
import { WORMLIGHT_PLANT_CONFIG as CONFIG } from './generated/wormlight_plant.schema';
import { groundLootSpawner } from './groundPrefab';
import type { PrefabLocalLight } from './localLight';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { BurnableBinding } from './treeFire';
import { DefaultBurnFn, DefaultBurntFn, DefaultExtinguishFn } from './standardcomponents';
import type { PlantPrefabWorld } from './worldContext';

export const WORMLIGHT_PLANT_ID = CONFIG.prefab;
export const WORMLIGHT_PLANT_REGROW_TIME = CONFIG.regrowTime;
export const WORMLIGHT_PLANT_ANIMATION_ARCHIVE = CONFIG.archive;
export const WORMLIGHT_PLANT_BUILD_ARCHIVE = `${CONFIG.build}.zip`;
const { clips } = CONFIG;
const FRAMES = 1 / 30;

/** wormlight_plant.lua's Light values, with the source radius converted to scene units. */
export const WORMLIGHT_PLANT_LIGHT: PrefabLocalLight = {
  radius: dstUnitsToWorld(CONFIG.light.radius),
  intensity: CONFIG.light.intensity,
  falloff: CONFIG.light.falloff,
  colour: CONFIG.light.colour,
};

/** wormlight_plant.lua fn. */
export class WormlightPlantInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    burnable: Burnable;
    propagator: Propagator;
    hauntable: Hauntable;
  };
  /** inst.scrapbook_anim: the clip the scrapbook shows. */
  scrapbook_anim?: string;
}

/** wormlight_plant.lua onregenfn: grow into the looping berry idle, the light back 8 frames later. */
function onregenfn(inst: WormlightPlantInstance): void {
  inst.AnimState.PlayAnimation(clips.grow.name);
  inst.AnimState.PushAnimation(clips.berry_idle.name, true);
  inst.DoTaskInTime(8 * FRAMES, () => {
    inst.light.set(WORMLIGHT_PLANT_LIGHT);
  });
}

/** wormlight_plant.lua makeemptyfn: a picked plant loads into the picked pose, dark. */
function makeemptyfn(inst: WormlightPlantInstance): void {
  inst.AnimState.PlayAnimation(clips.picking.name);
  inst.AnimState.PushAnimation(clips.picked.name);
  inst.light.set(null);
}

/** wormlight_plant.lua onpickedfn: the picking pose, dark. */
function onpickedfn(inst: WormlightPlantInstance): void {
  inst.AnimState.PlayAnimation(clips.picking.name);
  inst.AnimState.PushAnimation(clips.picked.name);
  inst.light.set(null);
}

/**
 * wormlight_plant.lua fn: a glowing pickable worm light. The light, the two-facing art and the random rotation are
 * the source's; the minimap entity has no icon (commented out in Lua).
 */
function fn(world: PlantPrefabWorld): WormlightPlantInstance {
  const inst = new WormlightPlantInstance(
    WORMLIGHT_PLANT_ID,
    new SpriteState({ name: clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.AddSoundEmitter();
  inst.BindScheduler(world.scheduler);
  // Transform:SetTwoFaced(): the art has two facings, chosen by rotation and camera heading.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.scrapbook_anim = CONFIG.scrapbookAnim;
  inst.light.set(WORMLIGHT_PLANT_LIGHT);

  // MasterSim only in Lua (after SetPristine); the port builds one instance.
  inst.setRotation(CONFIG.rotation.base + Math.random() * CONFIG.rotation.span);

  const pickable = addComponent(
    inst,
    'pickable',
    Pickable,
    undefined,
    undefined,
    1,
    () => onpickedfn(inst),
    () => onregenfn(inst),
    undefined,
    {
      scheduler: world.scheduler,
      onEmpty: () => makeemptyfn(inst),
    },
  );
  pickable.picksound = CONFIG.pickable.picksound;
  pickable.SetUp(CONFIG.pickable.product, CONFIG.regrowTime);

  addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));

  addComponent(inst, 'inspectable', Inspectable);

  // MakeMediumBurnable + MakeSmallPropagator.
  const burn = new BurnableBinding(
    inst,
    {
      propagator: CONFIG.propagator,
      burnTime: CONFIG.burnable.burnTime,
      fxLevel: CONFIG.burnable.fxLevel,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => DefaultBurntFn(inst, world),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());
  // MakeHauntableIgnite(inst), without SetOnHauntFn (a released no-op that returns false).
  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetCooldown(CONFIG.hauntable.cooldown);

  return inst;
}

/** The wormlight plant Prefab wormlight_plant.lua returns. */
export function wormlightPlantPrefabs(
  world: PlantPrefabWorld,
): Readonly<Record<typeof WORMLIGHT_PLANT_ID, PrefabEntityDefinition<WormlightPlantInstance>>> {
  return {
    [WORMLIGHT_PLANT_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [`${CONFIG.build}.zip`],
        bank: CONFIG.bank,
      },
      onSpawned: inst => {
        // Transform:SetTwoFaced: the drawn side follows the rotation and the camera heading, and only matters while
        // the entity is awake.
        const awake = createMemo(() => inst.status.get() === 'active');
        const heading = world.cameraHeading
          ? watchSignal(world.cameraHeading, stop => inst.onRemove(stop), awake)
          : undefined;
        let facing: number | undefined;
        inst.onRemove(
          createRenderEffect(() => {
            const next = twoFacingFromRotation(inst.rotation, heading?.get() ?? 0);
            if (next !== facing) {
              inst.sprite.setFacing((facing = next));
            }
          }),
        );
        inst.onRemove(() => awake.dispose());
      },
    },
  };
}

export const wormlightPlantRegistration = {
  create: wormlightPlantPrefabs,
  families: { wormlightPlants: definePrefabIds([WORMLIGHT_PLANT_ID], true) },
};
