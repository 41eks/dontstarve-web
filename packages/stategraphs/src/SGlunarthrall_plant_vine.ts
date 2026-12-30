import { Vector3 } from 'three';
import { dstUnitsToWorld, WORLD_SCALE } from '../../animation/src/units';
import { DEGREES } from '../../behaviours/src/simutil';
import { DeactivateInventoryItemBeforeLaunch } from '../../componets/src/componentutil';
import type { EventData } from '../../componets/src/entityEvents';
import type { Freezable } from '../../componets/src/freezable';
import { luaFunction } from '../../componets/src/luaTrace';
import { LUNARTHRALL_PLANT_VINE_END_CONFIG as CONFIG } from '../../prefab/src/generated/lunarthrall_plant_vine_end.schema';
import type { LunarThrallVineEndInstance, LunarThrallVineInstance } from '../../prefab/src/lunarthrall_plant_vine';
import { Launch2 } from '../../prefab/src/physics';
import type { EntityTask } from '../../prefab/src/prefabInstance';
import { CommonHandlers, CommonStates, type ElectrocuteEventData } from './commonstates';
import {
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type DefaultStateGraphSpec,
  type StateDefinition,
  type StateEvent,
} from './stategraph';
import { TheSim } from '../../prefab/src/TheSim';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** stategraphs/SGlunarthrall_plant_vine.lua, the graph of lunarthrall_plant.lua's vine end and of the nubs behind it. */
export type LunarThrallVineStateName =
  | 'idle'
  | 'emerge'
  | 'retract'
  | 'attack'
  | 'hit'
  | 'death'
  | 'nub_spawn'
  | 'nub_idle'
  | 'nub_reverse'
  | 'nub_forward'
  | 'nub_retract'
  | 'sync_frozen'
  | 'sync_thaw'
  | 'electrocute'
  | 'electrocute_pst';
type Name = LunarThrallVineStateName;
type Inst = LunarThrallVineInstance;
export interface LunarThrallVineSpec extends DefaultStateGraphSpec {
  mem: {
    burn_on_electrocute: boolean;
    movetailtask: EntityTask;
    gotoidle: boolean;
    pos: Vector3;
    thawing: boolean;
    data: ElectrocuteEventData;
    fx: unknown;
    not_interrupted: boolean;
  };
  data: {
    retract: Vector3 | undefined;
    nub_spawn: Vector3 | undefined;
    /** onenter(inst, pos, notailmove): GoToState's two arguments. */
    nub_retract: { pos?: Vector3; notailmove?: boolean } | undefined;
  };
}
type Spec = LunarThrallVineSpec;
export type LunarThrallVineGraph = StateGraphInstance<Inst, Name, Spec>;

const { clips, weak } = CONFIG;

/** Lua 3-10. NOTE: headplant is the vine end, not the parentplant. */
export const nub_addcoldness = luaFunction(
  'nub_addcoldness',
  (nub: Inst, ...args: Parameters<Freezable['AddColdness']>): boolean => {
    const inst = nub.headplant;
    if (inst !== undefined && inst.isValid()) {
      inst.components.freezable.AddColdness(...args);
      return true;
    }
    return false;
  },
);

/** Lua 12-15. */
const onmovetailtask = luaFunction('onmovetailtask', (_inst: Inst, tail: Inst, anim: Name): void => {
  tail.sg.mem.movetailtask = undefined;
  tail.sg.goToState(anim);
});

/** Lua 17-22. */
function cancelmovetail(tail: Inst): void {
  if (tail.sg.mem.movetailtask !== undefined) {
    tail.sg.mem.movetailtask.Cancel();
    tail.sg.mem.movetailtask = undefined;
  }
}

/** Lua 24-37. */
function movetail(inst: Inst, anim: Name): void {
  if (inst.tails && inst.tails.length > 0) {
    let time = 0;
    for (let i = inst.tails.length - 1; i >= 0; i--) {
      const tail = inst.tails[i];
      time = time + 0.1;
      tail.sg.mem.movetailtask?.Cancel();
      tail.sg.mem.movetailtask = inst.DoTaskInTime(time, () => onmovetailtask(inst, tail, anim));
    }
  }
}

/** Lua 39-55. */
const teleportback = luaFunction('teleportback', (inst: LunarThrallVineEndInstance): void => {
  // Lua 40-41
  const last_tail = inst.tails.pop();
  if (last_tail !== undefined) {
    // Lua 42
    inst.copyPosition(last_tail.getPosition());
    // Lua 43-49: both branches turn it as the tail was.
    inst.setweakstate(last_tail.hasTag('weakvine'));
    inst.setRotation(last_tail.rotation);
    // Lua 50-51
    last_tail.remove();
    inst.sg.goToState('nub_idle');
  } else {
    // Lua 53
    inst.remove();
  }
});

