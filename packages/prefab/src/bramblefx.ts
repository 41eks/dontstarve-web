import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Combat, CombatActor, CombatInst } from '../../componets/src/combat';
import type { SpDamage } from '../../componets/src/spdamageutil';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { animationFrameRates, animationLengths } from './animationTimings';
import { addComponent } from './components';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { TheSim } from './TheSim';

/** prefabs/bramblefx.lua: a ring of thorns that grows from where it spawns and hits each target it reaches once. */
export type BrambleFxId = 'bramblefx_armor' | 'bramblefx_armor_upgrade' | 'bramblefx_trap';

// Lua 1-4: one archive holds the bank and the build.
const ARCHIVE = 'bramblefx.zip';

// tuning.lua 4579-4585
/** TUNING.ARMORBRAMBLE_DMG = wilson_attack / 1.5. */
export const ARMORBRAMBLE_DMG = 34 / 1.5;
const ARMORBRAMBLE_DMG_PLANAR_UPGRADE = 5;
const TRAP_BRAMBLE_DAMAGE = 40;

/** Lua 6-7, in DST units. DSV uses 4 but ignores physics radius. */
const MAXRANGE = 3;
// Lua 8-10
const NO_TAGS_NO_PLAYERS = [
  'bramble_resistant',
  'INLIMBO',
  'notarget',
  'noattack',
  'flight',
  'invisible',
  'wall',
  'player',
  'companion',
];
const NO_TAGS = ['bramble_resistant', 'INLIMBO', 'notarget', 'noattack', 'flight', 'invisible', 'wall', 'playerghost'];
const COMBAT_TARGET_TAGS = ['_combat'];

/** TheNet:GetPVPEnabled(): false, as the world has one player. */
const GetPVPEnabled = (): boolean => false;

/** What a thorn reads of a target or of its owner. */
type Fighter = PrefabInstance & { readonly components: { readonly combat?: Combat } };

export class BrambleFxInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { updatelooper: UpdateLooper };
  /** inst:SetPrefabNameOverride("bramblefx"): the name a death is told with. */
  readonly nameoverride = 'bramblefx';
  damage = 0;
  spdmg?: SpDamage;
  /** In DST units. */
  range = 0.75;
  readonly ignore = new Set<PrefabInstance>();
  canhitplayers = true;
  owner?: PrefabInstance;
  SetFXOwner!: (owner: PrefabInstance) => void;
}

/** Lua 12-62. */
function OnUpdateThorns(inst: BrambleFxInstance): void {
  // Lua 13
  inst.range = inst.range + 0.75;

  // Lua 15
  const position = inst.getPosition();
  const { x, y, z } = position;
  // Lua 16
  for (const v of TheSim.FindEntities(
    x,
    y,
    z,
    dstUnitsToWorld(inst.range + 3),
    COMBAT_TARGET_TAGS,
    inst.canhitplayers ? NO_TAGS : NO_TAGS_NO_PLAYERS,
  ) as Fighter[]) {
    const { combat, follower, inventory } = v.components;
    // Lua 17-22
    if (
      !inst.ignore.has(v) &&
      v.isValid() &&
      v.IsVisible() &&
      combat !== undefined &&
      !(inventory !== undefined && inventory.EquipHasTag('bramble_resistant'))
    ) {
      // Lua 23
      const range = dstUnitsToWorld(inst.range) + v.getPhysicsRadius(0);
      // Lua 24
      if (v.GetDistanceSqToPoint(position) < range * range) {
        // Lua 25-27
        if (inst.owner !== undefined && !inst.owner.isValid()) {
          inst.owner = undefined;
        }
        // Lua 28
        if (inst.owner !== undefined) {
          const owner = inst.owner as Fighter;
          // Lua 29-31
          if (
            owner.components.combat !== undefined &&
            owner.components.combat.CanTarget(v as CombatInst) &&
            !owner.components.combat.IsAlly(v as CombatInst)
          ) {
            // Lua 33
            inst.ignore.add(v);
            // Lua 34: a follower of the owner is hit by the thorns, not by its leader.
            const attacker = follower !== undefined && follower.GetLeader() === inst.owner ? inst : inst.owner;
            combat.GetAttacked(attacker as CombatActor, inst.damage, undefined, undefined, inst.spdmg);
          }
          // Lua 38
        } else if (combat.CanBeAttacked()) {
          // Lua 40: without an owner, as a bramble trap's.
          let isally = false;
          // Lua 41
          if (!inst.canhitplayers) {
            // Lua 43
            const leader = follower?.GetLeader() as PrefabInstance | undefined;
            // Lua 44-47
            isally = leader !== undefined && leader.hasTag('player') && !combat.target?.hasTag('player');
          }
          // Lua 49
          if (!isally) {
            // Lua 50
            inst.ignore.add(v);
            // Lua 51
            combat.GetAttacked(inst as CombatActor, inst.damage, undefined, undefined, inst.spdmg);
          }
        }
      }
    }
  }

  // Lua 59-61
  if (inst.range >= MAXRANGE) {
    inst.components.updatelooper.RemoveOnUpdateFn(OnUpdateThorns);
  }
}

