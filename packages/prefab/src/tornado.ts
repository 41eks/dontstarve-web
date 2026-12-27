import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { TornadoBrain } from '../../brains/src/tornadobrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { luaFunction } from '../../componets/src/luaTrace';
import { TornadoStateGraph, type TornadoStateGraph as TornadoGraph } from '../../stategraphs/src/SGtornado';
import { addComponent } from './components';
import { TORNADO_CONFIG as CONFIG } from './generated/tornado.schema';
import type * as Lua from './generated/tornado.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import { MakeInventoryPhysics, RemovePhysicsColliders } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/** prefabs/staff_tornado.lua's tornado, which the staff's spell spawns. The staff is ./staff_tornado. */
export const TORNADO_ID = CONFIG.prefab;

/** TheWorld and SpawnPrefab as tornado_fn, SGtornado.lua and tornadobrain.lua reach them. */
export type TornadoWorld = Pick<PrefabWorldContext, 'pathfinder'> & {
  fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'collapse'>;
  /** Map:IsPassableAtPoint, for the brain. */
  isWalkable(position: Vector3): boolean;
};

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));

/** Lua 1-6, without the staff's own archives. */
export const TORNADO_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.archive],
  bank: CONFIG.bank,
};

/** The tornado's inst: the fields tornado_fn and spawntornado keep on it, and the engine's AnimState clock. */
export class TornadoInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
  };
  declare sg: TornadoGraph;
  declare brain: TornadoBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover and animqueueover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** The lifetime's task. */
  task?: EntityTask;
  WINDSTAFF_CASTER?: PrefabInstance;
  WINDSTAFF_CASTER_ISPLAYER?: boolean;
  SetDuration!: Lua.SetDuration;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain.
  random(): number {
    return Math.random();
  }
}

// Lua 120-123
const ontornadolifetime: Lua.ontornadolifetime = luaFunction('ontornadolifetime', (inst: TornadoInstance): void => {
  inst.task = undefined;
  inst.sg.goToState('despawn');
});

// Lua 125-130
const SetDuration: Lua.SetDuration = luaFunction('SetDuration', (inst: TornadoInstance, duration: number): void => {
  if (inst.task !== undefined) {
    inst.task.Cancel();
  }
  inst.task = inst.DoTaskInTime(duration, ontornadolifetime);
});

/** Lua 132-173: tornado_fn on the master sim, in its order. */
function tornado_fn(
  world: TornadoWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): TornadoInstance {
  const [firstClip, nextClip] = CONFIG.initialClips;
  const inst = new TornadoInstance(TORNADO_ID, new SpriteState({ name: firstClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({ fx: world.fx });
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });

  // Lua 137
  inst.AddSoundEmitter();

  // Lua 140-144. The bank and build are the definition's. Lua leaves PushAnimation's loop out; a clip named loop that
  // nothing follows is taken to loop. The stategraph's empty replaces both clips at once.
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(firstClip);
  inst.AnimState.PushAnimation(nextClip, true);

  // Lua 146
  const [sound, soundName] = CONFIG.sound;
  inst.SoundEmitter.PlaySound(sound, soundName);

  // Lua 148-149
  MakeInventoryPhysics(inst);
  RemovePhysicsColliders(inst);

  // Lua 157-161
  addComponent(inst, 'knownlocations', KnownLocations);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  locomotor.runspeed = dstUnitsToWorld(CONFIG.runspeed);

  // Lua 163-164
  inst.SetStateGraph(entity => TornadoStateGraph(entity));
  inst.SetBrain(entity => new TornadoBrain(entity));

  // Lua 166-167
  inst.WINDSTAFF_CASTER = undefined;
  inst.persists = false;

  // Lua 169-170
  inst.SetDuration = SetDuration;
  inst.SetDuration(inst, CONFIG.lifetime);

  // The engine pauses the AnimState of a sleeping entity.
  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
  return inst;
}

/** Prefab("tornado", tornado_fn, assets), Lua 176. */
export function tornadoPrefabs(
  world: TornadoWorld,
): Record<typeof TORNADO_ID, PrefabEntityDefinition<TornadoInstance>> {
  return {
    [TORNADO_ID]: {
      fn: (position, sprites) => tornado_fn(world, position, sprites),
      assets: TORNADO_ART,
      skins: CONFIG.skins,
      physics: { declared: true, followBody: true },
    },
  };
}

export const tornadoRegistration = {
  create: tornadoPrefabs,
  // inst.persists = false: the staff and c_spawn make it, and no save holds it.
  families: { tornadoes: definePrefabIds([], [TORNADO_ID]) },
};
