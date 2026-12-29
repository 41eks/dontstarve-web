import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import type { CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeInstance } from '../../prefab/src/bee';
import { BEE_CONFIG as CONFIG } from '../../prefab/src/generated/bee.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/**
 * brains/beecommon.lua: the shared go-home action and attack handlers of the bee brains. Its unused constants
 * (RUN_AWAY_DIST, SEE_FLOWER_DIST, SEE_TARGET_DIST, MAX_CHASE_DIST, MAX_CHASE_TIME, Lua 1-6) are not read by any bee.
 */

// Lua 7-10
export const { MAX_WANDER_DIST, SHARE_TARGET_DIST, MAX_TARGET_SHARES } = CONFIG.brains.common;

/** A hive as the bee reads it through homeseeker.home: its childspawner and burnable. */
type BeeHome = PrefabInstance & {
  readonly components: PrefabInstance['components'] & {
    childspawner?: { childreninside: number; ReleaseAllChildren(target?: unknown, prefab?: string): unknown };
    burnable?: { IsBurning(): boolean };
  };
};
const homeOf = (inst: { components: { homeseeker?: { home?: PrefabInstance } } }): BeeHome | undefined =>
  inst.components.homeseeker?.home as BeeHome | undefined;

/** The "attacked" data: its attacker. */
type AttackedData = { readonly attacker?: CombatInst } | undefined;

// Lua 12-34
export const OnAttacked = luaFunction('beecommon.OnAttacked', (inst: BeeInstance, data: AttackedData): void => {
  const attacker = data && data.attacker;
  inst.components.combat.SetTarget(attacker);
  let targetshares = MAX_TARGET_SHARES;
  if (inst.components.combat.HasTarget()) {
    if (inst.components.homeseeker && inst.components.homeseeker.home) {
      const home = homeOf(inst);
      if (home && home.components.childspawner) {
        targetshares = targetshares - home.components.childspawner.childreninside;
        home.components.childspawner.ReleaseAllChildren(attacker, 'killerbee');
      }
    }
  }
  const iscompanion = inst.hasTag('companion');
  inst.components.combat.ShareTarget(
    attacker,
    dstUnitsToWorld(SHARE_TARGET_DIST),
    dude => {
      const other = dude as unknown as BeeInstance;
      if (inst.components.homeseeker && other.components.homeseeker) {
        //don't bring bees from other hives
        if (other.components.homeseeker.home && other.components.homeseeker.home !== inst.components.homeseeker.home) {
          return false;
        }
      }
      return (
        other.hasTag('bee') &&
        iscompanion === other.hasTag('companion') &&
        !(other.inlimbo || other.components.health.IsDead() || other.hasTag('epic'))
      );
    },
    targetshares,
  );
});

// Lua 36-39
export const OnWorked = luaFunction('beecommon.OnWorked', (inst: BeeInstance, data: { worker: CombatInst }): void => {
  //print("OnWorked")
  OnAttacked(inst, { attacker: data.worker });
});

// Lua 41-50
export const GoHomeAction = luaFunction('beecommon.GoHomeAction', (inst: BeeInstance) => {
  const homeseeker = inst.components.homeseeker;
  const home = homeseeker && homeOf(inst);
  if (
    homeseeker &&
    home &&
    home.isValid() &&
    home.components.childspawner &&
    (!home.components.burnable || !home.components.burnable.IsBurning())
  ) {
    return CreateBufferedAction(inst, home, 'GOHOME');
  }
  return undefined;
});
