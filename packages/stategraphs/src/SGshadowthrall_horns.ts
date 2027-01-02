import { TheWorld } from '../../prefab/src/TheWorld';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { GetTime } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { DEGREES } from '../../behaviours/src/simutil';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { WorkAction } from '../../componets/src/workable';
import { DiffAngle } from '../../prefab/src/simutil';
import { SHADOWTHRALL_HORNS_CONFIG as CONFIG } from '../../prefab/src/generated/shadowthrall_horns.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { ShadowThrallHornsInstance as Inst, ShadowThrallTeammate } from '../../prefab/src/shadowthrall_horns';
import {
  RemovePhysicsColliders,
  ToggleOffAllObjectCollisions,
  ToggleOffCharacterCollisions,
  ToggleOnAllObjectCollisionsAt,
  ToggleOnCharacterCollisions,
  type PassThroughMem,
} from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates, type FallMem } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph';
import { TheSim } from '../../prefab/src/TheSim';

/**
 * stategraphs/SGshadowthrall_horns.lua.
 */
export type ShadowThrallHornsStateName =
  | 'idle'
  | 'spawndelay'
  | 'spawn'
  | 'death'
  | 'hit'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'jump'
  | 'jump_pst'
  | 'spit'
  | 'slap'
  | 'abyss_fall'
  | 'abyss_drop';
type Name = ShadowThrallHornsStateName;

