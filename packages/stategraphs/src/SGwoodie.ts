import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { COLLISION } from '../../componets/src/physicsState';
import { DEGREES } from '../../behaviours/src/simutil';
import {
  ClearStatusAilments,
  DoHurtSound,
  ForceStopHeavyLifting,
  type WilsonState,
  type WilsonStateInst,
  type WilsonStateName,
  type WilsonStateSpec,
} from './SGwilson.ts';
import { State, TimeEvent, EventHandler, FRAMES } from './stategraph.ts';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** SGwilson.lua's were-form states of Woodie: the turns, the beaver's gnaw and the moose's charge. */
const state = <N extends WilsonStateName>(definition: WilsonState<N>) => State(definition);
const time = (frame: number, fn: Parameters<typeof TimeEvent<WilsonStateInst, WilsonStateName, WilsonStateSpec>>[1]) =>
  TimeEvent<WilsonStateInst, WilsonStateName, WilsonStateSpec>(frame * FRAMES, fn);
const play = (name: string, loop = false) => ({ key: 'were' as const, name, loop });

/** tuning.lua WEREMOOSE_TACKLE_SPEED, in DST units as motorSpeed is. */
const WEREMOOSE_TACKLE_SPEED = 12;

/** Lua 2548-2564: `local weremoose_symbols`. */
const weremoose_symbols = [
  'weremoose_antlers01',
  'weremoose_arm_lower',
  'weremoose_arm_upper',
  'weremoose_arm_upper_skin',
  'weremoose_eyes',
  'weremoose_face',
  'weremoose_foot',
  'weremoose_hairpigtails',
  'weremoose_hand',
  'weremoose_headbase',
  'weremoose_leg',
  'weremoose_mouth',
  'weremoose_torso',
  'weremoose_torso_pelvis',
] as const;

/** inst.components.playercontroller:Enable(enabled). Not ported: RemotePausePrediction and EnableMapControls. */
function EnableController(inst: WilsonStateInst, enabled: boolean): void {
  inst.controllerEnabled = enabled;
}

/** SpawnPrefab(prefab).Transform:SetPosition(inst.Transform:GetWorldPosition()) */
function SpawnAtInst(inst: WilsonStateInst, prefab: string): void {
  SpawnPrefab(prefab, new Vector3().copy(inst.position));
}

/** Lua 127-131: `local function PlayMooseFootstep`. Not ported: PlayFootstep, as players have no footstep sounds. */
export function PlayMooseFootstep(inst: WilsonStateInst): void {
  inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/moose/footstep');
}

/** The interrupted turn's onexit that the beaver and the goose share (Lua 2927-2940, 2990-3007, 3213-3225, 3278-3291). */
function onexitTransform(inst: WilsonStateInst): void {
  // Not ported: inst:SetCameraDistance(), as the camera has no per-player distance.
  if (inst.sg.hasStateTag('transform') && !(inst.components.health?.IsDead() || inst.hasTag('wereplayer'))) {
    // failed or interrupted
    inst.components.inventory?.Open();
  }
  EnableController(inst, true);
}

const toIdle = EventHandler<WilsonStateInst, WilsonStateName, 'animover', WilsonStateSpec>('animover', inst => {
  if (inst.sg.animationDone) {
    inst.sg.goToState('idle');
  }
});

/** Lua 21829-21846: the dirt the charge kicks up behind the moose. */
function StartTrail(inst: WilsonStateInst): { Cancel(): void } {
  const data = { delay: 0 };
  return inst.DoPeriodicTask(0, () => {
    if (data.delay > 0) {
      data.delay -= 1;
      return;
    }
    data.delay = 4 + Math.floor(Math.random() * 3);
    const angle = (inst.rotation ?? 0) * DEGREES;
    const back = dstUnitsToWorld(1.6);
    // Not ported: the random mirroring and scale, which the fx prefab's inst has no setter for here.
    SpawnPrefab(
      'plant_dug_small_fx',
      new Vector3(inst.position.x - Math.cos(angle) * back, 0, inst.position.z + Math.sin(angle) * back),
    );
  });
}

/** The charge's onupdate (Lua 21855-21870, 21949-21964): true once it left the state. */
function UpdateTackle(inst: WilsonStateInst): boolean {
  const { tackler } = inst.components;
  if (!tackler) {
    return false;
  }
  const { statemem } = inst.sg;
  if (tackler.CheckCollision(statemem.targets)) {
    statemem.stopping = true;
    inst.sg.goToState('tackle_collide');
    return true;
  }
  if (!tackler.CheckEdge()) {
    statemem.edgecount = 0;
  } else if ((statemem.edgecount ?? 0) < 3) {
    statemem.edgecount = (statemem.edgecount ?? 0) + 1;
  } else {
    statemem.stopping = true;
    inst.sg.goToState('tackle_stop');
    return true;
  }
  return false;
}

