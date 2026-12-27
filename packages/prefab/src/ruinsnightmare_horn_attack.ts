import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { DEGREES } from '../../behaviours/src/simutil';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Combat, CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { PlanarEntity } from '../../componets/src/planarentity';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { addComponent } from './components';
import { RUINSNIGHTMARE_CONFIG } from './generated/ruinsnightmare.schema';
import { RUINSNIGHTMARE_HORN_ATTACK_CONFIG as CONFIG } from './generated/ruinsnightmare_horn_attack.schema';
import type * as Lua from './generated/ruinsnightmare_horn_attack.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, RemovePhysicsColliders } from './standardcomponents';

/** prefabs/ruinsnightmare_horn_attack.lua: the two horns a hit ruinsnightmare sends at its attacker. */
export const RUINSNIGHTMARE_HORN_ATTACK_ID = CONFIG.prefab;

/** The ruinsnightmare whose combat the horns deal their damage with. */
export type HornAttackOwner = PrefabInstance & {
  readonly components: { readonly combat: Combat; readonly planarentity?: PlanarEntity };
};

export class RuinsNightmareHornAttackInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { updatelooper: UpdateLooper };
  declare readonly SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover removes the collision. */
  animstate!: AnimPlayback;
  /** World units per second. */
  _initial_speed = 0;
  _final_speed = 0;
  /** What was hit already. */
  targets = new Set<object>();
  collision_x?: number;
  collision_z?: number;
  owner?: HornAttackOwner;
  _pair?: RuinsNightmareHornAttackInstance;
  SetUp!: Lua.SetUp;
  _OnUpdateFn!: Lua.OnUpdate;

  // conventions-allow instance-method: Transform:SetRotation drives the source's eight facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, '8-travel');
  }
}

// Lua 15-16
const AOE_DAMAGE_TARGET_MUST_TAGS = ['_combat', 'player'];
const AOE_DAMAGE_TARGET_CANT_TAGS = ['INLIMBO', 'notarget', 'noattack', 'flight', 'invisible', 'playerghost'];

// Lua 18-32
const { constants } = CONFIG;
const AOE_DAMAGE_RADIUS = dstUnitsToWorld(constants.AOE_DAMAGE_RADIUS);
const AOE_DAMAGE_RADIUS_PADDING = dstUnitsToWorld(constants.AOE_DAMAGE_RADIUS_PADDING);
const DAMAGE_OFFSET_DIST = dstUnitsToWorld(constants.DAMAGE_OFFSET_DIST);
/** The source's constant is a squared distance in DST units. */
const COLLIDE_POINT_DIST_SQ = constants.COLLIDE_POINT_DIST_SQ * dstUnitsToWorld(1) ** 2;
const INITIAL_SPEED = dstUnitsToWorld(constants.INITIAL_SPEED);
const FINAL_SPEED = dstUnitsToWorld(constants.FINAL_SPEED);
// Lua 26-27, sums that the profile does not record.
const INITIAL_SPEED_RIFTS = INITIAL_SPEED + dstUnitsToWorld(1.5);
const FINAL_SPEED_RIFTS = FINAL_SPEED + dstUnitsToWorld(1.5);
const { FINAL_SPEED_TIME, OWNER_REAPPEAR_TIME } = constants;
const INITIAL_DIST_FROM_TARGET = dstUnitsToWorld(constants.INITIAL_DIST_FROM_TARGET);

/** easing.lua inCubic(t, b, c, d). */
const inCubic = (t: number, b: number, c: number, d: number): number => c * (t / d) ** 3 + b;

/** Lua 37-53. */
const TurnIntoCollisionFx: Lua.TurnIntoCollisionFx = luaFunction(
  'TurnIntoCollisionFx',
  (inst: RuinsNightmareHornAttackInstance): void => {
    inst.setPosition(inst.collision_x!, 0, inst.collision_z!);
    inst.physics.Teleport();

    inst.AnimState.PlayAnimation(CONFIG.clips.horn_atk_pst.name);
    // AnimState:SetFinalOffset(1)
    inst.sprite.setDepthOffset(true);

    inst.SoundEmitter.PlaySound('dontstarve/sanity/creature3/horn_collide');

    inst.components.updatelooper.RemoveOnUpdateFn(inst._OnUpdateFn);

    inst.physics.SetMotorVelOverride(0, 0, 0);

    inst.addTag('FX');

    inst.ListenForEvent('animover', () => inst.remove());
    inst.ListenForEvent('entitysleep', () => inst.remove());
  },
);