/** The doattack event's data, as ChooseAttack reads it. */
type DoAttackData = { readonly target?: CombatInst } | undefined;
/** A devourable target: its graph's statemem names who devoured it. */
type Devourable = PrefabInstance;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface Spec {
  mem: PassThroughMem &
    Required<FallMem> & {
      // sg.statemem
      spawning: boolean;
      targets: Set<PrefabInstance>;
      doattack: DoAttackData;
      accel: number;
      decel: number;
      target: CombatInst;
      targetpos: Vector3;
      tracking: boolean;
      speed: number;
      devoured: Devourable;
      jumping: boolean;
      // sg.statemem of commonstates.lua
      thawing: boolean;
      data: unknown;
      fx: unknown;
      not_interrupted: boolean;
      // sg.mem
      lastattack: number;
      nextwalkvocal: number;
      // sg.mem of commonstates.lua
      burn_on_electrocute: boolean;
      noelectrocute: boolean;
      nocorpse: boolean;
    };
  data: {
    spawndelay: number | undefined;
    jump: CombatInst | undefined;
    slap: CombatInst | undefined;
    spit: Devourable;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type ShadowThrallHornsStateGraph = StateGraphInstance<Inst, Name, Spec>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, Spec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, Spec>>[1]) =>
  EventHandler<Inst, Name, E, Spec>(name, fn);

// Lua 5-7: ShakeAllCameras(CAMERASHAKE.VERTICAL, .7, .03, .15, inst, 30), through the world's camera shake.
export const DoFaceplantShake = luaFunction('DoFaceplantShake', (inst: Inst): void => {
  inst.shakeCamera?.(inst.getPosition(), 0.7, 0.03, 0.15, dstUnitsToWorld(30));
});

// Lua 11-30
export const ChooseAttack = luaFunction('ChooseAttack', (inst: Inst, data: DoAttackData): boolean => {
  const hands = inst.components.entitytracker.GetEntity('hands');
  if (hands !== undefined && hands.sg !== undefined && hands.sg.hasStateTag('attack')) {
    return false;
  }
  const wings = inst.components.entitytracker.GetEntity('wings');
  if (wings !== undefined && wings.sg !== undefined && wings.sg.hasStateTag('attack')) {
    return false;
  }

  if (data !== undefined && data.target !== undefined && isValidInst(data.target)) {
    if (inst.IsNear(data.target as PrefabInstance, dstUnitsToWorld(4))) {
      inst.sg.goToState('slap', data.target);
    } else {
      inst.sg.goToState('jump', data.target);
    }
    return true;
  }
  return false;
});

// Lua 34-38
const ondoattack = luaFunction('@34:27', (inst: Inst, data: unknown): void => {
  if (!inst.sg.hasStateTag('busy')) {
    ChooseAttack(inst, data as DoAttackData);
  }
});

// Lua 45-48
const AOE_RANGE_PADDING = 3;
const AOE_TARGET_MUSTHAVE_TAGS = ['_combat'];
const AOE_TARGET_CANT_TAGS = ['INLIMBO', 'flight', 'invisible', 'notarget', 'noattack', 'shadowthrall'];
const AOE_DEVOUR_RADIUS_SQ = dstUnitsToWorld(CONFIG.devourRadius) * dstUnitsToWorld(CONFIG.devourRadius);

/**
 * Lua 50-90. `dist` and `radius` are in DST units. Returns the devoured target, as devour turns from `true` into it.
 */
export const DoAOEAttack = luaFunction(
  'DoAOEAttack',
  (
    inst: Inst,
    dist: number,
    radius: number,
    heavymult: number | undefined,
    mult: number | undefined,
    forcelanded: boolean,
    targets: Set<PrefabInstance> | undefined,
    devour?: boolean | Devourable,
  ): Devourable | undefined => {
    inst.components.combat.ignorehitrange = true;
    const position = inst.getPosition().clone();
    if (dist !== 0) {
      const rot = inst.rotation * DEGREES;
      position.x += dstUnitsToWorld(dist) * Math.cos(rot);
      position.z -= dstUnitsToWorld(dist) * Math.sin(rot);
    }
    for (const v of TheSim.FindEntities(
      position.x,
      position.y,
      position.z,
      dstUnitsToWorld(radius + AOE_RANGE_PADDING),
      AOE_TARGET_MUSTHAVE_TAGS,
      AOE_TARGET_CANT_TAGS,
    )) {
      if (
        (v as unknown) !== inst &&
        !(targets !== undefined && targets.has(v)) &&
        v.isValid() &&
        !v.inlimbo &&
        !(v.components.health !== undefined && v.components.health.IsDead())
      ) {
        const range = dstUnitsToWorld(radius) + v.getPhysicsRadius(0);
        const dsq = v.GetDistanceSqToPoint(position);
        if (dsq < range * range && inst.components.combat.CanTarget(v as CombatInst)) {
          if (targets) {
            targets.add(v);
            // Not ported (Lua 69-71): no rider is ported, so no target has a mount.
            //   if (mult or devour == true) and v.components.rider and v.components.rider.mount then
            //     targets[v.components.rider.mount] = true
            //   end
          }
          inst.components.combat.DoAttack(v as CombatInst);
          if (
            devour === true &&
            v.sg !== undefined &&
            v.HasOneOfTags(['player', 'devourable']) &&
            dsq < AOE_DEVOUR_RADIUS_SQ
          ) {
            v.PushEventImmediate('devoured', { attacker: inst });
            if (v.sg.hasStateTag('devoured') && v.sg.statemem.attacker === inst) {
              devour = v;
            }
          }
          if (mult !== undefined && devour !== v) {
            const strengthmult =
              (v.components.inventory !== undefined &&
                'ArmorHasTag' in v.components.inventory &&
                v.components.inventory.ArmorHasTag('heavyarmor')) ||
              v.hasTag('heavybody')
                ? heavymult
                : mult;
            v.PushEvent('knockback', {
              knocker: inst,
              radius: radius + dist + 3,
              strengthmult,
              forcelanded,
            });
          }
        }
      }
    }
    inst.components.combat.ignorehitrange = false;
    return typeof devour === 'object' ? devour : undefined;
  },
);

// Lua 92-96, in DST units.
const SLAP_BEAM_LEN = CONFIG.slapBeam.length;
const SLAP_BEAM_WID = CONFIG.slapBeam.width;
const SLAP_AOE_DIST = SLAP_BEAM_LEN / 2;
const SLAP_AOE_RADIUS = Math.sqrt(SLAP_AOE_DIST * SLAP_AOE_DIST + (SLAP_BEAM_WID * SLAP_BEAM_WID) / 4);

/** Lua 97-126. The beam is measured in world units: its length, width and the target's physics radius. */
export const DoAOESlap = luaFunction('DoAOESlap', (inst: Inst): void => {
  inst.components.combat.ignorehitrange = true;
  const { x, z } = inst.getPosition();
  const theta = inst.rotation * DEGREES;
  const vx = Math.cos(theta);
  const vz = -Math.sin(theta);
  for (const v of TheSim.FindEntities(
    x + dstUnitsToWorld(SLAP_AOE_DIST) * vx,
    0,
    z + dstUnitsToWorld(SLAP_AOE_DIST) * vz,
    dstUnitsToWorld(SLAP_AOE_RADIUS + AOE_RANGE_PADDING),
    AOE_TARGET_MUSTHAVE_TAGS,
    AOE_TARGET_CANT_TAGS,
  )) {
    if (
      (v as unknown) !== inst &&
      v.isValid() &&
      !v.inlimbo &&
      !(v.components.health !== undefined && v.components.health.IsDead())
    ) {
      const physrad = v.getPhysicsRadius(0);
      const { x: x1, z: z1 } = v.getPosition();
      const dx = x1 - x;
      const dz = z1 - z;
      const dot = vx * dx + vz * dz;
      if (
        dot > 0 &&
        dot < dstUnitsToWorld(SLAP_BEAM_LEN) + physrad &&
        //perpendicular vector: (vz, -vx)
        Math.abs(vz * dx - vx * dz) < dstUnitsToWorld(SLAP_BEAM_WID) + physrad &&
        inst.components.combat.CanTarget(v as CombatInst)
      ) {
        const combat = v.components.combat!;
        const noimpactsound = combat.noimpactsound;
        combat.noimpactsound = true;
        inst.components.combat.DoAttack(v as CombatInst);
        combat.noimpactsound = noimpactsound;
      }
    }
  }
  inst.components.combat.ignorehitrange = false;
});

// Lua 128-139
const COLLAPSIBLE_WORK_ACTIONS: Partial<Record<WorkAction, true>> = {
  CHOP: true,
  HAMMER: true,
  MINE: true,
  // no digging
};
const COLLAPSIBLE_TAGS = ['NPC_workable'];
for (const k of Object.keys(COLLAPSIBLE_WORK_ACTIONS)) {
  COLLAPSIBLE_TAGS.push(`${k}_workable`);
}
const NON_COLLAPSIBLE_TAGS = ['FX', /*"NOCLICK",*/ 'DECOR', 'INLIMBO'];

/** Lua 141-162. `dist` and `radius` are in DST units. */
export const DoAOEWork = luaFunction(
  'DoAOEWork',
  (inst: Inst, dist: number, radius: number, targets: Set<PrefabInstance> | undefined): void => {
    const position = inst.getPosition().clone();
    if (dist !== 0) {
      const rot = inst.rotation * DEGREES;
      position.x += dstUnitsToWorld(dist) * Math.cos(rot);
      position.z -= dstUnitsToWorld(dist) * Math.sin(rot);
    }
    for (const v of TheSim.FindEntities(
      position.x,
      position.y,
      position.z,
      dstUnitsToWorld(radius),
      undefined,
      NON_COLLAPSIBLE_TAGS,
      COLLAPSIBLE_TAGS,
    )) {
      if (
        !(targets !== undefined && targets.has(v)) &&
        v.isValid() &&
        !v.inlimbo &&
        v.components.workable !== undefined
      ) {
        const work_action = v.components.workable.GetWorkAction();
        //V2C: nil action for NPC_workable (e.g. campfires)
        if (
          (work_action === undefined && v.hasTag('NPC_workable')) ||
          (v.components.workable.CanBeWorked() && work_action !== undefined && COLLAPSIBLE_WORK_ACTIONS[work_action])
        ) {
          v.components.workable.Destroy(inst);
        }
      }
    }
  },
);

// Lua 164-166
export const PlaySlapSound = luaFunction('PlaySlapSound', (inst: Inst): void => {
  inst.SoundEmitter.PlaySound('rifts2/thrall_horns/smack');
});

// Lua 168-174
export const IsDevouring = luaFunction('IsDevouring', (inst: Inst, target: Devourable | undefined): boolean => {
  return (
    target !== undefined &&
    target.isValid() &&
    target.sg !== undefined &&
    target.sg.hasStateTag('devoured') &&
    target.sg.statemem.attacker === inst
  );
});

/** Lua 176-187 */
export const DoChew = luaFunction(
  'DoChew',
  (inst: Inst, target: Devourable | undefined, useimpactsound?: boolean): void => {
    if (!useimpactsound) {
      inst.SoundEmitter.PlaySound('dontstarve/impacts/impact_flesh_med_dull');
    }
    if (IsDevouring(inst, target)) {
      const combat = target!.components.combat!;
      const [dmg, spdmg] = inst.components.combat.CalcDamage(target as CombatInst, undefined);
      const noimpactsound = combat.noimpactsound;
      combat.noimpactsound = !useimpactsound;
      combat.GetAttacked(inst, dmg, undefined, undefined, spdmg);
      combat.noimpactsound = noimpactsound;
    }
  },
);

// Lua 189-196
export const DoSpitOut = luaFunction('DoSpitOut', (inst: Inst, target: Devourable | undefined): void => {
  if (IsDevouring(inst, target)) {
    target!.sg!.handleEvent('spitout', {
      spitter: inst,
      rot: inst.rotation,
      radius: inst.getPhysicsRadius(0) / WORLD_SCALE + 3,
      strengthmult: 0.667,
      starthigh: true,
    });
    if (!inst.components.health.IsDead()) {
      inst.components.combat.SetTarget(target as CombatInst);
    }
  }
});

// Lua 198-204
const SetShadowScale = (inst: Inst, scale: number): void => {
  inst.DynamicShadow.SetSize(5 * scale, 2.5 * scale);
};
const SetSpawnShadowScale = (inst: Inst, scale: number): void => {
  inst.DynamicShadow.SetSize(1.5 * scale, scale);
};

// Lua 206
const TEAM_ATTACK_COOLDOWN = 1;

// Lua 207-253
export const SetTeamAttackCooldown = luaFunction('SetTeamAttackCooldown', (inst: Inst, isstart?: boolean): void => {
  if (isstart) {
    inst.sg.mem.lastattack = GetTime();
    inst.components.combat.StartAttack();
  } else {
    inst.components.combat.RestartCooldown();
  }
  const target = inst.components.combat.target as PrefabInstance | undefined;
  const hands = inst.components.entitytracker.GetEntity('hands');
  if (hands !== undefined && hands.components.combat !== undefined) {
    hands.components.combat.OverrideCooldown(Math.max(TEAM_ATTACK_COOLDOWN, hands.components.combat.GetCooldown()));
    if (target !== undefined) {
      hands.components.combat.SetTarget(target);
    }
  }
  const wings = inst.components.entitytracker.GetEntity('wings');
  if (wings !== undefined && wings.components.combat !== undefined) {
    wings.components.combat.OverrideCooldown(Math.max(TEAM_ATTACK_COOLDOWN, wings.components.combat.GetCooldown()));
    if (target !== undefined) {
      wings.components.combat.SetTarget(target);
    }
  }
  if (target !== undefined && (hands !== undefined || wings !== undefined)) {
    inst.formation = target.GetAngleToPoint(inst.getPosition());
    if (hands !== undefined && wings !== undefined) {
      const f1 = inst.formation + 120;
      const f2 = inst.formation - 120;
      const hands_dir = target.GetAngleToPoint(hands.getPosition());
      const wings_dir = target.GetAngleToPoint(wings.getPosition());
      const hands_diff1 = DiffAngle(hands_dir, f1);
      const hands_diff2 = DiffAngle(hands_dir, f2);
      const wings_diff1 = DiffAngle(wings_dir, f1);
      const wings_diff2 = DiffAngle(wings_dir, f2);
      if (hands_diff1 + wings_diff2 < hands_diff2 + wings_diff1) {
        hands.formation = f1;
        wings.formation = f2;
      } else {
        hands.formation = f2;
        wings.formation = f1;
      }
    } else {
      ((hands ?? wings) as ShadowThrallTeammate).formation = inst.formation + 180;
    }
  } else {
    inst.formation = undefined;
  }
});

// Lua 255-267
export const ResetTeamTarget = luaFunction('ResetTeamTarget', (inst: Inst): void => {
  const target = inst.components.combat.target;
  if (target !== undefined) {
    const hands = inst.components.entitytracker.GetEntity('hands');
    if (hands !== undefined && hands.components.combat !== undefined) {
      hands.components.combat.SetTarget(target);
    }
    const wings = inst.components.entitytracker.GetEntity('wings');
    if (wings !== undefined && wings.components.combat !== undefined) {
      wings.components.combat.SetTarget(target);
    }
  }
});

const toIdle = Event('animover', inst => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
});

