import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Deployable, type DeployMap } from '../../componets/src/deployable';
import { Repairer } from '../../componets/src/repairer';
import { addComponent } from './components';
import { FOSSIL_STALKER_CONFIG, FossilStalkerInstance } from './fossil_stalker';
import {
  FOSSIL_PIECE_CONFIG as CONFIG,
  type fn as LuaFactory,
  type ondeploy as OnDeploy,
  type onload as OnLoad,
  type onsave as OnSave,
  type SetFossilType as SetFossilTypeFn,
} from './generated/fossil_piece.schema';
import { bindItemWorld, recordedFloatEffects, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch, PreventCharacterCollisionsWithPlacedObjects, WORLD_SCALE } from './standardcomponents';
import { configureTradableEntity } from './tradable';

export { FOSSIL_PIECE_CONFIG } from './generated/fossil_piece.schema';

export type FossilType = (typeof CONFIG.types)[number];

export class FossilPieceInstance extends ItemEntity {
  declare fossiltype: FossilType;
}
registerItemEntityClass(CONFIG.prefab, (...args) => new FossilPieceInstance(...args));

const SetFossilType: SetFossilTypeFn = (inst, fossiltype) => {
  if (inst.fossiltype !== fossiltype) {
    inst.fossiltype = fossiltype;
    inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.typeClips[fossiltype - CONFIG.initialType]!].name, CONFIG.loop);
  }
};

const onsave: OnSave = (inst, data) => {
  data.fossiltype = inst.fossiltype;
};

const onload: OnLoad = (inst, data) => {
  if (data.fossiltype !== undefined && CONFIG.types.includes(data.fossiltype)) {
    SetFossilType(inst, data.fossiltype);
  }
};

/** DeployMap carries the shared world's SpawnPrefab, the extra dependency of the Lua callback. */
const ondeploy = (
  inst: Parameters<OnDeploy>[0],
  point: Parameters<OnDeploy>[1],
  map: DeployMap,
): ReturnType<OnDeploy> => {
  const mound = map.SpawnPrefab(CONFIG.deploy.prefab, point);
  if (!(mound instanceof FossilStalkerInstance)) {
    return false;
  }
  mound.SoundEmitter?.PlaySound(CONFIG.deploy.sound);
  PreventCharacterCollisionsWithPlacedObjects(mound, FOSSIL_STALKER_CONFIG.physicsHeight);
  return inst.components.stackable.Consume();
};

const floating = {
  floater: CONFIG.floater,
  effects: recordedFloatEffects(CONFIG.effects),
};

export function fossilPiecePrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const fn: LuaFactory = () => {
    const inst = world.newItem(CONFIG.prefab);
    if (!(inst instanceof FossilPieceInstance)) {
      throw new Error('Expected a fossil_piece instance');
    }
    inst.AddSoundEmitter();
    inst.pickupsound = CONFIG.pickupSound;
    inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.initialClip].name, held: !CONFIG.loop, billboard: true });
    SetFossilType(inst, CONFIG.initialType);
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    bindItemWorld(inst, world, floating);
    SetFossilType(inst, CONFIG.types[Math.floor(Math.random() * CONFIG.types.length)]!);

    configureTradableEntity(inst);
    MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
    const { placer } = CONFIG.deploy;
    addComponent(inst, 'deployable', Deployable, (point, _deployer, map) => ondeploy(inst, point, map), {
      mode: 'DEFAULT',
      spacing: CONFIG.deploy.spacing * WORLD_SCALE,
      placer: {
        animationArchive: FOSSIL_STALKER_CONFIG.archive,
        bank: placer.bank,
        build: placer.build,
        animation: FOSSIL_STALKER_CONFIG.clips[placer.clip].name,
      },
    });
    addComponent(inst, 'repairer', Repairer, CONFIG.repairer.material, CONFIG.repairer.work);
    inst.OnSave = onsave;
    inst.OnLoad = onload;
    return inst;
  };
  return {
    fn,
    assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
    onSpawned: inst => world.configureItem(inst),
  };
}