/** Lua 57-95. */
const teleportahead = luaFunction('teleportahead', (inst: LunarThrallVineEndInstance, pos: Vector3): void => {
  // Lua 58-60
  const at = inst.getPosition().clone();
  const nub = SpawnPrefab(CONFIG.nub.prefab, at) as LunarThrallVineInstance;
  nub.setRotation(inst.rotation);

  // Lua 62-66
  if (inst.hasTag('weakvine')) {
    nub.makeweak(inst);
  }
  nub.sg.goToState('nub_idle');
  nub.headplant = inst;

  // Lua 68-70
  const parent = inst.parentplant ?? inst;
  parent.components.colouradder.AttachChild(nub);
  nub.components.freezable.SetRedirectFn((_, ...args) => nub_addcoldness(nub, ...args));

  // Lua 72-75
  if (inst.tintcolor) {
    nub.tintcolor = inst.tintcolor;
    nub.AnimState.SetMultColour(inst.tintcolor, inst.tintcolor, inst.tintcolor, 1);
  }

  // Lua 77
  inst.tails.push(nub);

  // Lua 79-86
  const dist = inst.GetDistanceSqToPoint(pos);
  let newpos = pos;
  const moveDist = dstUnitsToWorld(CONFIG.moveDist);
  if (dist > moveDist * moveDist) {
    const theta = inst.GetAngleToPoint(newpos) * DEGREES;
    const radius = dstUnitsToWorld(2.5);
    newpos = new Vector3(radius * Math.cos(theta), 0, -radius * Math.sin(theta)).add(at);
  }
  // Lua 87-89
  const angle = nub.GetAngleToPoint(newpos);
  inst.setPosition(newpos.x, newpos.y, newpos.z);
  inst.setRotation(angle);

  // Lua 91-92
  inst.sg.removeStateTag('nub');
  inst.sg.removeStateTag('busy');

  // Lua 94
  inst.ChooseAction();
});

// Lua 97-100: CONFIG.weak.oneOf and CONFIG.combat.attack.
// Lua 102-105
const TOSS_RADIUS = 0.2;
const TOSS_RADIUS_PADDING = 0.5;

/** Lua 106-115. */
function DoToss(inst: Inst): void {
  const { x, y, z } = inst.getPosition();
  for (const v of TheSim.FindEntities(
    x,
    y,
    z,
    dstUnitsToWorld(TOSS_RADIUS + TOSS_RADIUS_PADDING),
    CONFIG.toss.must,
    CONFIG.toss.cant,
  )) {
    DeactivateInventoryItemBeforeLaunch(v as Parameters<typeof DeactivateInventoryItemBeforeLaunch>[0]);
    if (!v.components.inventoryitem!.nobounce) {
      Launch2(v as Parameters<typeof Launch2>[0], inst, 0.5, 1, 0.1, TOSS_RADIUS + v.getPhysicsRadius(0) / WORLD_SCALE);
    }
  }
}

const Event = <E extends string>(name: E, fn: (inst: Inst, data: EventData<E>) => void) =>
  EventHandler<Inst, Name, E, Spec>(name, fn);
const FrameEvent = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name, Spec>(frame * FRAMES, fn);
/** What only the vine end is asked: its events come from its own ChooseAction, and only it enters these states. */
const vineEnd = (inst: Inst) => inst as LunarThrallVineEndInstance;
const interruptible = (inst: Inst) =>
  (inst.sg.hasStateTag('caninterrupt') || !inst.sg.hasStateTag('busy')) && !inst.components.health!.IsDead();
/** Lua 414-417 and its like: a nub that is not weak is out of reach. */
const hideNub = (inst: Inst) => {
  if (!inst.hasTag('weakvine')) {
    inst.sg.addStateTag('noattack');
    inst.sg.addStateTag('noelectrocute');
  }
};

