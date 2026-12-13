import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { Timer } from '../../componets/src/timer';
import { AnimState } from '../../componets/src/animstate';
import { createTrapStateGraph, type TrapStateGraph } from '../../stategraphs/src/SGtrap';
import { addComponent } from './components';
import { Trap } from './components/trap';
import {
  TRAP_CONFIG as CONFIG,
  type fn as LuaFn,
  type on_float as OnFloat,
  type on_not_float as OnNotFloat,
  type on_usedup as OnUsedUp,
  type onharvested as OnHarvested,
} from './generated/trap.schema';
import type { ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import { MakeHauntableLaunch } from './standardcomponents';

export const TRAP_ID = 'trap';
export { TRAP_CONFIG } from './generated/trap.schema';

export class TrapItem extends ItemEntity {
  declare readonly components: ItemEntity['components'] & { trap: Trap; timer: Timer };
  declare sg?: TrapStateGraph;
  readonly sounds = CONFIG.sounds;
}

registerItemEntityClass(TRAP_ID, (...args) => new TrapItem(...args));

/** Lua 15–19. */
const onharvested: OnHarvested = inst => {
  if (inst.components.finiteuses) {
    inst.components.finiteuses.use(1);
  }
};

/** Lua 21–23. */
const on_float: OnFloat = inst => {
  inst.AnimState.PlayAnimation(CONFIG.clips.side.name, false);
};

/** Lua 25–27. */
const on_not_float: OnNotFloat = inst => {
  inst.AnimState.PlayAnimation(CONFIG.clips.idle.name, false);
};

/** Lua 29–35. ItemEntity.remove atomically removes the held slot before destroying the inst. */
const on_usedup: OnUsedUp & ((inst: ItemEntity) => boolean) = inst => inst.remove();

/** Lua 37–90. The shared item constructor creates the engine-facing item declarations and inventoryitem. */
function fn(world: ItemPrefabWorld): TrapItem & ReturnType<LuaFn> {
  // Lua 38–44.
  const inst = world.newItem(TRAP_ID, (...args) => new TrapItem(...args));
  inst.AddSoundEmitter();
  // Lua 48–54. Fixed bank and build are in the prefab definition.
  inst.AddMiniMapEntity().SetIcon(CONFIG.minimapIcon);
  inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true });
  const playback = new AnimState(world.scheduler, new Map(Object.entries(CONFIG.clipSeconds)), event =>
    inst.PushEvent(event),
  );
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, CONFIG.loop);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 56. The common floater declares splash and ripple through its normal path.
  bindItemWorld(inst, world, { floater: CONFIG.floater });
  // Not ported (Lua 58–62): this runtime constructs authoritative entities only.
  // inst.entity:SetPristine()
  // if not TheWorld.ismastersim then return inst end

  // Not ported (Lua 71): the app has no Quagmire mode.
  // if TheNet:GetServerGameMode() ~= "quagmire" then
  // Lua 72–75. The item component represents full uses by an absent saved count.
  inst.components.finiteuses.setMaxUses(CONFIG.maxUses);
  inst.components.finiteuses.setOnFinished(on_usedup);
  // Lua 78–81.
  const trap = addComponent(inst, 'trap', Trap, world.scheduler, {
    ...CONFIG.detection,
    starvationTime: CONFIG.tuning.TOTAL_DAY_TIME * 2,
  });
  trap.targettag = CONFIG.targetTag;
  trap.SetOnHarvestFn(onharvested);
  trap.baitsortorder = CONFIG.baitSortOrder;
  // Lua 83–87.
  inst.ListenForEvent('floater_startfloating', on_float);
  inst.ListenForEvent('floater_stopfloating', on_not_float);
  MakeHauntableLaunch(inst, world.scheduler, {
    chance: CONFIG.tuning.HAUNT_CHANCE_ALWAYS,
    cooldown: CONFIG.tuning.HAUNT_COOLDOWN_SMALL,
    speed: CONFIG.tuning.LAUNCH_SPEED_SMALL,
    value: CONFIG.tuning.HAUNT_TINY,
  });
  inst.SetStateGraph(entity => createTrapStateGraph(entity, world.scheduler));
  return inst;
}

// Lua 46, MakeInventoryPhysics. The manager registers the resulting body with the scene.
function makeInventoryPhysics(inst: ItemEntity): void {
  const { mass, friction, damping, restitution, group, mask, radius } = CONFIG.physics;
  inst.physics.SetMass(mass);
  inst.physics.SetFriction(friction);
  inst.physics.SetDamping(damping[0]);
  inst.physics.SetRestitution(restitution);
  inst.physics.SetCollisionGroup(group);
  inst.physics.SetCollisionMask(...mask);
  inst.physics.SetSphere(radius);
}

export function trapPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => fn(world),
    assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    physics: { make: makeInventoryPhysics, radius: CONFIG.physics.radius },
    onSpawned(inst) {
      world.configureItem(inst);
      // Saves made by the old static converter preserved just the drawn empty/full variant.
      if (inst instanceof TrapItem && inst.variant !== undefined) {
        if (!inst.saveRecord?.components.trap) {
          inst.components.trap.OnLoad({
            sprung: true,
            ...(inst.variant === 'full' ? { loot: [] } : {}),
          });
        }
        inst.variant = undefined;
      }
    },
  };
}
