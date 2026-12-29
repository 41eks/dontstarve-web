import { TheSim } from '../../prefab/src/TheSim';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AttackWall, type AttackWallInst } from '../src/attackwall';
import {
  ActionNode,
  BT,
  ConditionNode,
  FAILED,
  LoopNode,
  READY,
  RUNNING,
  SUCCESS,
  WaitNode,
} from '../src/behaviourtree';
import { ChaseAndAttack, type ChaseAndAttackInst } from '../src/chaseandattack';
import { UseShield, type UseShieldInst } from '../src/useshield';
import { Wander } from '../src/wander';
import type { BrainInst } from '../src/types';

/** An inst's clock plus a listener table whose `emit` stands in for PushEvent from other entities. */
function eventInst() {
  let time = 0;
  const listeners = new Map<string, Set<(inst: unknown, data: never) => void>>();
  return {
    getTime: () => time,
    random: () => 0,
    advance(seconds: number) {
      time += seconds;
    },
    ListenForEvent(event: string, fn: (inst: unknown, data: never) => void) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(fn);
      return () => set.delete(fn);
    },
    emit(event: string, data?: unknown) {
      for (const fn of listeners.get(event) ?? []) {
        fn(undefined, data as never);
      }
    },
    listenerCount: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
  };
}

describe('AttackWall', () => {
  /** DST facing: rotation 0 looks along +x, angles grow toward -z. */
  function wallInst(rotation: number, walls: { position: THREE.Vector3; dead?: boolean }[]) {
    const clock = eventInst();
    const found = walls.map(({ position, dead = false }) => ({
      isValid: () => true,
      IsVisible: () => true,
      getPosition: () => position,
      components: { health: { IsDead: () => dead } },
    }));
    const position = new THREE.Vector3();
    const inst = {
      ...clock,
      rotation,
      getPosition: () => position,
      getPhysicsRadius: () => 0.5,
      isValid: () => true,
      GetAngleToPoint: (point: THREE.Vector3) =>
        (Math.atan2(-(point.z - position.z), point.x - position.x) * 180) / Math.PI,
      components: {
        locomotor: { Stop: vi.fn() },
        combat: { CanTarget: vi.fn(() => true), TryAttack: vi.fn(() => true) },
      },
    };
    const FindEntities = vi.fn(() => found as never);
    TheSim.BindEnts({ FindEntities, FindFirstEntityWithTag: () => undefined });
    const node = new AttackWall(inst as unknown as AttackWallInst);
    new BT(inst, node);
    return { inst, node, found, FindEntities };
  }

  it('stops and attacks the first targetable wall within 30 degrees of its facing, across the 180 wrap', () => {
    const behind = { position: new THREE.Vector3(-1, 0, 0) };
    // Rotation 170 against a wall at -170 degrees: anglediff is 20.
    const ahead = {
      position: new THREE.Vector3(Math.cos(Math.PI * (-170 / 180)), 0, -Math.sin(Math.PI * (-170 / 180))),
    };
    const { inst, node, found, FindEntities } = wallInst(170, [
      { position: new THREE.Vector3(1, 0, 0) },
      ahead,
      behind,
    ]);

    node.Visit();

    expect(FindEntities).toHaveBeenCalledWith(0, 0, 0, dstUnitsToWorld(1.5) + 0.5, ['wall'], undefined, undefined);
    expect(inst.components.locomotor.Stop).toHaveBeenCalledTimes(1);
    expect(inst.components.combat.TryAttack).toHaveBeenCalledWith(found[1]);
    expect(node.status).toBe(SUCCESS);
    expect(node.GetSleepTime()).toBeUndefined();
    expect(node.nextupdatetime).toBe(1);
  });

  it('fails without a wall in front, and fails and stops on a dead one', () => {
    const none = wallInst(0, [{ position: new THREE.Vector3(0, 0, 1) }]);
    none.node.Visit();
    expect(none.node.status).toBe(FAILED);
    expect(none.inst.components.combat.TryAttack).not.toHaveBeenCalled();

    const dead = wallInst(0, [{ position: new THREE.Vector3(1, 0, 0), dead: true }]);
    dead.node.Visit();
    expect(dead.node.status).toBe(FAILED);
    expect(dead.inst.components.locomotor.Stop).toHaveBeenCalledTimes(2);
    expect(dead.inst.components.combat.TryAttack).not.toHaveBeenCalled();
  });
});

