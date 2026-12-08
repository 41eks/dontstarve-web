import { SpriteState } from '@dontstarve-web/display';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { Repairable } from '../../componets/src/repairable';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import {
  FOSSIL_STALKER_CONFIG as CONFIG,
  type fn as LuaFactory,
  type getstatus as GetStatus,
  type lootsetfn as LootSetFn,
  type onload as OnLoad,
  type onrepaired as OnRepaired,
  type onsave as OnSave,
  type onworked as OnWorked,
  type UpdateFossileMound as UpdateMound,
} from './generated/fossil_stalker.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeObstaclePhysics, WORLD_SCALE } from './standardcomponents';
import type { WorldFx } from './world_fx';

export { FOSSIL_STALKER_CONFIG } from './generated/fossil_stalker.schema';
export const FOSSIL_STALKER_ID = CONFIG.prefab;

export interface FossilStalkerSaveState {
  moundsize?: number;
  form?: number;
  wrong?: boolean;
}

interface FossilStalkerWorld {
  scheduler?: GameTimeScheduler;
  spawnLoot: LootSpawn;
  fx: Pick<WorldFx, 'collapse'>;
}

export class FossilStalkerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable<FossilStalkerInstance>;
    repairable: Repairable;
    hauntable: Hauntable;
  };
  declare moundsize: number;
  declare form: number;
  declare world: FossilStalkerWorld;
}

const UpdateFossileMound: UpdateMound = (inst, size, checkforwrong) => {
  if (size < CONFIG.wrongStartSize) {
    inst.form = CONFIG.initialForm;
  } else if (checkforwrong && inst.moundsize < CONFIG.wrongStartSize) {
    const [min, max] = CONFIG.formDraw;
    const draw = min + Math.floor(Math.random() * (max - min + 1));
    inst.form = Math.max(CONFIG.initialForm, draw);
  }
  inst.moundsize = size;
  inst.components.workable.SetWorkLeft(size);
  const clip = CONFIG.poses[size - CONFIG.size.min]![inst.form - CONFIG.initialForm]!;
  inst.AnimState.PlayAnimation(CONFIG.clips[clip].name, CONFIG.loop);
};

const lootsetfn: LootSetFn = lootdropper => {
  const inst = lootdropper.inst;
  if (inst instanceof FossilStalkerInstance) {
    lootdropper.SetLoot(Array.from({ length: inst.moundsize }, () => CONFIG.lootPrefab));
  }
};

const onworked: OnWorked = inst => {
  const position = inst.getPosition();
  inst.world.fx.collapse(CONFIG.collapse.size, position, CONFIG.collapse.material);
  inst.components.lootdropper.DropLoot(position);
  inst.remove();
};

const onrepaired: OnRepaired = inst => {
  UpdateFossileMound(inst, inst.moundsize + 1, true);
  inst.SoundEmitter?.PlaySound(CONFIG.repairSound);
};

const getstatus: GetStatus = inst =>
  inst.moundsize >= CONFIG.size.max ? (inst.form > CONFIG.initialForm ? 'FUNNY' : 'COMPLETE') : undefined;

const onsave: OnSave = (inst, data) => {
  const moundsize = inst.moundsize > CONFIG.size.min ? inst.moundsize : undefined;
  const form = inst.form > CONFIG.initialForm ? inst.form : undefined;
  if (moundsize !== undefined || form !== undefined) {
    data.fossilStalker = {
      ...(moundsize === undefined ? {} : { moundsize }),
      ...(form === undefined ? {} : { form }),
    };
  }
};

const onload: OnLoad = (inst, data) => {
  const saved = data.fossilStalker;
  const form = saved?.form ?? (saved?.wrong ? CONFIG.initialForm + 1 : CONFIG.initialForm);
  inst.form = Math.min(CONFIG.maxForm, Math.max(CONFIG.initialForm, form));
  const size = Math.min(CONFIG.size.max, Math.max(CONFIG.size.min, saved?.moundsize ?? CONFIG.size.min));
  UpdateFossileMound(inst, size, false);
};

export function fossilStalkerPrefabs(
  world: FossilStalkerWorld,
): Record<typeof FOSSIL_STALKER_ID, PrefabEntityDefinition<FossilStalkerInstance>> {
  const fn: LuaFactory = () => {
    if (!world.scheduler) {
      throw new Error('fossil_stalker needs the world scheduler for hauntable');
    }
    const inst = new FossilStalkerInstance(
      CONFIG.prefab,
      new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, held: !CONFIG.loop, billboard: true }),
    );
    inst.world = world;
    inst.AddSoundEmitter();
    inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
    inst.physicsRadiusOverride = CONFIG.physicsRadius;
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }

    addComponent(inst, 'inspectable', Inspectable).getstatus = viewed =>
      viewed instanceof FossilStalkerInstance ? getstatus(viewed) : undefined;
    addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetLootSetupFn(lootsetfn);
    const workable = addComponent(inst, 'workable', Workable<FossilStalkerInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetMaxWork(CONFIG.size.max);
    workable.SetWorkLeft(CONFIG.size.min);
    workable.SetOnWorkCallback(onworked);
    workable.savestate = CONFIG.workable.saveState;

    const repairable = addComponent(inst, 'repairable', Repairable, workable, CONFIG.repairable.material);
    repairable.onrepaired = () => onrepaired(inst);
    repairable.noannounce = CONFIG.repairable.noannounce;

    const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
    hauntable.SetCooldown(CONFIG.hauntCooldown);
    // MakeHauntableWork's work attempt is commented out (#HAUNTFIX).
    hauntable.SetOnHauntFn(() => false);

    inst.form = CONFIG.initialForm;
    UpdateFossileMound(inst, CONFIG.size.min, false);
    inst.OnSave = onsave;
    inst.OnLoad = onload;
    return inst;
  };
  return {
    [CONFIG.prefab]: {
      fn,
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physicsRadius, height: CONFIG.physicsHeight },
    },
  };
}

export const fossilStalkerRegistration = {
  create: fossilStalkerPrefabs,
  families: { fossilStalkers: definePrefabIds([CONFIG.prefab], true) },
};