/** Lua 55-123. */
const OnUpdate: Lua.OnUpdate = luaFunction('OnUpdate', (inst: RuinsNightmareHornAttackInstance): void => {
  const position = inst.getPosition().clone();
  const { owner } = inst;

  if (inst.collision_x !== undefined && inst.collision_z !== undefined) {
    if ((position.x - inst.collision_x) ** 2 + (position.z - inst.collision_z) ** 2 < COLLIDE_POINT_DIST_SQ) {
      if (owner !== undefined) {
        owner.DoTaskInTime(OWNER_REAPPEAR_TIME, owner => owner.PushEvent('reappear'));
      }

      TurnIntoCollisionFx(inst);

      if (inst._pair !== undefined) {
        inst._pair.remove();
      }

      return;
    }
  }

  const speed = Math.min(
    inCubic(inst.GetTimeAlive(), inst._initial_speed, inst._final_speed - inst._initial_speed, FINAL_SPEED_TIME),
    inst._final_speed,
  );

  inst.physics.SetMotorVelOverride(speed, 0, 0);

  const combat = owner?.components.combat;

  if (owner === undefined || combat === undefined) {
    return;
  }

  combat.ignorehitrange = true;

  // Lua 86-93: DAMAGE_OFFSET_DIST ~= 0
  const theta = inst.transform.rotation * DEGREES;
  position.x += DAMAGE_OFFSET_DIST * Math.cos(theta);
  position.z -= DAMAGE_OFFSET_DIST * Math.sin(theta);

  for (const v of inst.TheSim.FindEntities(
    position,
    AOE_DAMAGE_RADIUS + AOE_DAMAGE_RADIUS_PADDING,
    AOE_DAMAGE_TARGET_MUST_TAGS,
    AOE_DAMAGE_TARGET_CANT_TAGS,
  )) {
    if (
      v !== inst &&
      !inst.targets.has(v) &&
      v.isValid() &&
      !v.inlimbo &&
      !(v.components.health !== undefined && v.components.health.IsDead())
    ) {
      const range = AOE_DAMAGE_RADIUS + v.getPhysicsRadius(0);

      if (v.GetDistanceSqToPoint(position) < range * range && combat.CanTarget(v as CombatInst)) {
        if (owner.components.planarentity !== undefined) {
          // Not ported (Lua 105-107): no rider is ported, so no target has a mount.
          //   if v.components.rider and v.components.rider.mount then
          //     inst.targets[v.components.rider.mount] = true
          //   end
          combat.DoAttack(v as CombatInst);
          v.PushEvent('knockback', {
            knocker: inst,
            radius: AOE_DAMAGE_RADIUS,
            strengthmult: 0.6,
            forcelanded: true,
          });
        } else {
          combat.DoAttack(v as CombatInst);
        }

        inst.targets.add(v);
      }
    }
  }

  combat.ignorehitrange = false;
});

/** Lua 127-158. */
const SetUp: Lua.SetUp = luaFunction(
  'SetUp',
  (
    inst: RuinsNightmareHornAttackInstance,
    owner: HornAttackOwner,
    target: CombatInst,
    other: RuinsNightmareHornAttackInstance | undefined,
  ): void => {
    const { x, z } = target.getPosition();

    // math.random(8) is a whole number from 1 to 8.
    const theta =
      other === undefined ? 45 * (Math.floor(Math.random() * 8) + 1) * DEGREES : other.transform.rotation * DEGREES;

    inst.setPosition(x + INITIAL_DIST_FROM_TARGET * Math.cos(theta), 0, z - INITIAL_DIST_FROM_TARGET * Math.sin(theta));
    // Transform:SetPosition takes the body along.
    inst.physics.Teleport();

    inst.FacePoint(x, 0, z);

    inst.collision_x = x;
    inst.collision_z = z;

    inst.owner = owner;

    if (other !== undefined) {
      inst._pair = other;
      other._pair = inst;
    }

    inst.components.updatelooper.AddOnUpdateFn(inst._OnUpdateFn);

    inst.SoundEmitter.PlaySound('dontstarve/sanity/creature3/horn_slice');

    if (owner.components.planarentity !== undefined) {
      const { rift } = RUINSNIGHTMARE_CONFIG;
      inst.sprite.setSymbolHidden('red', false);
      inst.sprite.setLightOverride(rift.lightOverride);
      inst.AnimState.SetMultColour(...rift.multColour);

      inst._initial_speed = INITIAL_SPEED_RIFTS;
      inst._final_speed = FINAL_SPEED_RIFTS;
    }
  },
);

/** Lua 160-204. SetBank / SetBuild are the definition's assets, MakeCharacterPhysics its physics. */
const fn: Lua.fn = luaFunction('fn', (): RuinsNightmareHornAttackInstance => {
  const { horn_atk_pre, horn_atk } = CONFIG.clips;
  const inst = new RuinsNightmareHornAttackInstance(
    RUINSNIGHTMARE_HORN_ATTACK_ID,
    new SpriteState({ name: horn_atk_pre.name, billboard: true }),
  );
  inst.AddSoundEmitter();

  // Transform:SetEightFaced
  inst.setRotation(0);

  inst.physics.SetMotorVelOverride(INITIAL_SPEED, 0, 0);

  inst.animstate = new AnimPlayback(new Map(Object.entries(CONFIG.clipSeconds)), name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(horn_atk_pre.name);
  // PushAnimation(name) loops unless it is told not to.
  inst.AnimState.PushAnimation(horn_atk.name, true);

  inst.AnimState.SetMultColour(...CONFIG.multColour);
  inst.sprite.setSymbolHidden('red', true);

  inst._initial_speed = INITIAL_SPEED;
  inst._final_speed = FINAL_SPEED;

  inst.targets = new Set();

  inst.SetUp = SetUp;
  inst._OnUpdateFn = OnUpdate;

  addComponent(inst, 'updatelooper', UpdateLooper);

  inst.persists = false;

  return inst;
});

/** The Prefab ruinsnightmare_horn_attack.lua returns at Lua 206. */
export function ruinsNightmareHornAttackPrefabs(): Record<
  typeof RUINSNIGHTMARE_HORN_ATTACK_ID,
  PrefabEntityDefinition<RuinsNightmareHornAttackInstance>
> {
  return {
    [RUINSNIGHTMARE_HORN_ATTACK_ID]: {
      fn,
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive],
        bank: CONFIG.bank,
        pointFiltering: true,
      },
      // Each horn draws with its own colour and opacity.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      physics: {
        make: (inst, radius) => {
          MakeCharacterPhysics(inst, 10, radius);
          RemovePhysicsColliders(inst);
        },
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      targetable: false,
    },
  };
}

/** A transient attack: no save holds it, and c_spawn has no owner to SetUp it with. */
export const ruinsNightmareHornAttackRegistration = {
  create: ruinsNightmareHornAttackPrefabs,
  families: { ruinsNightmareHornAttacks: definePrefabIds([]) },
};
