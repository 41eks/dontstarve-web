import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import { dstUnitsToWorld } from '../../animation/src/units';
import { LUNARTHRALL_PLANT_CONFIG as CONFIG } from '../../prefab/src/generated/lunarthrall_plant.schema';
import type { LunarThrallPlantInstance } from '../../prefab/src/lunarthrall_plant';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates, type ElectrocuteEventData } from './commonstates';
import {
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type DefaultStateGraphSpec,
  type StateDefinition,
} from './stategraph';
import { TheSim } from '../../prefab/src/TheSim';

/** stategraphs/SGlunarthrall_plant.lua, the graph of prefabs/lunarthrall_plant.lua. */
export type LunarThrallPlantStateName =
  | 'idle'
  | 'spawn'
  | 'hit'
  | 'attack'
  | 'death'
  | 'tired_pre'
  | 'tired'
  | 'tired_wake'
  | 'tired_pst'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst';
type Name = LunarThrallPlantStateName;
type Inst = LunarThrallPlantInstance;
export interface LunarThrallPlantSpec extends DefaultStateGraphSpec {
  mem: {
    burn_on_electrocute: boolean;
    targets: Set<PrefabInstance>;
    tired: boolean;
    tired_wake: boolean;
    thawing: boolean;
    data: ElectrocuteEventData;
    fx: unknown;
    not_interrupted: boolean;
  };
}
type Spec = LunarThrallPlantSpec;
export type LunarThrallPlantGraph = StateGraphInstance<Inst, Name, Spec>;

// Lua 7-10
const AOE_RANGE_PADDING = 3;
const { must: AOE_TARGET_MUSTHAVE_TAGS, cant: AOE_TARGET_CANT_TAGS } = CONFIG.combat.aoe;
// Not ported (Lua 10): MAX_SIDE_TOSS_STR, which only a frontal attack (dist > 0) limits its toss with.

const { clips } = CONFIG;
/** The clips the source names by the infested plant's size, `"<prefix>_"..inst.targetsize`. */
type SizedClip<Clip = keyof typeof clips> = Clip extends `${infer Prefix}_${Inst['targetsize']}` ? Prefix : never;
const sized = (inst: Inst, prefix: SizedClip): string =>
  clips[`${prefix}_${inst.targetsize}` as keyof typeof clips].name;

/**
 * Lua 12-59. Not ported: a `dist` other than 0 (Lua 15-23 and 47-52), as the attack state gives none, and the mount of
 * a rider (Lua 38-40), as no rider is ported.
 *     if dist ~= 0 then
 *         ...
 *     if mult and v.components.rider and v.components.rider.mount then
 *         targets[v.components.rider.mount] = true
 *     end
 */
const DoAOEAttack = luaFunction(
  'DoAOEAttack',
  (
    inst: Inst,
    dist: 0,
    radius: number,
    heavymult: number,
    mult: number,
    forcelanded: boolean,
    targets: Set<PrefabInstance>,
  ): void => {
    const { combat } = inst.components;
    // Lua 13
    combat.ignorehitrange = true;
    // Lua 14
    const position = inst.getPosition();
    // Lua 24
    for (const v of TheSim.FindEntities(
      position.x,
      position.y,
      position.z,
      dstUnitsToWorld(radius + AOE_RANGE_PADDING),
      AOE_TARGET_MUSTHAVE_TAGS,
      AOE_TARGET_CANT_TAGS,
    )) {
      // Lua 25-29
      if (v !== inst && !targets.has(v) && v.isValid() && !v.inlimbo && !v.components.health?.IsDead()) {
        // Lua 30
        const range = dstUnitsToWorld(radius) + v.getPhysicsRadius(0);
        // Lua 31
        if (v.GetDistanceSqToPoint(position) < range * range && combat.CanTarget(v)) {
          // Lua 32-37
          targets.add(v);
          // Lua 41
          combat.DoAttack(v);
          // Lua 43
          const inventory = v.components.inventory as { ArmorHasTag?(tag: string): boolean } | undefined;
          const heavy = inventory ? inventory.ArmorHasTag?.('heavyarmor') : v.hasTag('heavybody');
          const strengthmult = heavy ? heavymult : mult;
          // Lua 51
          v.PushEvent('knockback', { knocker: inst, radius: radius + dist + 3, strengthmult, forcelanded });
        }
      }
    }
    // Lua 58
    combat.ignorehitrange = false;
  },
);

const Event = <E extends string>(name: E, fn: (inst: Inst, data: EventData<E>) => void) =>
  EventHandler<Inst, Name, E, Spec>(name, fn);
const FrameEvent = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name, Spec>(frame * FRAMES, fn);
const strike = (inst: Inst) => DoAOEAttack(inst, 0, 4, 1, 1, false, inst.sg.statemem.targets!);

const startWakeLoop = (inst: Inst) => {
  if (!inst.SoundEmitter.PlayingSound('wakeLP')) {
    inst.SoundEmitter.PlaySound('rifts/lunarthrall/rustle_wakeup_LP', 'wakeLP');
  }
};