/** Lua 117-175. */
const events: StateEvent<Inst, Name, Spec>[] = [
  // Lua 119
  CommonHandlers.OnElectrocute<Inst, Name, Spec>(),
  // Lua 120-128
  Event('attacked', (inst, data) => {
    if (!inst.components.health!.IsDead()) {
      if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as ElectrocuteEventData)) {
        return;
      } else if (inst.sg.hasStateTag('caninterrupt') || !inst.sg.hasStateTag('busy')) {
        inst.sg.goToState('hit');
      }
    }
  }),
  // Lua 129-143
  Event('doattack', inst => {
    if (!inst.sg.hasStateTag('busy') && !inst.components.health!.IsDead()) {
      if (inst.sg.hasStateTag('emerged')) {
        inst.sg.goToState('attack');
      } else if (inst.sg.hasStateTag('nub')) {
        inst.sg.goToState('nub_retract', { notailmove: true });
      } else {
        inst.sg.goToState('emerge');
      }
    } else {
      inst.DoTaskInTime(0, () => {
        vineEnd(inst).ChooseAction();
      });
    }
  }),
  // Lua 144
  Event('death', inst => inst.sg.goToState('death')),
  // Lua 146-156
  Event('moveback', inst => {
    if (interruptible(inst)) {
      if (inst.sg.hasStateTag('emerged')) {
        inst.sg.goToState('retract');
      } else if (inst.sg.hasStateTag('nub')) {
        inst.sg.goToState('nub_retract');
      } else {
        teleportback(vineEnd(inst));
      }
    }
  }),
  // Lua 158-168
  Event('moveforward', (inst, data) => {
    if (interruptible(inst)) {
      if (inst.sg.hasStateTag('emerged')) {
        inst.sg.goToState('retract', data.newpos);
      } else if (inst.sg.hasStateTag('nub')) {
        teleportahead(vineEnd(inst), data.newpos);
      } else {
        inst.sg.goToState('nub_spawn', data.newpos);
      }
    }
  }),
  // Lua 170-174
  Event('emerge', inst => {
    if (interruptible(inst) && !inst.sg.hasStateTag('emerged')) {
      inst.sg.goToState('emerge');
    }
  }),
];

/** Lua 524-530 and 562-568: the nubs that froze with the vine are hit; the others only shatter. */
const breakTails = (inst: Inst) => {
  for (const v of inst.tails ?? []) {
    if (v.sg.hasStateTag('frozen') || v.sg.hasStateTag('thawing')) {
      v.sg.goToState('hit');
    } else {
      v.components.freezable.SpawnShatterFX();
    }
  }
};