/** Lua 64-69. */
function SetFXOwner(inst: BrambleFxInstance, owner: PrefabInstance): void {
  // Lua 65
  inst.copyPosition(owner.getPosition());
  // Lua 66
  inst.owner = owner;
  // Lua 67
  inst.canhitplayers = !owner.hasTag('player') || GetPVPEnabled();
  // Lua 68
  inst.ignore.add(owner);
}

/** Lua 71-121. SetBank / SetBuild (Lua 91-92) are the definition's assets. */
function MakeFX(
  name: BrambleFxId,
  anim: 'idle' | 'trap',
  damage: number,
  planardamage?: number,
): PrefabEntityDefinition<BrambleFxInstance> {
  // Lua 72-118
  const fn = (): BrambleFxInstance => {
    // Lua 73
    const inst = new BrambleFxInstance(name, new SpriteState({ name: anim, billboard: true }));
    // Lua 79-81: the upgraded thorns'.
    if (planardamage) {
      inst.sprite.setAnimState(inst.AnimState.json);
      inst.AnimState.SetBloomEffectHandle();
    }
    // Lua 83-87
    inst.addTag('FX');
    inst.addTag('thorny');
    if (name === 'bramblefx_trap') {
      inst.addTag('trapdamage');
    }
    // Lua 89
    inst.SetFourFaced();
    // Lua 93, with the clock that pushes animover.
    const playback = new AnimPlayback(
      animationLengths(ARCHIVE),
      event => inst.PushEvent(event),
      animationFrameRates(ARCHIVE),
    );
    inst.AnimState.BindPlayback(playback);
    inst.onRemove(() => playback.dispose());
    inst.AnimState.PlayAnimation(anim);

    // Lua 103-104
    addComponent(inst, 'updatelooper', UpdateLooper);
    inst.components.updatelooper.AddOnUpdateFn(OnUpdateThorns);
    // Lua 106-107
    inst.ListenForEvent('animover', () => inst.remove());
    inst.persists = false;
    // Lua 108-109
    inst.damage = damage;
    inst.spdmg = planardamage === undefined ? undefined : { planar: planardamage };
    // Lua 110-115: range, ignore and canhitplayers are the fields' initial values.
    inst.SetFXOwner = owner => SetFXOwner(inst, owner);
    // Lua 117
    return inst;
  };
  // Lua 120
  return {
    fn,
    assets: { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'bramblefx' },
    targetable: false,
    loadsWithDependents: true,
  };
}

/** Lua 123-125. */
export function brambleFxPrefabs(): Record<BrambleFxId, PrefabEntityDefinition<BrambleFxInstance>> {
  return {
    bramblefx_armor: MakeFX('bramblefx_armor', 'idle', ARMORBRAMBLE_DMG),
    bramblefx_armor_upgrade: MakeFX(
      'bramblefx_armor_upgrade',
      'idle',
      ARMORBRAMBLE_DMG,
      ARMORBRAMBLE_DMG_PLANAR_UPGRADE,
    ),
    bramblefx_trap: MakeFX('bramblefx_trap', 'trap', TRAP_BRAMBLE_DAMAGE),
  };
}

/** Only an armor or a trap spawns them, and no save holds them. */
export const brambleFxRegistration = {
  create: brambleFxPrefabs,
  families: { brambleFx: definePrefabIds([]) },
};
