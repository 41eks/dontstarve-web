import type { WorldPhase } from '@dontstarve-web/signals';
import type { Burnable } from '../../componets/src/burnable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { LocoMotor } from '../../componets/src/locomotor';
import type { LootDropper } from '../../componets/src/lootdropper';
import { COLLISION, type PhysicsState } from '../../componets/src/physicsState';
import type { Workable } from '../../componets/src/workable';
import { STAGEHAND_CONFIG as CONFIG } from '../../prefab/src/generated/stagehand.schema';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { ReadonlyVector3 } from '../../prefab/src/transform';
import { type StateGraphOwner, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph';

type Name =
  | 'initialstate'
  | 'death'
  | 'idle'
  | 'idle_hiding'
  | 'hide'
  | 'standup'
  | 'hit'
  | 'extinguish'
  | 'giveup'
  | 'walk_start'
  | 'walk'
  | 'walk_stop';

export interface StagehandStateInst extends StateGraphOwner {
  readonly position: ReadonlyVector3;
  readonly AnimState: InstanceAnimState;
  readonly physics: PhysicsState;
  readonly SoundEmitter: SoundEmitter;
  readonly sounds: typeof CONFIG.sounds;
  readonly phase: WorldPhase;
  readonly components: {
    locomotor: LocoMotor;
    burnable: Burnable;
    workable: Pick<Workable, 'SetWorkable'>;
    lootdropper: LootDropper;
  };
  CanStandUp(inst: this): boolean;
  ChangePhysics(inst: this, standing: boolean): void;
  collapseAt(position: ReadonlyVector3): void;
  remove(): void;
}

const { clips } = CONFIG;
interface StagehandSpec {
  mem: { is_hiding: boolean; prevtimeworked: number; hits_left: number; hide_delay: boolean };
  data: {};
  action: never;
}
type Graph = StateGraphInstance<StagehandStateInst, Name, StagehandSpec>;
type Sound = keyof typeof CONFIG.sounds;

function play(inst: StagehandStateInst, clip: keyof typeof clips, loop = false): void {
  const { name } = clips[clip];
  inst.AnimState.PlayAnimation(name, loop);
}

function sound(inst: Graph['inst'], event: Sound): void {
  inst.SoundEmitter.PlaySound(inst.sounds[event]);
}

function sounds(event: Sound, ...frames: number[]) {
  return frames.map(frame =>
    TimeEvent<StagehandStateInst, Name, StagehandSpec>(frame * FRAMES, inst => sound(inst, event)),
  );
}

function onAnimationDone(event: 'animover' | 'animqueueover', fn: (inst: Graph['inst']) => void) {
  return EventHandler<StagehandStateInst, Name, typeof event, StagehandSpec>(event, inst => {
    if (inst.AnimState.AnimDone()) {
      fn(inst);
    }
  });
}

const onIdle = onAnimationDone('animover', inst => inst.sg.goToState('idle'));
const onQueueIdle = onAnimationDone('animqueueover', inst => inst.sg.goToState('idle'));
const state = State<StagehandStateInst, Name, StagehandSpec>;

/** SGstagehand.lua, with the default branch of CommonStates.AddWalkStates. */
export function StagehandStateGraph(inst: StagehandStateInst, scheduler: GameTimeScheduler): Graph {
  function OnHide(inst: Graph['inst']): void {
    inst.components.locomotor.StopMoving();
    inst.physics.Stop();
    inst.sg.mem.is_hiding = true;
    inst.ChangePhysics(inst, false);
  }

  function giveupEvent(frame: number, afterHide: boolean, fn: (inst: Graph['inst']) => void) {
    return TimeEvent<StagehandStateInst, Name, StagehandSpec>(frame * FRAMES, inst => {
      if ((inst.sg.statemem.hide_delay === true) === afterHide) {
        fn(inst);
      }
    });
  }

  const states = [
    state({
      name: 'initialstate',
      onenter: inst => {
        inst.sg.mem.is_hiding = true;
        inst.ChangePhysics(inst, false);
        inst.sg.goToState('idle_hiding');
      },
    }),
    state({
      name: 'death',
      tags: ['busy'],
      onenter: inst => {
        inst.physics.Stop();
        // standardcomponents.lua RemovePhysicsColliders preserves the ground mask of a moving body.
        if (inst.physics.GetMass() > 0) {
          inst.physics.SetCollisionMask(COLLISION.GROUND);
        } else {
          inst.physics.ClearCollisionMask();
        }
        const position = inst.position;
        inst.components.lootdropper.DropLoot(position);
        inst.remove();
        inst.collapseAt(position);
      },
    }),
    state({
      name: 'idle',
      tags: ['idle', 'canrotate'],
      onenter: inst => {
        if (inst.components.burnable.IsBurning()) {
          inst.sg.goToState('extinguish');
        } else if (!(inst.CanStandUp(inst) || inst.components.locomotor.WantsToMoveForward())) {
          inst.sg.goToState('idle_hiding');
        } else if (inst.sg.mem.is_hiding) {
          inst.sg.goToState('standup');
        } else {
          inst.physics.Stop();
          play(inst, clips.awake_idle.name);
        }
      },
      events: [onIdle],
    }),
    state({
      name: 'idle_hiding',
      tags: ['idle', 'hiding'],
      onenter: inst => {
        if (!inst.sg.mem.is_hiding) {
          inst.sg.goToState('hide');
          return;
        }
        inst.physics.Stop();
        const threshold = inst.phase === 'dusk' ? 0.02 : inst.phase === 'night' ? 0.2 : 0;
        const chance = threshold > 0 ? Math.random() : 1;
        play(
          inst,
          chance < threshold
            ? clips.peeking_idle_loop_01.name
            : chance < threshold * 2
              ? clips.peeking_idle_loop_02.name
              : clips.idle_loop_01.name,
        );
      },
      events: [onIdle],
    }),
    state({
      name: 'hide',
      tags: ['busy'],
      onenter: inst => {
        OnHide(inst);
        play(inst, clips.sleep.name);
      },
      timeline: [...sounds('awake_pre', 10), ...sounds('hit', 15)],
      events: [onIdle],
    }),
    state({
      name: 'standup',
      tags: ['busy'],
      onenter: inst => {
        inst.physics.Stop();
        play(inst, clips.awake_pre.name);
      },
      timeline: [...sounds('hit', 2), ...sounds('awake_pre', 11), ...sounds('footstep', 12, 22)],
      events: [
        onAnimationDone('animover', inst => {
          inst.sg.mem.is_hiding = false;
          inst.ChangePhysics(inst, true);
          inst.sg.goToState(inst.components.locomotor.WantsToMoveForward() ? 'walk_start' : 'idle');
        }),
      ],
    }),
    state({
      name: 'hit',
      tags: ['busy'],
      onenter: inst => {
        inst.physics.Stop();
        play(inst, inst.sg.mem.is_hiding ? clips.hit.name : clips.awake_hit.name);
        sound(inst, 'hit');
      },
      timeline: [0, 3].map(frame =>
        TimeEvent<StagehandStateInst, Name, StagehandSpec>(frame * FRAMES, inst => {
          if (inst.sg.mem.is_hiding === (frame === 3)) {
            sound(inst, 'hit');
          }
        }),
      ),
      events: [onIdle],
    }),
    state({
      name: 'extinguish',
      tags: ['busy'],
      onenter: inst => {
        if (!inst.sg.mem.is_hiding) {
          inst.sg.goToState('hide');
          return;
        }
        inst.physics.Stop();
        play(inst, clips.extinguish.name);
      },
      timeline: [TimeEvent(20 * FRAMES, inst => inst.components.burnable.Extinguish()), ...sounds('hit', 28)],
      events: [onIdle],
    }),
    state({
      name: 'giveup',
      tags: ['busy', 'givingup'],
      onenter: inst => {
        inst.components.workable.SetWorkable(false);
        if (inst.sg.mem.is_hiding) {
          inst.physics.Stop();
          play(inst, clips.extinguish.name);
        } else {
          OnHide(inst);
          play(inst, clips.sleep.name);
          inst.AnimState.PushAnimation(clips.extinguish.name, false);
          inst.sg.statemem.hide_delay = true;
        }
      },
      timeline: [
        giveupEvent(10, true, inst => sound(inst, 'awake_pre')),
        giveupEvent(15, true, inst => sound(inst, 'hit')),
        giveupEvent(31, true, inst => sound(inst, 'awake_pre')),
        giveupEvent(45, true, inst => inst.components.lootdropper.SpawnLootPrefab(CONFIG.loot.prefab)),
        giveupEvent(59, true, inst => sound(inst, 'hit')),
        giveupEvent(6, false, inst => sound(inst, 'awake_pre')),
        giveupEvent(14, false, inst => inst.components.lootdropper.SpawnLootPrefab(CONFIG.loot.prefab)),
        giveupEvent(28, false, inst => sound(inst, 'hit')),
      ],
      events: [onQueueIdle],
      onexit: inst => {
        inst.sg.mem.hits_left = CONFIG.workable.workLeft;
        inst.components.workable.SetWorkable(true);
      },
    }),
    state({
      name: 'walk_start',
      tags: ['moving', 'canrotate'],
      onenter: inst => {
        inst.components.locomotor.WalkForward();
        play(inst, clips.walk_pre.name);
      },
      timeline: sounds('footstep', 6),
      events: [onAnimationDone('animover', inst => inst.sg.goToState('walk'))],
    }),
    state({
      name: 'walk',
      tags: ['moving', 'canrotate'],
      onenter: inst => {
        inst.components.locomotor.WalkForward();
        play(inst, clips.walk_loop.name, true);
        inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      },
      timeline: sounds('footstep', 0, 6, 12, 17),
      ontimeout: inst => inst.sg.goToState('walk'),
    }),
    state({
      name: 'walk_stop',
      tags: ['canrotate'],
      onenter: inst => {
        inst.components.locomotor.StopMoving();
        play(inst, clips.walk_pst.name);
      },
      timeline: sounds('footstep', 0, 5),
      events: [onQueueIdle],
    }),
  ];

  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.listenForEvent('death', inst => inst.sg.goToState('death'));
  sg.listenForEvent('onignite', inst => inst.sg.goToState('extinguish'));
  // Lua buffers the event until after Workable's onworked callback resets and re-enables the component.
  sg.listenForEvent('worked', inst =>
    inst.sg.schedule(FRAMES, () => {
      const mem = inst.sg.mem;
      const now = scheduler.now;
      if (mem.prevtimeworked === undefined || now - mem.prevtimeworked > CONFIG.workable.resetAfterSeconds) {
        mem.hits_left = CONFIG.workable.workLeft;
      }
      mem.hits_left = (mem.hits_left ?? CONFIG.workable.workLeft) - 1;
      if (!inst.sg.hasStateTag('givingup')) {
        inst.sg.goToState(mem.hits_left > 0 ? 'hit' : 'giveup');
      }
      mem.prevtimeworked = now;
    }),
  );
  sg.listenForEvent('locomote', inst => {
    const moving = inst.sg.hasStateTag('moving');
    const wantsToMove = inst.components.locomotor.WantsToMoveForward();
    if (moving && !wantsToMove) {
      inst.sg.goToState('walk_stop');
    } else if (wantsToMove && !moving && inst.sg.hasStateTag('idle')) {
      if (inst.sg.mem.is_hiding) {
        inst.sg.goToState('standup');
      } else if (!inst.sg.hasStateTag('busy')) {
        inst.sg.goToState('walk_start');
      }
    }
  });
  sg.goToState('initialstate');
  return sg;
}