describe('UseShield', () => {
  function shieldInst(stateTags: string[] = []) {
    const tags = new Set(stateTags);
    const inst = {
      ...eventInst(),
      sg: {
        stateName: 'idle',
        hasStateTag: (tag: string) => tags.has(tag),
        hasAnyStateTag: (...any: string[]) => any.some(tag => tags.has(tag)),
      },
      components: { health: { IsDead: () => false, takingfiredamage: false } },
      AnimState: { PlayAnimation: vi.fn(), PushAnimation: vi.fn() },
      brain: { ForceUpdate: vi.fn() },
      PushEvent: vi.fn(),
    };
    return { inst, tags };
  }

  it('shields past the damage threshold and emerges once the shield time passes without hits', () => {
    const { inst } = shieldInst();
    // spiderbrain: DAMAGE_UNTIL_SHIELD 50, SHIELD_TIME 3, no projectiles, hides when scared.
    const node = new UseShield(inst as unknown as UseShieldInst, 50, 3, false, true);
    new BT(inst, node);

    inst.emit('attacked', { attacker: {}, damage: 50 });
    node.Visit();
    expect(node.status).toBe(FAILED);
    node.Reset();

    inst.advance(1);
    inst.emit('attacked', { attacker: {}, damage: 1 });
    node.Visit();
    expect(inst.PushEvent).toHaveBeenCalledWith('entershield');
    expect(node.status).toBe(RUNNING);

    // A hit while in the shield state plays the shielded hit and restarts the emerge timer without adding damage.
    inst.sg.stateName = 'shield';
    inst.advance(2);
    inst.emit('attacked', { attacker: {}, damage: 100 });
    expect(inst.AnimState.PlayAnimation).toHaveBeenCalledWith('hit_shield');
    expect(inst.AnimState.PushAnimation).toHaveBeenCalledWith('hide_loop');
    inst.advance(3);
    node.Visit();
    expect(node.status).toBe(RUNNING);
    inst.advance(0.1);
    node.Visit();
    expect(inst.PushEvent).toHaveBeenLastCalledWith('exitshield');
    expect(node.status).toBe(SUCCESS);

    // The shielded hit did not count toward the next shield.
    node.Reset();
    inst.sg.stateName = 'idle';
    node.Visit();
    expect(node.status).toBe(FAILED);
  });

  it('stays shielded through fire and a scare, and yields to electrocution', () => {
    const { inst, tags } = shieldInst();
    const node = new UseShield(inst as unknown as UseShieldInst, 50, 3, false, true);
    new BT(inst, node);

    inst.emit('epicscare', { duration: 5 });
    node.Visit();
    expect(node.status).toBe(RUNNING);
    inst.advance(4.9);
    node.Visit();
    expect(node.status).toBe(RUNNING);

    inst.components.health.takingfiredamage = true;
    inst.emit('startfiredamage');
    inst.advance(10);
    node.Visit();
    expect(node.status).toBe(RUNNING);
    inst.components.health.takingfiredamage = false;
    inst.advance(3.1);
    node.Visit();
    expect(node.status).toBe(SUCCESS);

    inst.emit('startelectrocute');
    expect(inst.brain.ForceUpdate).toHaveBeenCalled();
    node.Reset();
    inst.emit('epicscare', { duration: 5 });
    tags.add('electrocute');
    node.Visit();
    expect(node.status).toBe(FAILED);
  });

  it('removes every listener when the node stops', () => {
    const { inst } = shieldInst();
    const node = new UseShield(inst as unknown as UseShieldInst, 50, 3, false, true);
    new BT(inst, node);
    expect(inst.listenerCount()).toBe(6);
    node.Stop();
    expect(inst.listenerCount()).toBe(0);
  });
});