/** The charge's onexit (Lua 21884-21897, 21983-22001). Not ported: ShowActions. */
function StopTackle(inst: WilsonStateInst): void {
  if (!inst.sg.statemem.tackling) {
    inst.sg.statemem.trailtask?.Cancel();
    inst.sg.statemem.trailtask = undefined;
    inst.motorSpeed = undefined;
    inst.physics.CollidesWith(COLLISION.CHARACTERS);
  }
}

export const woodieStates: WilsonState[] = [
  state({
    // Lua 2833-2883
    name: 'transform_wereplayer',
    tags: ['busy', 'pausepredict', 'dismounting', 'transform', 'nomorph'],
    onenter: (inst, data) => {
      ClearStatusAilments(inst);
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.components.inventory?.Close();
      inst.PushEvent('ms_closepopups');
      EnableController(inst, false);
      // Not ported (Lua 2849-2852, 2859-2882): riding, whose fall and dismount come before the turn.
      inst.sg.statemem.transforming = true;
      inst.sg.goToState(`transform_were${data.mode}`, data.cb);
    },
  }),
  state({
    // Lua 2885-2941
    name: 'transform_werebeaver',
    tags: ['busy', 'pausepredict', 'transform', 'nomorph'],
    onenter: (inst, cb) => {
      inst.sg.statemem.cb = cb;
      inst.sg.playClips([play('transform_pre')]);
      DoHurtSound(inst);
      inst.components.inventory?.DropEquipped(true);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength() + 12 * FRAMES);
    },
    // Not ported (Lua 2901): PlayFootstep at frame 30.
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        const { cb } = inst.sg.statemem;
        if (cb === undefined || inst.hasTag('wereplayer')) {
          inst.sg.goToState('idle');
          return;
        }
        cb(inst);
        inst.sg.playClips([play('transform_pst')]);
        SpawnAtInst(inst, 'werebeaver_transform_fx');
        inst.sg.removeStateTag('transform');
      }),
    ],
    ontimeout: inst => {
      if (!inst.sg.hasStateTag('transform')) {
        inst.sg.goToState('idle', true);
      }
    },
    onexit: onexitTransform,
  }),
  state({
    // Lua 2943-3007
    name: 'transform_beaver_person',
    tags: ['busy', 'pausepredict', 'transform', 'nomorph'],
    onenter: (inst, cb) => {
      ClearStatusAilments(inst);
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.statemem.cb = cb;
      inst.sg.playClips([play('transform_pre')]);
      inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/death_voice', undefined, 0.5);
      EnableController(inst, false);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength() + 23 * FRAMES);
    },
    // Not ported (Lua 2966): PlayFootstep at frame 37.5.
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        const { cb } = inst.sg.statemem;
        if (cb === undefined || !inst.hasTag('wereplayer')) {
          inst.sg.goToState('idle');
          return;
        }
        cb(inst);
        inst.sg.playClips([play('transform_pst')]);
        SpawnAtInst(inst, 'werebeaver_transform_fx');
        inst.components.inventory?.Open();
        inst.sg.removeStateTag('transform');
      }),
    ],
    ontimeout: inst => {
      if (!inst.sg.hasStateTag('transform')) {
        inst.sg.goToState('idle', true);
      }
    },
    onexit: onexitTransform,
  }),
  state({
    // Lua 3010-3092
    name: 'transform_weremoose',
    tags: ['busy', 'pausepredict', 'transformpre', 'transform', 'nomorph'],
    onenter: (inst, cb) => {
      inst.sg.statemem.cb = cb;
      inst.sg.playClips([play('weremoose_transform')]);
      DoHurtSound(inst);
      inst.components.inventory?.DropEquipped(true);
      for (const v of weremoose_symbols) {
        inst.AnimState.OverrideSkinSymbol(v, 'weremoose_build', v);
      }
      inst.CustomSetDebuffSymbolForSkinMode?.('weremoose_skin');
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength() - 2 * FRAMES);
    },
    timeline: [
      time(10, inst => {
        inst.sg.removeStateTag('transformpre');
        inst.CustomSetShadowForSkinMode?.('weremoose_skin');
        SpawnAtInst(inst, 'weremoose_transform_fx');
      }),
      time(24, inst => {
        const { cb } = inst.sg.statemem;
        if (cb !== undefined && !inst.hasTag('wereplayer')) {
          cb(inst);
          inst.sg.removeStateTag('transform');
        } else {
          inst.sg.goToState('idle');
        }
      }),
      time(25, inst => inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/moose/roar')),
      time(27, inst => SpawnAtInst(inst, 'weremoose_transform2_fx')),
    ],
    ontimeout: inst => inst.sg.goToState('idle'),
    events: [toIdle],
    onexit: inst => {
      if (inst.sg.hasStateTag('transform')) {
        // interrupted
        if (inst.hasTag('wereplayer')) {
          inst.CustomSetSkinMode?.('weremoose_skin');
        } else if (inst.sg.hasStateTag('transformpre')) {
          inst.CustomSetDebuffSymbolForSkinMode?.('normal_skin');
          if (!inst.components.health?.IsDead()) {
            inst.components.inventory?.Open();
          }
        } else if (inst.sg.statemem.cb !== undefined) {
          inst.sg.removeStateTag('transform');
          inst.sg.statemem.cb(inst);
          SpawnAtInst(inst, 'weremoose_transform2_fx');
        }
      } else if (inst.hasTag('wereplayer')) {
        inst.CustomSetSkinMode?.('weremoose_skin');
      }
      for (const v of weremoose_symbols) {
        inst.AnimState.ClearOverrideSymbol(v);
      }
      EnableController(inst, true);
    },
  }),
  state({
    // Lua 3094-3179
    name: 'transform_moose_person',
    tags: ['busy', 'pausepredict', 'transformpre', 'transform', 'nomorph'],
    onenter: (inst, cb) => {
      ClearStatusAilments(inst);
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.statemem.cb = cb;
      inst.CustomSetSkinMode?.('normal_skin');
      inst.CustomSetShadowForSkinMode?.('weremoose_skin');
      inst.CustomSetDebuffSymbolForSkinMode?.('weremoose_skin');
      inst.sg.playClips([play('weremoose_revert')]);
      for (const v of weremoose_symbols) {
        inst.AnimState.OverrideSkinSymbol(v, 'weremoose_build', v);
      }
      inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/moose/death_voice', undefined, 0.5);
      EnableController(inst, false);
    },
    timeline: [
      time(14, inst => {
        inst.sg.removeStateTag('transformpre');
        inst.CustomSetShadowForSkinMode?.('normal_skin');
        SpawnAtInst(inst, 'weremoose_revert_fx');
      }),
      time(16, inst => {
        const { cb } = inst.sg.statemem;
        if (cb !== undefined && inst.hasTag('wereplayer')) {
          cb(inst);
          inst.CustomSetDebuffSymbolForSkinMode?.('weremoose_skin');
          inst.components.inventory?.Open();
          inst.sg.removeStateTag('transform');
        } else {
          inst.sg.goToState('idle');
        }
      }),
      // Not ported (Lua 3137): PlayFootstep at frame 28.
    ],
    events: [toIdle],
    onexit: inst => {
      if (inst.sg.hasStateTag('transform')) {
        // interrupted
        if (!inst.hasTag('wereplayer')) {
          inst.CustomSetShadowForSkinMode?.('normal_skin');
          inst.CustomSetDebuffSymbolForSkinMode?.('normal_skin');
          if (!inst.components.health?.IsDead()) {
            inst.components.inventory?.Open();
          }
        } else if (inst.sg.hasStateTag('transformpre')) {
          inst.CustomSetSkinMode?.('weremoose_skin');
        } else if (inst.sg.statemem.cb !== undefined) {
          inst.sg.statemem.cb(inst);
          if (!inst.components.health?.IsDead()) {
            inst.components.inventory?.Open();
          }
        }
      } else {
        inst.CustomSetDebuffSymbolForSkinMode?.('normal_skin');
      }
      for (const v of weremoose_symbols) {
        inst.AnimState.ClearOverrideSymbol(v);
      }
      EnableController(inst, true);
    },
  }),
  state({
    // Lua 3182-3226
    name: 'transform_weregoose',
    tags: ['busy', 'pausepredict', 'transform', 'nomorph'],
    onenter: (inst, cb) => {
      inst.sg.statemem.cb = cb;
      inst.sg.playClips([play('transform_weregoose_pre')]);
      DoHurtSound(inst);
      inst.components.inventory?.DropEquipped(true);
    },
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        const { cb } = inst.sg.statemem;
        if (cb === undefined || inst.hasTag('wereplayer')) {
          inst.sg.goToState('idle');
          return;
        }
        cb(inst);
        inst.sg.playClips([play('transform_weregoose_pst')]);
        inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/goose/death_voice');
        SpawnAtInst(inst, 'weregoose_transform_fx');
        inst.sg.removeStateTag('transform');
      }),
    ],
    onexit: onexitTransform,
  }),
  state({
    // Lua 3228-3292
    name: 'transform_goose_person',
    tags: ['busy', 'pausepredict', 'transform', 'nomorph'],
    onenter: (inst, cb) => {
      ClearStatusAilments(inst);
      ForceStopHeavyLifting(inst);
      inst.locomotor?.stop();
      inst.sg.statemem.cb = cb;
      inst.sg.playClips([play('revert_weregoose_pre')]);
      inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/goose/death_voice');
      EnableController(inst, false);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength() + 18 * FRAMES);
    },
    events: [
      EventHandler('animover', inst => {
        if (!inst.sg.animationDone) {
          return;
        }
        const { cb } = inst.sg.statemem;
        if (cb === undefined || !inst.hasTag('wereplayer')) {
          inst.sg.goToState('idle');
          return;
        }
        cb(inst);
        inst.sg.playClips([play('revert_weregoose_pst')]);
        // Not ported (Lua 3257): PlayFootstep. Lua 3258-3260
        if (inst.IsOverWater?.()) {
          SpawnAtInst(inst, 'weregoose_splash');
        }
        SpawnAtInst(inst, 'weregoose_transform_fx');
        inst.components.inventory?.Open();
        inst.sg.removeStateTag('transform');
      }),
    ],
    ontimeout: inst => {
      if (!inst.sg.hasStateTag('transform')) {
        inst.sg.goToState('idle', true);
      }
    },
    onexit: onexitTransform,
  }),
  state({
    // Lua 5350-5449
    name: 'gnaw',
    tags: ['gnawing', 'working'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.statemem.action = inst.sg.getBufferedAction();
      inst.sg.playClips([play('atk_pre'), play('atk')]);
      inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
    },
    timeline: [
      time(6, inst => {
        const { action } = inst.sg.statemem;
        const target = action?.target;
        if (action && target) {
          if (action.action === 'MINE') {
            // Not ported (Lua 5370): REMOVELUNARBUILDUP.
            inst.sg.statemem.recoilstate = 'gnaw_recoil';
            // commonstates.lua PlayMiningFX, as `mine` plays it.
            inst.SoundEmitter.PlaySound('dontstarve/wilson/use_pick_rock');
          } else if (action.action === 'HAMMER') {
            inst.SoundEmitter.PlaySound('dontstarve/wilson/hit');
          } else if (action.action === 'DIG') {
            const { x, y, z } = target.getPosition();
            SpawnPrefab('shovel_dirt', new Vector3(x, y, z));
          }
        }
        inst.sg.performBufferedAction();
      }),
      // The state's `gnawing` tag is also the entity's (Lua 5361, 5388).
      time(7, inst => inst.sg.removeStateTag('gnawing')),
      // Not ported (Lua 5391-5434): held-action repetition, as `chop` and `mine`.
    ],
    events: [toIdle],
  }),
  state({
    // Lua 5451-5492
    name: 'gnaw_recoil',
    tags: ['busy', 'nopredict', 'nomorph'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      inst.sg.playClips([play('hit')]);
      inst.ShakeCamera?.('FULL', 0.4, 0.02, 0.15);
      inst.motorSpeed = -6;
    },
    onupdate: inst => {
      const { speed } = inst.sg.statemem;
      if (speed !== undefined) {
        inst.motorSpeed = speed;
        inst.sg.statemem.speed = speed * 0.6;
      }
    },
    timeline: [
      time(1, inst => {
        inst.sg.statemem.speed = -2;
      }),
      time(5, inst => {
        inst.sg.statemem.speed = undefined;
        inst.motorSpeed = undefined;
      }),
    ],
    events: [toIdle],
    onexit: inst => {
      inst.motorSpeed = undefined;
    },
  }),
  state({
    // Lua 21788-21814. Not ported: ShowActions.
    name: 'tackle_pre',
    tags: ['busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([play('charge_lag_pre')]);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength() - FRAMES);
    },
    ontimeout: inst => {
      inst.sg.performBufferedAction();
      if (inst.sg.stateName === 'tackle_pre') {
        // action failed, do it anyway!
        inst.sg.statemem.tackling = true;
        inst.sg.goToState('tackle_start');
      }
    },
  }),
  state({
    // Lua 21816-21897
    name: 'tackle_start',
    tags: ['busy', 'nopredict', 'nomorph', 'nointerrupt', 'canelectrocute'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([play('charge_pre')]);
      inst.motorSpeed = WEREMOOSE_TACKLE_SPEED;
      inst.physics.ClearCollidesWith(COLLISION.CHARACTERS);
      inst.sg.statemem.targets = new Set();
      inst.sg.statemem.edgecount = 0;
      inst.sg.statemem.trailtask = StartTrail(inst);
    },
    timeline: [time(4, PlayMooseFootstep)],
    onupdate: inst => {
      UpdateTackle(inst);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          const { statemem } = inst.sg;
          statemem.tackling = true;
          inst.sg.goToState('tackle', {
            targets: statemem.targets,
            edgecount: statemem.edgecount,
            trail: statemem.trailtask,
            loop: 3,
          });
        }
      }),
    ],
    onexit: StopTackle,
  }),
  state({
    // Lua 21899-22002. Not ported: cancelling the charge (woodie_curse_moose_3), as there is no skill tree.
    name: 'tackle',
    tags: ['busy', 'nopredict', 'nomorph', 'nointerrupt', 'canelectrocute', 'overridelocomote'],
    onenter: (inst, data) => {
      const { statemem } = inst.sg;
      statemem.targets = data?.targets;
      statemem.edgecount = data?.edgecount ?? 0;
      statemem.trailtask = data?.trail;
      statemem.loop = data?.loop ?? 0;
      if (inst.sg.currentClip?.name !== 'charge_loop') {
        inst.sg.playClips([play('charge_loop', true)]);
      }
      const length = inst.AnimState.GetCurrentAnimationLength();
      inst.sg.setTimeout(statemem.loop > 0 ? length : length * Math.random());
    },
    timeline: [time(1, PlayMooseFootstep), time(4, PlayMooseFootstep), time(10, PlayMooseFootstep)],
    onupdate: inst => {
      UpdateTackle(inst);
    },
    ontimeout: inst => {
      const { statemem } = inst.sg;
      if ((statemem.loop ?? 0) > 0) {
        statemem.tackling = true;
        inst.sg.goToState('tackle', {
          targets: statemem.targets,
          edgecount: statemem.edgecount,
          trail: statemem.trailtask,
          loop: statemem.loop! - 1,
        });
      } else {
        statemem.stopping = true;
        inst.sg.goToState('tackle_stop');
      }
    },
    onexit: StopTackle,
  }),
  state({
    // Lua 22004-22037
    name: 'tackle_collide',
    tags: ['busy', 'nopredict', 'nomorph', 'nointerrupt', 'canelectrocute'],
    onenter: inst => inst.sg.playClips([play('charge_bash')]),
    timeline: [
      time(8.5, inst => inst.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt')),
      time(32, inst => inst.sg.removeStateTag('nointerrupt')),
      time(35, inst => inst.sg.goToState('idle', true)),
    ],
    events: [toIdle],
  }),
  state({
    // Lua 22039-22084
    name: 'tackle_stop',
    tags: ['busy', 'nopredict', 'nomorph', 'nointerrupt', 'canelectrocute'],
    onenter: inst => {
      inst.sg.playClips([play('charge_pst')]);
      inst.sg.statemem.speed = WEREMOOSE_TACKLE_SPEED;
      inst.motorSpeed = WEREMOOSE_TACKLE_SPEED;
      PlayMooseFootstep(inst);
      inst.SoundEmitter.PlaySound('dontstarve/characters/woodie/moose/slide');
    },
    onupdate: inst => {
      const speed = inst.sg.statemem.speed ?? 0;
      if (speed > 0.1) {
        inst.motorSpeed = speed;
        inst.sg.statemem.speed = speed * 0.75;
      } else if (speed > 0) {
        inst.motorSpeed = undefined;
        inst.sg.statemem.speed = 0;
      }
    },
    timeline: [
      time(20, inst => inst.sg.removeStateTag('nointerrupt')),
      time(22, inst => inst.sg.goToState('idle', true)),
    ],
    events: [toIdle],
    onexit: inst => {
      inst.motorSpeed = undefined;
    },
  }),
  // Not ported (Lua 22086-22320): beaver_tailslap_pre, beaver_tailslap, weregoose_takeoff_pre, weregoose_takeoff,
  // weregoose_land and weregoose_land_pst, which USE_WEREFORM_SKILL enters; there is no skill tree.
];