/** Lua 177-572. */
const states: StateDefinition<Inst, Name, Spec>[] = [
  // Lua 179-205
  State<Inst, Name, Spec>({
    name: 'idle',
    tags: ['idle', 'canrotate', 'emerged'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.breach_idle.name);

      const { timer } = vineEnd(inst).components;
      if (!timer.TimerExists('idletimer')) {
        timer.StartTimer('idletimer', 2);
      }
    },
    events: [
      Event('animover', inst => {
        inst.sg.statemem.gotoidle = true;
        inst.sg.goToState('idle');
        vineEnd(inst).ChooseAction();
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.gotoidle) {
        vineEnd(inst).components.timer.StopTimer('idletimer');
      }
    },
  }),
  // Lua 207-235
  State<Inst, Name, Spec>({
    name: 'emerge',
    tags: ['busy', 'canrotate', 'emerged', 'noelectrocute'],
    onenter: inst => {
      if (inst.hasTag('weakvine')) {
        vineEnd(inst).setweakstate(false);
      }
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/vine_breach');
      inst.AnimState.PlayAnimation(clips.breach_pre.name);
      DoToss(inst);
    },
    timeline: [
      FrameEvent(7, inst => {
        inst.sg.addStateTag('caninterrupt');
        inst.sg.removeStateTag('noelectrocute');
      }),
    ],
    events: [
      Event('animover', inst => {
        vineEnd(inst).ChooseAction();
        inst.sg.goToState('idle');
      }),
    ],
  }),
  // Lua 237-275
  State<Inst, Name, Spec>({
    name: 'retract',
    tags: ['busy', 'canrotate', 'retracting', 'emerged', 'noelectrocute'],
    onenter: (inst, pos) => {
      inst.sg.statemem.pos = pos as Spec['data']['retract'];
      inst.AnimState.PlayAnimation(clips.breach_pst.name);
    },
    timeline: [
      FrameEvent(11, inst => {
        inst.sg.addStateTag('noattack');
        if (inst.components.burnable.IsBurning()) {
          inst.components.burnable.Extinguish();
        }
      }),
    ],
    events: [
      Event('animover', nub => {
        const inst = vineEnd(nub);
        if (inst.sg.statemem.pos) {
          // moving forward
          inst.sg.goToState('nub_spawn', inst.sg.statemem.pos);
        } else {
          const last_tail = inst.tails.pop();
          if (last_tail !== undefined) {
            // moving backward
            inst.copyPosition(last_tail.getPosition());
            inst.setweakstate(last_tail.hasTag('weakvine'));
            last_tail.remove();
            inst.sg.goToState('nub_idle');
            inst.ChooseAction();
          } else {
            inst.remove();
          }
        }
      }),
    ],
  }),
  // Lua 277-307
  State<Inst, Name, Spec>({
    name: 'attack',
    tags: ['busy', 'canrotate', 'emerged'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.atk.name);
      vineEnd(inst).components.timer.StartTimer('attack_cooldown', CONFIG.combat.attackPeriod);
    },
    timeline: [
      FrameEvent(10, inst => {
        inst.SoundEmitter.PlaySound('rifts/lunarthrall/vine_attack');
      }),
      FrameEvent(17, inst => {
        const { radius, must, cant } = CONFIG.combat.attack;
        const { x, y, z } = inst.getPosition();
        for (const target of TheSim.FindEntities(x, y, z, dstUnitsToWorld(radius), must, cant)) {
          inst.components.combat!.DoAttack(target);
        }
      }),
    ],
    events: [
      Event('animover', inst => {
        inst.sg.goToState('idle');
        vineEnd(inst).ChooseAction();
      }),
    ],
  }),
  // Lua 309-340
  State<Inst, Name, Spec>({
    name: 'hit',
    tags: ['busy', 'caninterrupt'],
    onenter: inst => {
      if (inst.hasTag('weakvine')) {
        inst.AnimState.PlayAnimation(weak.clips.hit_arch.name);
      } else {
        inst.sg.addStateTag('emerged');
        inst.AnimState.PlayAnimation(clips.hit.name);
      }
    },
    events: [Event('animover', inst => recover(inst))],
  }),
  // Lua 342-367
  State<Inst, Name, Spec>({
    name: 'death',
    tags: ['dead', 'busy'],
    onenter: inst => {
      cancelmovetail(inst);

      if (inst.hasTag('weakvine')) {
        inst.setweakstate?.(false);
      } else {
        inst.sg.addStateTag('emerged');
      }

      if (inst.parentplant && inst.parentplant.isValid()) {
        inst.parentplant.vinekilled(vineEnd(inst));
      }
      if (inst.indirectdamage) {
        inst.AnimState.PlayAnimation(clips.death2.name);
      } else {
        inst.AnimState.PlayAnimation(clips.death.name);
      }
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/vine_death');
    },
  }),
  // Lua 369-407
  State<Inst, Name, Spec>({
    name: 'nub_spawn',
    tags: ['busy', 'nub', 'noelectrocute'],
    onenter: (nub, pos) => {
      const inst = vineEnd(nub);
      const { x, y, z } = inst.getPosition();
      const ents = TheSim.FindEntities(x, y, z, dstUnitsToWorld(weak.radius), undefined, undefined, weak.oneOf);

      if (ents.length <= 0) {
        inst.setweakstate(true);
      } else {
        inst.setweakstate(false);
        inst.sg.addStateTag('noattack');
      }

      inst.sg.statemem.pos = pos as Spec['data']['nub_spawn'];
      inst.AnimState.PlayAnimation(clips.spawn.name);
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/vine_spawn');

      movetail(inst, 'nub_forward');
      DoToss(inst);
    },
    events: [
      Event('animover', inst => {
        if (inst.sg.statemem.pos) {
          teleportahead(vineEnd(inst), inst.sg.statemem.pos);
        } else {
          vineEnd(inst).ChooseAction();
        }
      }),
    ],
    onexit: inst => {
      if (inst.hasTag('lunarthrall_plant_end')) {
        vineEnd(inst).setweakstate(false);
      }
    },
  }),
  // Lua 409-430
  State<Inst, Name, Spec>({
    name: 'nub_idle',
    tags: ['idle', 'nub'],
    onenter: inst => {
      hideNub(inst);
      inst.AnimState.PlayAnimation(clips.idle.name);
    },
    events: [
      Event('animover', inst => {
        inst.ChooseAction?.();
        inst.sg.goToState('nub_idle');
      }),
    ],
  }),
  // Lua 432-450
  State<Inst, Name, Spec>({
    name: 'nub_reverse',
    tags: ['nub'],
    onenter: inst => {
      hideNub(inst);
      inst.AnimState.PlayAnimation(clips.retract_loop.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('nub_idle'))],
  }),
  // Lua 452-470
  State<Inst, Name, Spec>({
    name: 'nub_forward',
    tags: ['nub'],
    onenter: inst => {
      hideNub(inst);
      inst.AnimState.PlayAnimation(clips.loop.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('nub_idle'))],
  }),
  // Lua 472-497
  State<Inst, Name, Spec>({
    name: 'nub_retract',
    tags: ['nub', 'noelectrocute'],
    onenter: (inst, data) => {
      const { pos, notailmove } = (data as Spec['data']['nub_retract']) ?? {};
      if (!inst.hasTag('weakvine')) {
        inst.sg.addStateTag('noattack');
      }
      inst.sg.statemem.pos = pos;
      inst.AnimState.PlayAnimation(clips.retract.name);
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/vine_retract');
      if (!notailmove && !pos) {
        movetail(inst, 'nub_reverse');
      }
    },
    events: [
      Event('animover', inst => {
        if (inst.sg.statemem.pos) {
          inst.sg.goToState('nub_spawn', inst.sg.statemem.pos);
        } else {
          teleportback(vineEnd(inst));
        }
      }),
    ],
  }),
  // Lua 499-534
  State<Inst, Name, Spec>({
    name: 'sync_frozen',
    tags: ['busy', 'frozen'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.frozen.name, true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezecreature');
      inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');

      cancelmovetail(inst);

      for (const v of inst.tails ?? []) {
        if (v.components.health !== undefined && !v.components.health.IsDead()) {
          v.sg.goToState('sync_frozen');
        }
      }
    },
    onexit: inst => {
      if (!inst.sg.statemem.thawing) {
        inst.components.freezable.SpawnShatterFX();
        inst.AnimState.ClearOverrideSymbol('swap_frozen');
        breakTails(inst);
      }
    },
  }),
  // Lua 536-571
  State<Inst, Name, Spec>({
    name: 'sync_thaw',
    tags: ['busy', 'thawing'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.frozen_loop_pst.name, true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezethaw', 'thawing');
      inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');

      cancelmovetail(inst);

      for (const v of inst.tails ?? []) {
        if (v.components.health !== undefined && !v.components.health.IsDead()) {
          v.sg.statemem.thawing = true;
          v.sg.goToState('sync_thaw');
        }
      }
    },
    onexit: inst => {
      inst.components.freezable.SpawnShatterFX();
      inst.SoundEmitter.KillSound('thawing');
      inst.AnimState.ClearOverrideSymbol('swap_frozen');
      breakTails(inst);
    },
  }),
];