const states = [
  // Lua 271-279
  State<Inst, Name, Spec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name, true);
    },
  }),

  // Lua 281-307
  State<Inst, Name, Spec, 'spawndelay'>({
    name: 'spawndelay',
    tags: ['busy', 'noattack', 'temp_invincible', 'invisible'],
    onenter: (inst, delay) => {
      inst.components.locomotor.Stop();
      inst.DynamicShadow.Enable(false);
      inst.physics.SetActive(false);
      inst.Hide();
      inst.addTag('NOCLICK');
      inst.sg.setTimeout(delay ?? 0);
    },
    ontimeout: inst => {
      inst.sg.statemem.spawning = true;
      inst.sg.goToState('spawn');
    },
    onexit: inst => {
      if (!inst.sg.statemem.spawning) {
        inst.DynamicShadow.Enable(true);
      }
      inst.physics.SetActive(true);
      inst.Show();
      inst.removeTag('NOCLICK');
    },
  }),

  // Lua 309-372.
  State<Inst, Name, Spec, 'spawn'>({
    name: 'spawn',
    tags: ['appearing', 'busy', 'noattack', 'temp_invincible'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.appear.name);
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/appear_cloth');
      inst.DynamicShadow.Enable(false);
      ToggleOffCharacterCollisions(inst);
      inst.sg.mem.lastattack = GetTime();
    },
    timeline: [
      FrameEvent(7, inst => {
        SetSpawnShadowScale(inst, 0.25);
        inst.DynamicShadow.Enable(true);
      }),
      FrameEvent(8, inst => SetSpawnShadowScale(inst, 0.5)),
      FrameEvent(9, inst => SetSpawnShadowScale(inst, 0.75)),
      FrameEvent(10, inst => SetSpawnShadowScale(inst, 1)),
      FrameEvent(40, inst => SetSpawnShadowScale(inst, 0.93)),
      FrameEvent(42, inst => SetSpawnShadowScale(inst, 0.9)),
      FrameEvent(44, inst => SetShadowScale(inst, 0.6)),
      FrameEvent(45, inst => {
        SetShadowScale(inst, 0.8);
        inst.SoundEmitter.PlaySound('rifts2/thrall_horns/appear_f46');
      }),
      FrameEvent(46, inst => SetShadowScale(inst, 1)),
      FrameEvent(47, inst => {
        inst.sg.removeStateTag('temp_invincible');
        inst.sg.removeStateTag('noattack');
        inst.sg.removeStateTag('appearing');
        inst.sg.statemem.targets = new Set();
        DoAOEWork(inst, 0, CONFIG.faceplantRadius, inst.sg.statemem.targets);
        DoAOEAttack(inst, 0, CONFIG.faceplantRadius, 1.3, 1, false, inst.sg.statemem.targets);
      }),
      FrameEvent(48, inst => {
        ToggleOnCharacterCollisions(inst);
        DoFaceplantShake(inst);
        DoAOEWork(inst, 0, CONFIG.faceplantRadius, inst.sg.statemem.targets);
        DoAOEAttack(inst, 0, CONFIG.faceplantRadius, 1.3, 1, false, inst.sg.statemem.targets);
      }),
      FrameEvent(71, inst => {
        inst.sg.addStateTag('caninterrupt');
      }),
    ],
    events: [toIdle],
    onexit: inst => {
      SetShadowScale(inst, 1);
      inst.DynamicShadow.Enable(true);
      ToggleOnCharacterCollisions(inst);
    },
  }),

  // Lua 374-415.
  State<Inst, Name, Spec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/vocalization_death');
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/death_cloth');
    },
    timeline: [
      FrameEvent(9, inst => {
        RemovePhysicsColliders(inst);
        SetShadowScale(inst, 0.7);
      }),
      FrameEvent(10, inst => SetShadowScale(inst, 0.5)),
      FrameEvent(11, inst => SetSpawnShadowScale(inst, 1)),
      FrameEvent(36, inst => SetSpawnShadowScale(inst, 0.75)),
      FrameEvent(37, inst => inst.SoundEmitter.PlaySound('rifts2/thrall_generic/death_pop')),
      FrameEvent(38, inst => SetSpawnShadowScale(inst, 0.5)),
      FrameEvent(40, inst => SetSpawnShadowScale(inst, 0.25)),
      FrameEvent(41, inst => inst.DynamicShadow.Enable(false)),
      FrameEvent(44, inst => {
        const pos = inst.getPosition().clone();
        pos.y = dstUnitsToWorld(3);
        inst.components.lootdropper.DropLoot(pos);
        inst.addTag('NOCLICK');
        inst.persists = false;
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.remove();
        }
      }),
    ],
  }),

  // Lua 417-465
  State<Inst, Name, Spec, 'hit'>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/vocalization_hit');
    },
    timeline: [
      FrameEvent(7, inst => {
        if (inst.sg.statemem.doattack === undefined) {
          inst.sg.addStateTag('caninterrupt');
          if (
            inst.components.entitytracker.GetEntity('hands') === undefined &&
            inst.components.entitytracker.GetEntity('wings') === undefined
          ) {
            //
            inst.components.combat.ResetCooldown();
          }
        }
      }),
      FrameEvent(10, inst => {
        if (inst.sg.statemem.doattack !== undefined) {
          if (ChooseAttack(inst, inst.sg.statemem.doattack)) {
            return;
          }
          inst.sg.statemem.doattack = undefined;
        }
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [
      Event('doattack', (inst, data) => {
        if (inst.sg.hasStateTag('busy')) {
          inst.sg.statemem.doattack = data as DoAttackData;
          inst.sg.removeStateTag('caninterrupt');
          return true;
        }
        return undefined;
      }),
      toIdle,
    ],
  }),

  // Lua 467-470
  State<Inst, Name, Spec, 'walk_start'>({
    name: 'walk_start',
    onenter: inst => inst.sg.goToState('walk'),
  }),

  // Lua 472-520
  State<Inst, Name, Spec, 'walk'>({
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      if (!inst.AnimState.IsCurrentAnimation(clips.walk_loop.name)) {
        inst.AnimState.PlayAnimation(clips.walk_loop.name, true);
      }
      const t = GetTime();
      if (t > (inst.sg.mem.nextwalkvocal ?? 0)) {
        inst.SoundEmitter.PlaySound('rifts2/thrall_generic/vocalization_small');
        inst.sg.mem.nextwalkvocal = t + 0.5 + inst.random();
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    onupdate: inst => {
      if (inst.sg.statemem.accel !== undefined) {
        const k = Math.min(1, inst.sg.statemem.accel + 0.075);
        inst.sg.statemem.accel = k < 1 ? k : undefined;
        inst.components.locomotor.walkspeed = dstUnitsToWorld(k * CONFIG.walkspeed);
        inst.components.locomotor.WalkForward();
      } else if (inst.sg.statemem.decel !== undefined) {
        const k = Math.max(0.7, inst.sg.statemem.decel - 0.075);
        inst.sg.statemem.decel = k > 0.7 ? k : undefined;
        inst.components.locomotor.walkspeed = dstUnitsToWorld(k * CONFIG.walkspeed);
        inst.components.locomotor.WalkForward();
      }
    },
    timeline: [
      FrameEvent(6, inst => {
        inst.sg.statemem.decel = 1;
      }),
      FrameEvent(10, inst => {
        inst.sg.statemem.accel = inst.sg.statemem.decel ?? 0.7;
      }),
    ],
    ontimeout: inst => {
      inst.sg.goToState('walk');
    },
    onexit: inst => {
      inst.components.locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
    },
  }),

  // Lua 522-539
  State<Inst, Name, Spec, 'walk_stop'>({
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.walk_pst.name);
    },
    events: [toIdle],
  }),

  // Lua 541-663
  State<Inst, Name, Spec, 'jump'>({
    name: 'jump',
    tags: ['busy', 'attack', 'jumping'],
    onenter: (inst, target) => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.jump.name);
      if (target !== undefined && isValidInst(target)) {
        inst.sg.statemem.target = target;
        inst.sg.statemem.targetpos = target.getPosition().clone();
        inst.sg.statemem.tracking = true;
        inst.ForceFacePoint(inst.sg.statemem.targetpos);
      }
    },
    onupdate: inst => {
      if (inst.sg.statemem.tracking) {
        const target = inst.sg.statemem.target;
        const targetpos = inst.sg.statemem.targetpos!;
        if (target !== undefined) {
          if (isValidInst(target)) {
            targetpos.copy(target.getPosition());
          } else {
            inst.sg.statemem.target = undefined;
          }
        }
        inst.ForceFacePoint(targetpos);
      }
    },
    timeline: [
      FrameEvent(4, inst => inst.SoundEmitter.PlaySound('rifts2/thrall_horns/jump_f5')),
      FrameEvent(6, inst => {
        inst.sg.statemem.tracking = false;
      }),
      // In DST units: the distances, the physics radius and the speed, which SetMotorVelOverride takes in world units.
      FrameEvent(9, inst => {
        const position = inst.getPosition();
        const { x, z } = position;
        let targetdist =
          inst.sg.statemem.targetpos !== undefined
            ? Math.min(9, position.distanceTo(inst.sg.statemem.targetpos) / WORLD_SCALE)
            : 7.5;
        const theta = inst.rotation * DEGREES;
        const costheta = Math.cos(theta);
        const sintheta = Math.sin(theta);
        const physrad = inst.getPhysicsRadius(0) / WORLD_SCALE;
        targetdist = targetdist + physrad;
        let dist = Math.min(1, targetdist);
        while (dist < targetdist) {
          if (
            !TheWorld.Map.IsPassableAtPoint(
              x + costheta * dstUnitsToWorld(dist),
              0,
              z - sintheta * dstUnitsToWorld(dist),
            )
          ) {
            break;
          }
          dist = Math.min(targetdist, dist + 0.5);
        }
        dist = Math.max(1, dist - physrad);
        // 30 fps; 20 frames at full speed
        inst.sg.statemem.speed = (dist * 30) / 20;
        inst.physics.SetMotorVelOverride(dstUnitsToWorld(inst.sg.statemem.speed), 0, 0);
      }),
      FrameEvent(10, inst => {
        ToggleOffAllObjectCollisions(inst);
        SetTeamAttackCooldown(inst, true);
        inst.sg.addStateTag('nointerrupt');
      }),
      FrameEvent(29, inst => {
        SetTeamAttackCooldown(inst);
        inst.SoundEmitter.PlaySound('rifts2/thrall_horns/jump_f31');
        inst.sg.statemem.targets = new Set();
        DoAOEWork(inst, 0, CONFIG.faceplantRadius, inst.sg.statemem.targets);
        inst.sg.statemem.devoured = DoAOEAttack(
          inst,
          0,
          CONFIG.faceplantRadius,
          1.3,
          1,
          false,
          inst.sg.statemem.targets,
          true,
        );
      }),
      FrameEvent(30, inst => {
        inst.sg.removeStateTag('nointerrupt');
        ToggleOnAllObjectCollisionsAt(inst);
        inst.physics.SetMotorVelOverride(dstUnitsToWorld(0.5 * inst.sg.statemem.speed!), 0, 0);
        DoFaceplantShake(inst);
        DoAOEWork(inst, 0, CONFIG.faceplantRadius, inst.sg.statemem.targets);
        inst.sg.statemem.devoured =
          DoAOEAttack(
            inst,
            0,
            CONFIG.faceplantRadius,
            1.3,
            1,
            false,
            inst.sg.statemem.targets,
            inst.sg.statemem.devoured === undefined,
          ) ?? inst.sg.statemem.devoured;
        if (inst.sg.statemem.devoured) {
          inst.SoundEmitter.PlaySound('dontstarve/common/teleportworm/swallow');
          inst.SoundEmitter.PlaySound('rifts2/thrall_horns/wormhole_amb', 'devour_loop');
        }
      }),
      FrameEvent(33, inst => inst.physics.SetMotorVelOverride(dstUnitsToWorld(0.4 * inst.sg.statemem.speed!), 0, 0)),
      FrameEvent(35, inst => inst.physics.SetMotorVelOverride(dstUnitsToWorld(0.2 * inst.sg.statemem.speed!), 0, 0)),
      FrameEvent(37, inst => inst.physics.SetMotorVelOverride(dstUnitsToWorld(0.1 * inst.sg.statemem.speed!), 0, 0)),
      FrameEvent(39, inst => inst.physics.SetMotorVelOverride(dstUnitsToWorld(0.05 * inst.sg.statemem.speed!), 0, 0)),
      FrameEvent(41, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.physics.SetMotorVelOverride(dstUnitsToWorld(0.05 * inst.sg.statemem.speed!), 0, 0);
          inst.sg.statemem.jumping = true;
          if (inst.sg.statemem.devoured !== undefined && inst.sg.statemem.devoured.isValid()) {
            inst.sg.goToState('spit', inst.sg.statemem.devoured);
          } else {
            inst.sg.goToState('jump_pst');
          }
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.jumping) {
        inst.SoundEmitter.KillSound('devour_loop');
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        DoSpitOut(inst, inst.sg.statemem.devoured);
        ResetTeamTarget(inst); //team may have dropped target while devoured
      }
      if (inst.sg.mem.isobstaclepassthrough) {
        ToggleOnAllObjectCollisionsAt(inst);
      }
    },
  }),

  // Lua 665-700
  State<Inst, Name, Spec, 'jump_pst'>({
    name: 'jump_pst',
    tags: ['busy', 'attack', 'jumping'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.jump_pst.name);
    },
    timeline: [
      FrameEvent(2, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        inst.sg.removeStateTag('jumping');
      }),
      FrameEvent(8, inst => inst.SoundEmitter.PlaySound('rifts2/thrall_horns/spit_f14', null, 0.7)),
      FrameEvent(14, inst => inst.SoundEmitter.KillSound('devour_loop')),
    ],
    events: [toIdle],
    onexit: inst => {
      inst.SoundEmitter.KillSound('devour_loop');
      if (inst.sg.hasStateTag('jumping')) {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
      }
    },
  }),

  // Lua 702-755
  State<Inst, Name, Spec, 'spit'>({
    name: 'spit',
    tags: ['busy', 'attack', 'jumping'],
    onenter: (inst, devoured) => {
      inst.AnimState.PlayAnimation(clips.spit.name);
      inst.sg.statemem.devoured = devoured;
    },
    timeline: [
      FrameEvent(2, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        inst.sg.removeStateTag('jumping');
      }),
      FrameEvent(8, inst => inst.SoundEmitter.PlaySound('rifts2/thrall_horns/spit_f14')),
      FrameEvent(22, inst => {
        SetTeamAttackCooldown(inst);
        DoChew(inst, inst.sg.statemem.devoured);
      }),
      FrameEvent(28, inst => DoChew(inst, inst.sg.statemem.devoured)),
      FrameEvent(38, inst => DoChew(inst, inst.sg.statemem.devoured)),
      FrameEvent(44, inst => DoChew(inst, inst.sg.statemem.devoured)),
      FrameEvent(55, inst => inst.SoundEmitter.PlaySound('rifts2/thrall_horns/spit_f46')),
      // The Lua lists the chew first, but State's table.sort, which is not stable, leaves this timeline's two frame 58
      // events the other way round: the target is spat out before the last chew, which then hits nothing.
      FrameEvent(58, inst => {
        inst.SoundEmitter.KillSound('devour_loop');
        const devoured = inst.sg.statemem.devoured;
        inst.sg.statemem.devoured = undefined;
        DoSpitOut(inst, devoured);
        SetTeamAttackCooldown(inst); //team may have dropped target while devoured
      }),
      FrameEvent(58, inst => DoChew(inst, inst.sg.statemem.devoured, true)),
    ],
    events: [toIdle],
    onexit: inst => {
      inst.SoundEmitter.KillSound('devour_loop');
      if (inst.sg.hasStateTag('jumping')) {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
      }
      DoSpitOut(inst, inst.sg.statemem.devoured);
      ResetTeamTarget(inst); //team may have dropped target while devoured
    },
  }),

  // Lua 757-805
  State<Inst, Name, Spec, 'slap'>({
    name: 'slap',
    tags: ['busy', 'attack'],
    onenter: (inst, target) => {
      inst.components.locomotor.Stop();
      inst.SetEightFaced();
      inst.AnimState.PlayAnimation(clips.slap.name);
      const dir =
        target !== undefined && isValidInst(target) ? inst.GetAngleToPoint(target.getPosition()) : inst.rotation;
      //snap to 45's
      inst.setRotation(Math.floor(dir / 45 + 0.5) * 45);
    },
    timeline: [
      FrameEvent(8, PlaySlapSound),
      FrameEvent(14, inst => {
        SetTeamAttackCooldown(inst, true);
        DoAOESlap(inst);
      }),
      //
      FrameEvent(14, PlaySlapSound),
      FrameEvent(20, DoAOESlap),
      //
      FrameEvent(26, PlaySlapSound),
      FrameEvent(32, DoAOESlap),
      //
      FrameEvent(30, PlaySlapSound),
      FrameEvent(36, DoAOESlap),
      //
      FrameEvent(36, PlaySlapSound),
      FrameEvent(42, inst => {
        SetTeamAttackCooldown(inst);
        DoAOESlap(inst);
      }),
    ],
    events: [toIdle],
    onexit: inst => {
      inst.SetFourFaced();
    },
  }),
];

// Lua 1040
CommonStates.AddVoidFallStates<Inst, Name, Spec>(states, { voiddrop: clips.hit.name });

/** StateGraph("shadowthrall_horns", states, events, "idle"), Lua 810. */
export function ShadowThrallHornsStateGraph(inst: Inst): ShadowThrallHornsStateGraph {
  const sg = new StateGraphInstance<Inst, Name, Spec>(inst, states, []);
  // Lua 33-43
  sg.listenForEvent('doattack', ondoattack);
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, Spec>(false, true),
    CommonHandlers.OnFallInVoid<Inst, Name, Spec>(),
    CommonHandlers.OnAttacked<Inst, Name, Spec>(),
    CommonHandlers.OnDeath<Inst, Name, Spec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
