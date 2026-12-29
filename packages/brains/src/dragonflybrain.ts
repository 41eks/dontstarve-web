import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { ActionNode, BT, LoopNode, ParallelNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { Leash } from '../../behaviours/src/leash';
import { luaFunction } from '../../componets/src/luaTrace';
import type { DragonflyInstance as Inst } from '../../prefab/src/dragonfly';
import { DRAGONFLY_CONFIG as CONFIG } from '../../prefab/src/generated/dragonfly.schema';
import { Brain } from './brain';
import { TheSim } from '../../prefab/src/TheSim';

const RESET_DIST = dstUnitsToWorld(CONFIG.tuning.DRAGONFLY_RESET_DIST);

// Lua 10-12
const HomePoint = luaFunction('HomePoint', (inst: Inst): Vector3 | undefined => {
  const spawnpoint = inst.components.knownlocations.GetLocation('spawnpoint');
  return spawnpoint && new Vector3(spawnpoint.x, spawnpoint.y, spawnpoint.z);
});

// Lua 14-29
const ShouldResetFight = luaFunction('ShouldResetFight', (self: DragonflyBrain): boolean => {
  const { inst } = self;
  if (!inst.reset) {
    const position = inst.getPosition();
    const spawnpoint = HomePoint(inst)!;
    if (position.distanceToSquared(spawnpoint) >= RESET_DIST * RESET_DIST || inst.isSurroundedByWater(position, 4)) {
      inst.reset = true;
      inst.Reset(inst);
    } else {
      self.resetting = undefined;
    }
  }
  inst.sg.mem.flyover = inst.reset;
  return inst.reset === true;
});

// Lua 31-38
const ShouldRetryReset = luaFunction('ShouldRetryReset', (self: DragonflyBrain): boolean => {
  if (self.resetting) {
    const action = self.inst.GetBufferedAction();
    return action === undefined || action.action !== 'GOHOME';
  }
  self.resetting = true;
  return false;
});

// Lua 40-42
const GoHome = luaFunction('GoHome', (inst: Inst) => CreateBufferedAction(inst, undefined, 'GOHOME'));

// Lua 44-56
const LAVA_TAGS = ['lava'];
const ShouldSpawnFn = luaFunction('ShouldSpawnFn', (self: DragonflyBrain): boolean => {
  const { inst } = self;
  if (inst.components.rampingspawner.GetCurrentWave() <= 0) {
    self._spawnpos = undefined;
  } else if (self._spawnpos === undefined) {
    const pos = HomePoint(inst)!;
    const lavae_ponds = TheSim.FindEntities(pos.x, pos.y, pos.z, RESET_DIST, LAVA_TAGS);
    const target = lavae_ponds.length > 0 ? lavae_ponds[Math.floor(inst.random() * lavae_ponds.length)] : inst;
    self._spawnpos = target.getPosition().clone();
  }
  inst.sg.mem.flyover = self._spawnpos !== undefined;
  return inst.sg.mem.flyover;
});

/** brains/dragonflybrain.lua. */
export class DragonflyBrain extends Brain<Inst> {
  resetting?: boolean;
  /** The lava pond, or its own place, where it spits out the next lavae. */
  _spawnpos?: Vector3;

  /** Lua 58-61. */
  OnSpawnLavae(): void {
    this._spawnpos = undefined;
    this.inst.components.rampingspawner.SpawnEntity();
  }

  /** Lua 63-98. */
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        WhileNode(
          () => ShouldResetFight(this),
          'Reset Fight',
          new PriorityNode(
            [
              WhileNode(() => ShouldRetryReset(this), 'Retry Reset', new ActionNode(() => {})),
              new DoAction(inst, () => GoHome(inst)),
            ],
            0.25,
          ),
        ),
        WhileNode(
          () => ShouldSpawnFn(this),
          'Spawn Lavae',
          new ParallelNode([
            new PriorityNode(
              [
                new Leash(inst, () => this._spawnpos, dstUnitsToWorld(5), dstUnitsToWorld(5)),
                new ActionNode(() => inst.PushEvent('spawnlavae')),
              ],
              0.25,
            ),
            new LoopNode([
              new ActionNode(() => {
                if (inst.sg.hasStateTag('busy') && !inst.sg.hasStateTag('hit')) {
                  inst.components.stuckdetection.Reset();
                } else if (inst.components.stuckdetection.IsStuck() && !inst.components.combat.InCooldown()) {
                  inst.components.combat.TryAttack();
                }
              }),
            ]),
          ]),
        ),
        new ChaseAndAttack(inst),
        new Leash(inst, () => HomePoint(inst), dstUnitsToWorld(20), dstUnitsToWorld(10)),
      ],
      0.25,
    );
    this.bt = new BT(inst, root);
  }

  /** Lua 100-102. */
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('spawnpoint', this.inst.getPosition(), true);
  }
}