/** Lua 329-338 and 614-623: a nub, or an end still arched as one, lies down again; an end stands and chooses. */
function recover(inst: Inst): void {
  if (inst.hasTag('weakvine') || !inst.hasTag('lunarthrall_plant_end')) {
    inst.sg.goToState('nub_idle');
  } else {
    inst.sg.goToState('idle');
  }
  if (inst.hasTag('lunarthrall_plant_end')) {
    vineEnd(inst).ChooseAction();
  }
}

// Lua 574-625
CommonStates.AddElectrocuteStates<Inst, Name, Spec>(
  states,
  undefined, //timelines
  undefined, //anims
  {
    //fns
    loop_onenter: inst => {
      // Lua 579-583. A nub that is not weak has no setweakstate, and nothing electrocutes it: it is noelectrocute, and
      // the vine end's loop below reaches it only once shocked itself.
      if (inst.hasTag('lunarthrall_plant_end')) {
        inst.sg.addStateTag('emerged');
      } else if (!inst.hasTag('weakvine')) {
        inst.setweakstate?.(true);
      }

      const { data } = inst.sg.statemem;
      const syncdata = { duration: data?.duration, noburn: true, synced: true };

      for (const v of inst.tails ?? []) {
        if (!v.sg.hasStateTag('electrocute')) {
          v.PushEventImmediate('electrocute', syncdata);
        }
      }

      if (!data?.synced) {
        const parent = (inst.headplant ?? inst).parentplant;
        if (parent && !parent.sg.hasStateTag('electrocute')) {
          parent.PushEventImmediate('electrocute', syncdata);
        }
      }
    },
    pst_onenter: inst => {
      if (inst.hasTag('lunarthrall_plant_end')) {
        inst.sg.addStateTag('emerged');
      }
    },
    onanimover: inst => {
      if (inst.AnimState.AnimDone()) {
        recover(inst);
      }
    },
  },
);

/** Lua 627. */
export function LunarThrallVineStateGraph(inst: Inst): LunarThrallVineGraph {
  const sg = new StateGraphInstance<Inst, Name, Spec>(inst, states, []);
  for (const event of events) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('nub_idle');
  return sg;
}