const overrideFrozen = (inst: Inst) => {
  inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
  inst.back!.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
};
const clearFrozen = (inst: Inst) => {
  inst.AnimState.ClearOverrideSymbol('swap_frozen');
  inst.back!.AnimState.ClearOverrideSymbol('swap_frozen');
};

/** A vine's state may remove it from inst.vines, which ipairs reads as it goes. */
const eachLivingVine = (inst: Inst, fn: (vine: Inst['vines'][number]) => void) => {
  for (const v of inst.vines) {
    if (!v.components.health.IsDead()) {
      fn(v);
    }
  }
};

const states: StateDefinition<Inst, Name, Spec>[] = [
  // Lua 80-95
  State<Inst, Name, Spec>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.customPlayAnimation(sized(inst, 'idle'));
    },
    events: [
      Event('animover', inst => {
        inst.sg.goToState('idle');
      }),
    ],
  }),
  // Lua 97-117
  State<Inst, Name, Spec>({
    name: 'spawn',
    tags: ['busy', 'noelectrocute'],
    onenter: inst => {
      inst.customPlayAnimation(sized(inst, 'spawn'));
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/spawn');
    },
    timeline: [
      FrameEvent(50, inst => {
        inst.sg.removeStateTag('noelectrocute');
      }),
    ],
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 119-159
  State<Inst, Name, Spec>({
    name: 'hit',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/hit');
      if (inst.tired) {
        startWakeLoop(inst);
        inst.customPlayAnimation(sized(inst, 'tired_hit'));
      } else {
        inst.sg.goToState('attack');
      }
    },
    events: [
      Event('animover', inst => {
        if (inst.tired) {
          if (inst.wake) {
            inst.sg.statemem.tired_wake = true;
            inst.sg.goToState('tired_wake');
          } else {
            inst.sg.goToState('tired');
          }
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.tired_wake) {
        inst.SoundEmitter.KillSound('wakeLP');
      }
    },
  }),
  // Lua 161-188
  State<Inst, Name, Spec>({
    name: 'attack',
    tags: ['busy'],
    onenter: inst => {
      inst.customPlayAnimation(sized(inst, 'atk'));
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/attack');
    },
    timeline: [
      FrameEvent(4, inst => {
        inst.sg.statemem.targets = new Set();
        strike(inst);
      }),
      FrameEvent(5, strike),
      FrameEvent(6, strike),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  // Lua 190-200
  State<Inst, Name, Spec>({
    name: 'death',
    tags: ['dead', 'busy'],
    onenter: inst => {
      inst.customPlayAnimation(sized(inst, 'death'));
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/death');
      RemovePhysicsColliders(inst);
    },
  }),
  // Lua 202-228
  State<Inst, Name, Spec>({
    name: 'tired_pre',
    tags: ['busy', 'tired'],
    onenter: inst => {
      inst.tired = true;
      inst.removeTag('retaliates');
      inst.customPlayAnimation(sized(inst, 'tired_pre'));
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/tired_pre');
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.statemem.tired = true;
          inst.sg.goToState('tired');
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.tired) {
        inst.addTag('retaliates');
      }
    },
  }),
  // Lua 230-255
  State<Inst, Name, Spec>({
    name: 'tired',
    tags: ['idle', 'tired'],
    onenter: inst => {
      inst.removeTag('retaliates');
      inst.tired = true;
      inst.customPlayAnimation(sized(inst, 'tired_loop'));
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.statemem.tired = true;
          inst.sg.goToState('tired');
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.tired) {
        inst.addTag('retaliates');
      }
    },
  }),
  // Lua 257-287. 'tried' is the source's spelling.
  State<Inst, Name, Spec>({
    name: 'tired_wake',
    tags: ['idle', 'tried', 'wake'],
    onenter: inst => {
      inst.removeTag('retaliates');
      startWakeLoop(inst);
      inst.wake = true;
      inst.customPlayAnimation(sized(inst, 'tired_wakeup_loop'));
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.statemem.tired_wake = true;
          inst.sg.goToState('tired_wake');
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.tired_wake) {
        inst.SoundEmitter.KillSound('wakeLP');
        inst.addTag('retaliates');
      }
    },
  }),
  // Lua 289-311. Nothing in the source enters it.
  State<Inst, Name, Spec>({
    name: 'tired_pst',
    tags: ['busy'],
    onenter: inst => {
      inst.removeTag('retaliates');
      inst.customPlayAnimation(sized(inst, 'tired_pst'));
    },
    onexit: inst => {
      inst.SoundEmitter.KillSound('wakeLP');
      inst.addTag('retaliates');
      inst.wake = undefined;
      inst.tired = undefined;
      inst.vinelimit = CONFIG.vine.limit;
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('attack');
        }
      }),
    ],
  }),
  // Lua 313-360
  State<Inst, Name, Spec>({
    name: 'frozen',
    tags: ['busy', 'frozen'],
    onenter: inst => {
      inst.customPlayAnimation(sized(inst, 'frozen'), true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezecreature');
      overrideFrozen(inst);
      // The plant always has a freezable (Lua 323-324).
      if (inst.components.freezable.IsThawing()) {
        inst.sg.statemem.thawing = true;
        inst.sg.goToState('thaw');
      } else if (!inst.components.freezable.IsFrozen()) {
        inst.sg.goToState('hit');
      } else {
        eachLivingVine(inst, v => v.sg.goToState('sync_frozen'));
      }
    },
    events: [
      // The graph has a hit state (Lua 341).
      Event('unfreeze', inst => inst.sg.goToState('hit')),
      Event('onthaw', inst => {
        inst.sg.statemem.thawing = true;
        inst.sg.goToState('thaw');
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.thawing) {
        clearFrozen(inst);
        eachLivingVine(inst, v => v.sg.goToState('hit'));
        inst.components.freezable.Unfreeze();
      }
    },
  }),
  // Lua 362-402
  State<Inst, Name, Spec>({
    name: 'thaw',
    tags: ['busy', 'thawing'],
    onenter: inst => {
      inst.customPlayAnimation(sized(inst, 'frozen_loop_pst'), true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezethaw', 'thawing');
      overrideFrozen(inst);
      if (!inst.components.freezable.IsFrozen()) {
        inst.sg.goToState('hit');
      } else {
        eachLivingVine(inst, v => {
          v.sg.statemem.thawing = true;
          v.sg.goToState('sync_thaw');
        });
      }
    },
    events: [Event('unfreeze', inst => inst.sg.goToState('hit'))],
    onexit: inst => {
      inst.SoundEmitter.KillSound('thawing');
      clearFrozen(inst);
      eachLivingVine(inst, v => v.sg.goToState('hit'));
      inst.components.freezable.Unfreeze();
    },
  }),
];

// Lua 405-489
CommonStates.AddElectrocuteStates<Inst, Name, Spec>(
  states,
  undefined, //timelines
  {
    //anims
    loop: inst => {
      const anim = sized(inst, inst.tired ? 'tired_shock_loop' : 'shock_loop');
      inst.back?.AnimState.PlayAnimation(anim, true);
      return anim;
    },
    pst: inst => {
      const anim = sized(inst, inst.tired ? 'tired_shock_pst' : 'shock_pst');
      inst.back?.AnimState.PlayAnimation(anim);
      return anim;
    },
  },
  {
    //fns
    loop_onenter: inst => {
      inst.SoundEmitter.PlaySound('rifts/lunarthrall/hit');
      if (inst.tired) {
        startWakeLoop(inst);
      }

      const { data } = inst.sg.statemem;
      const syncdata = { duration: data?.duration, noburn: true, synced: true };

      for (const v of inst.vines) {
        if (!v.sg.hasStateTag('electrocute')) {
          v.PushEventImmediate('electrocute', syncdata);
        }
        //V2C: colouradder will sync our flash to all children, so cancel their own
        // Not ported (Lua 444-446): electrocute_fx, whose flash this cancels; spawn_electrocute_fx returns no fx.
        //   if v.sg:HasStateTag("electrocute") and v.sg.statemem.fx then
        //     v.sg.statemem.fx:CancelFlash()
        //   end
      }
      if (data?.synced) {
        //V2C: only retaliate if we were the main target of the electrocute
        inst.sg.addStateTag('noretaliate');
      }
    },
    loop_onexit: inst => {
      if (!inst.sg.statemem.not_interrupted) {
        inst.SoundEmitter.KillSound('wakeLP');
      }
    },
    pst_onenter: inst => {
      if (!(inst.tired || inst.sg.lasttags?.has('noretaliate'))) {
        inst.sg.goToState('attack');
      }
    },
    onanimover: inst => {
      if (inst.AnimState.AnimDone()) {
        if (inst.tired) {
          if (inst.wake) {
            inst.sg.statemem.tired_wake = true;
            inst.sg.goToState('tired_wake');
          } else {
            inst.sg.goToState('tired');
          }
        } else {
          inst.sg.goToState('idle');
        }
      }
    },
    pst_onexit: inst => {
      if (!inst.sg.statemem.tired_wake) {
        inst.SoundEmitter.KillSound('wakeLP');
      }
    },
  },
);

// Lua 61-76
const events = [
  CommonHandlers.OnFreeze<Inst, Name, Spec>(),
  CommonHandlers.OnElectrocute<Inst, Name, Spec>(),
  Event('attacked', (inst, data) => {
    if (!inst.components.health.IsDead()) {
      if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as ElectrocuteEventData)) {
        return;
      } else if (!inst.sg.hasStateTag('busy')) {
        inst.sg.goToState('hit');
      }
    }
  }),
  Event('death', inst => inst.sg.goToState('death')),
];

/** StateGraph("lunarthrall_plant", states, events, "idle"), Lua 491. */
export function LunarThrallPlantStateGraph(inst: Inst): LunarThrallPlantGraph {
  const sg = new StateGraphInstance<Inst, Name, Spec>(inst, states, []);
  inst.sg = sg;
  for (const event of events) {
    sg.listenForEvent(event.name, event.fn as never);
  }
  sg.goToState('idle');
  return sg;
}