describe('ChaseAndAttack distance_from_ocean_target', () => {
  function chase(targetPosition: THREE.Vector3, onValidGround: boolean) {
    const position = new THREE.Vector3();
    const target = {
      getPosition: () => targetPosition,
      getPhysicsRadius: () => 0,
      hasTag: () => false,
      IsOnValidGround: () => onValidGround,
      components: {},
    };
    const inst = {
      ...eventInst(),
      position,
      getPosition: () => position,
      getPhysicsRadius: () => 0,
      FacePoint: vi.fn(),
      sg: { hasStateTag: (tag: string) => tag === 'canrotate' },
      components: {
        combat: {
          target,
          ValidateTarget: vi.fn(),
          SetTarget: vi.fn(),
          BattleCry: vi.fn(),
          CalcAttackRangeSq: () => 4,
          TryAttack: () => false,
          GiveUp: vi.fn(),
        },
        locomotor: { Stop: vi.fn(), WantsToRun: () => false, GoToPoint: vi.fn() },
      },
    };
    const node = new ChaseAndAttack(inst as unknown as ChaseAndAttackInst, 60, 40, undefined, undefined, false, 5);
    new BT(inst, node);
    return { inst, node, target };
  }

  it('stops short of a target off valid ground but still faces and attacks the target itself', () => {
    const { inst, node } = chase(new THREE.Vector3(20, 0, 0), false);
    node.Visit();
    expect(node.status).toBe(RUNNING);
    expect(inst.components.locomotor.GoToPoint).toHaveBeenLastCalledWith(new THREE.Vector3(15, 0, 0), undefined, true);

    inst.position.set(15.5, 0, 0);
    node.Visit();
    expect(inst.components.locomotor.Stop).toHaveBeenCalled();
    expect(inst.FacePoint).toHaveBeenLastCalledWith(new THREE.Vector3(20, 0, 0));
  });

  it('chases straight to a target on valid ground', () => {
    const { inst, node } = chase(new THREE.Vector3(20, 0, 0), true);
    node.Visit();
    expect(inst.components.locomotor.GoToPoint).toHaveBeenLastCalledWith(new THREE.Vector3(20, 0, 0), undefined, true);
  });
});

describe('LoopNode', () => {
  it('repeats its children until maxreps passes, and a failed child ends the loop', () => {
    const clock = eventInst();
    let actions = 0;
    const loop = new LoopNode(
      [
        new WaitNode(1),
        new ActionNode(() => {
          actions++;
        }),
      ],
      2,
    );
    new BT(clock, loop);

    loop.Visit();
    expect(loop.status).toBe(RUNNING);
    clock.advance(1);
    loop.Visit();
    // First pass done: the children reset and the next wait starts on the following visit.
    expect(actions).toBe(1);
    expect(loop.rep).toBe(1);
    expect(loop.children![0].status).toBe(READY);
    loop.Visit();
    expect(loop.status).toBe(RUNNING);
    clock.advance(1);
    loop.Visit();
    expect(actions).toBe(2);
    expect(loop.status).toBe(SUCCESS);

    loop.Reset();
    expect(loop.rep).toBe(0);
    expect(loop.status).toBe(READY);

    const failing = new LoopNode([new ConditionNode(() => false, 'never')]);
    new BT(clock, failing);
    failing.Visit();
    expect(failing.status).toBe(FAILED);
  });
});

describe('Wander without a home', () => {
  it('never leashes, as the spider queen builds it', () => {
    const position = new THREE.Vector3();
    const inst = {
      ...eventInst(),
      getPosition: () => position,
      world: { isAboveGroundAtPoint: () => true },
      components: {
        locomotor: {
          Stop: vi.fn(),
          GoToPoint: vi.fn(),
          WantsToMoveForward: () => true,
          CanPathfindOnWater: () => false,
        },
      },
    };
    const node = new Wander(inst as unknown as BrainInst);
    new BT(inst, node);
    node.Visit();
    expect(node.IsFarFromHome()).toBe(false);
    inst.advance(1.1);
    node.Visit();
    expect(inst.components.locomotor.GoToPoint).toHaveBeenCalledTimes(1);
  });
});
