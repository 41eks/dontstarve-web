import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { BeeGuardBrain } from '../../brains/src/beeguardbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { StuckDetection } from '../../componets/src/dragonflySignatures';
import { EntityTracker } from '../../componets/src/entitytracker';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { Sleeper } from '../../componets/src/sleeper';
import { BeeGuardStateGraph, type BeeGuardStateGraph as BeeGuardGraph } from '../../stategraphs/src/SGbeeguard';
import { FRAMES } from '../../stategraphs/src/stategraph';
import type { BeeQueenInstance, BeeQueenWorld } from './beequeen';
import { addComponent } from './components';
import { BEEGUARD_CONFIG as CONFIG } from './generated/beeguard.schema';
import type * as Lua from './generated/beeguard.schema';
import { PrefabInstance, prefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeFlyingCharacterPhysics,
  MakeHauntablePanic,
  MakeSmallBurnableCharacter,
  MakeSmallFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';

/**
 * prefabs/beeguard.lua, as the bee queen commands it. Not ported: the friendly bees of book_bees, which nothing here
 * spawns: AddFriendListener, RemoveFriendListener, IsFriendly, MakeFriendly and MakeHostile (Lua 59-103), RetargetFn's
 * friendly branch (Lua 153-191), OnSave and OnLoad's friendid (Lua 296-304), AddToArmy's player branch (Lua 307-319),
 * TryToFindQueen, Flee and StartFindingPlayerQueenTasks (Lua 325-373), CheckBeeQueen and OnNewTarget (Lua 513-533); so
 * IsFriendly() is false throughout.
 */
export const BEEGUARD_ID = CONFIG.prefab;

const { tuning: TUNING } = CONFIG;
const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
const DASH_SPEED = dstUnitsToWorld(TUNING.BEEGUARD_DASH_SPEED);
const WALK_SPEED = dstUnitsToWorld(TUNING.BEEGUARD_SPEED);

/** Lua 1-6, and frozen.zip for the frozen states' swap_frozen symbol. */
export const BEEGUARD_ART = {
  animationArchive: CONFIG.archives[0],
  buildArchives: [`${CONFIG.build}.zip`, `${CONFIG.puffyBuild}.zip`, 'frozen.zip'],
  bank: CONFIG.bank,
};

// Lua 24-40
const normalsounds = {
  attack: 'dontstarve/bee/killerbee_attack',
  buzz: 'dontstarve/bee/bee_fly_LP',
  hit: 'dontstarve/creatures/together/bee_queen/beeguard/hurt',
  death: 'dontstarve/creatures/together/bee_queen/beeguard/death',
} as const;
const poofysounds = { ...normalsounds, buzz: 'dontstarve/bee/killerbee_fly_LP' } as const;

/** beeguard.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class BeeGuardInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    combat: Combat;
    entitytracker: EntityTracker<PrefabInstance>;
    freezable: Freezable;
    health: Health;
    inspectable: Inspectable;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    sleeper: Sleeper;
    stuckdetection: StuckDetection;
  };
  declare sg: BeeGuardGraph;
  declare brain: BeeGuardBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: import('./dynamicShadow').DynamicShadow;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  beeWorld!: BeeQueenWorld;
  erosion!: ErodeAway;
  buzzing = false;
  sounds: typeof normalsounds | typeof poofysounds = normalsounds;
  hit_recovery: number = CONFIG.hitRecovery;
  _sleeptask?: EntityTask;
  _focustarget?: PrefabInstance;
  EnableBuzz!: Lua.EnableBuzz;
  GetQueen!: Lua.GetQueen;
  AddToArmy!: Lua.AddToArmy;
  OnSpawnedGuard!: Lua.OnSpawnedGuard;
  FocusTarget!: Lua.FocusTarget;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; deathloothandler is not ported.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with six facings (Lua 548).
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 42-55
const EnableBuzz: Lua.EnableBuzz = luaFunction('EnableBuzz', (inst: BeeGuardInstance, enable): void => {
  if (enable) {
    if (!inst.buzzing) {
      inst.buzzing = true;
      if (!inst.IsAsleep()) {
        inst.SoundEmitter.PlaySound(inst.sounds.buzz, 'buzz');
      }
    }
  } else if (inst.buzzing) {
    inst.buzzing = false;
    inst.SoundEmitter.KillSound('buzz');
  }
});

// Lua 105-114
const OnEntityWake: Lua.OnEntityWake = luaFunction('OnEntityWake', (inst: BeeGuardInstance): void => {
  if (inst._sleeptask !== undefined) {
    inst._sleeptask.Cancel();
    inst._sleeptask = undefined;
  }

  if (inst.buzzing) {
    inst.SoundEmitter.PlaySound(inst.sounds.buzz, 'buzz');
  }
});

// Lua 116-127
const OnEntitySleep: Lua.OnEntitySleep = luaFunction('OnEntitySleep', (inst: BeeGuardInstance): void => {
  if (inst._sleeptask !== undefined) {
    inst._sleeptask.Cancel();
    inst._sleeptask = undefined;
  }

  inst._sleeptask = !inst.components.health.IsDead() ? inst.DoTaskInTime(10, () => inst.remove()) : undefined;

  inst.SoundEmitter.KillSound('buzz');
});

// Lua 131-141
const CheckFocusTarget: Lua.CheckFocusTarget = luaFunction(
  'CheckFocusTarget',
  (inst: BeeGuardInstance): PrefabInstance | undefined => {
    const target = inst._focustarget;
    if (
      target !== undefined &&
      (!target.isValid() ||
        (target.components as { health?: { IsDead(): boolean } }).health?.IsDead() ||
        target.hasTag('playerghost'))
    ) {
      inst._focustarget = undefined;
      inst.removeTag('notaunt');
    }
    return inst._focustarget;
  },
);

const BEE_STUCK_MUST = ['_combat'];

// Lua 151-218. Not ported (Lua 153-191): the friendly branch.
const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst: BeeGuardInstance) => {
  const focustarget = CheckFocusTarget(inst);
  if (focustarget !== undefined) {
    return [focustarget, !inst.components.combat.TargetIs(focustarget)] as [CombatInst, boolean];
  }

  if (inst.components.combat.HasTarget() && inst.components.stuckdetection.IsStuck()) {
    const queen = inst.GetQueen(inst);
    if (queen !== undefined) {
      const { commander } = queen.components;
      for (const v of inst.TheSim.FindEntities(
        inst.getPosition(),
        dstUnitsToWorld(TUNING.BEEGUARD_ATTACK_RANGE + 3),
        BEE_STUCK_MUST,
      )) {
        if ((v as unknown) !== inst) {
          const target: unknown = (v as unknown as CombatInst).components.combat!.target;
          if (target === queen || (commander !== undefined && commander.IsSoldier(target))) {
            return [v as unknown as CombatInst, true] as [CombatInst, boolean];
          }
        }
      }
    }
  }

  const player = prefabInstance<PrefabInstance>(inst.worldServices?.player);
  return player !== undefined && player.GetDistanceSqToInst(inst) < dstUnitsToWorld(15) ** 2 ? player : undefined;
});

// Lua 220-226
const KeepTargetFn: Lua.KeepTargetFn = luaFunction('KeepTargetFn', (inst: BeeGuardInstance, target): boolean => {
  const focustarget = CheckFocusTarget(inst);
  return (
    (focustarget !== undefined && inst.components.combat.TargetIs(focustarget)) ||
    (inst.components.combat.CanTarget(target) && inst.IsNear(target as PrefabInstance, dstUnitsToWorld(40)))
  );
});

// Lua 228-230
const bonus_damage_via_allergy: Lua.bonus_damage_via_allergy = luaFunction(
  'bonus_damage_via_allergy',
  (_inst: BeeGuardInstance, target): number => (target.hasTag('allergictobees') ? TUNING.BEE_ALLERGY_EXTRADAMAGE : 0),
);

// Lua 232-234
const CanShareTarget: Lua.CanShareTarget = luaFunction(
  'CanShareTarget',
  (dude: CombatInst): boolean =>
    dude.hasTag('bee') && !(dude.inlimbo || dude.components.health!.IsDead() || dude.hasTag('epic')),
);

// Lua 236-238. Not ported: _friendref, the player a friendly bee follows.
const GetQueen: Lua.GetQueen = luaFunction(
  'GetQueen',
  (inst: BeeGuardInstance): BeeQueenInstance | undefined =>
    inst.components.entitytracker.GetEntity('queen') as BeeQueenInstance | undefined,
);

// Lua 240-248
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: BeeGuardInstance, data): void => {
  const commander: unknown = inst.GetQueen(inst);
  if (data.attacker === commander) {
    return;
  }

  inst.components.combat.SetTarget(CheckFocusTarget(inst) ?? data.attacker);
  inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(20), CanShareTarget, 6);
});

/** constants.lua PLAYERSTUNLOCK. */
const PLAYERSTUNLOCK_ALWAYS = 0;
const PLAYERSTUNLOCK_OFTEN = 1;

/** What OnAttackOther reads of a target's equipment: armor.tags, which beehat's armor carries. */
interface BeeProofInventory {
  readonly equipped: {
    value: Readonly<Record<string, { components: { armor?: { tags?: readonly string[] } } } | undefined>>;
  };
}

// Lua 250-266
const OnAttackOther: Lua.OnAttackOther = luaFunction('OnAttackOther', (inst: BeeGuardInstance, data): void => {
  inst.components.stuckdetection.Reset();

  const inventory = (data.target?.components as { inventory?: BeeProofInventory } | undefined)?.inventory;
  for (const equip of Object.values(inventory?.equipped.value ?? {})) {
    if (equip?.components.armor?.tags?.includes('bee')) {
      inst.components.combat.SetPlayerStunlock(PLAYERSTUNLOCK_OFTEN);
      return;
    }
  }
  inst.components.combat.SetPlayerStunlock(PLAYERSTUNLOCK_ALWAYS);
});

// Lua 270-272
const ShouldSleep: Lua.ShouldSleep = luaFunction('ShouldSleep', (_inst: BeeGuardInstance): boolean => false);

// Lua 274-276
const ShouldWake: Lua.ShouldWake = luaFunction('ShouldWake', (_inst: BeeGuardInstance): boolean => true);

// Lua 306-323
const AddToArmy: Lua.AddToArmy = luaFunction('AddToArmy', (inst: BeeGuardInstance, queen): void => {
  if (queen.components.commander !== undefined) {
    queen.components.commander.AddSoldier(inst);
  }
});

// Lua 375-382
const OnLoadPostPass: Lua.OnLoadPostPass = luaFunction('OnLoadPostPass', (inst: BeeGuardInstance): void => {
  const queen = inst.GetQueen(inst);
  if (queen !== undefined) {
    inst.AddToArmy(inst, queen);
  }
});

// Lua 384-389
const OnSpawnedGuard: Lua.OnSpawnedGuard = luaFunction('OnSpawnedGuard', (inst: BeeGuardInstance, queen): void => {
  inst.sg.goToState('spawnin', queen);
  if (queen.components.commander !== undefined) {
    queen.components.commander.AddSoldier(inst);
  }
});

/** FocusTarget's change of dress: the build, speed and sounds, and a poof where it stands. */
function dress(
  inst: BeeGuardInstance,
  build: string,
  walkspeed: number,
  sounds: BeeGuardInstance['sounds'],
  poof: 'bee_poof_big' | 'bee_poof_small',
): void {
  inst.AnimState.SetBuild(`${build}.zip`);
  inst.components.locomotor.walkspeed = walkspeed;
  // Lua sets the puffy damage and period on both sides (Lua 401-402, 416-417).
  inst.components.combat.SetDefaultDamage(TUNING.BEEGUARD_PUFFY_DAMAGE);
  inst.components.combat.SetAttackPeriod(TUNING.BEEGUARD_PUFFY_ATTACK_PERIOD);
  inst.sounds = sounds;
  if (inst.SoundEmitter.PlayingSound('buzz')) {
    inst.SoundEmitter.KillSound('buzz');
    inst.SoundEmitter.PlaySound(inst.sounds.buzz, 'buzz');
  }
  inst.beeWorld.fx.spawn(poof, inst.getPosition());
}

// Lua 393-425
const FocusTarget: Lua.FocusTarget = luaFunction('FocusTarget', (inst: BeeGuardInstance, target): void => {
  inst._focustarget = target as PrefabInstance | undefined;
  inst.addTag('notaunt');

  if (target !== undefined) {
    if (inst.components.locomotor.walkspeed !== DASH_SPEED) {
      dress(inst, CONFIG.puffyBuild, DASH_SPEED, poofysounds, 'bee_poof_big');
    }
    inst.components.combat.SetTarget(target);
  } else if (inst.components.locomotor.walkspeed !== WALK_SPEED) {
    dress(inst, CONFIG.build, WALK_SPEED, normalsounds, 'bee_poof_small');
  }
});

// Lua 431-483. Not ported (Lua 435-440, 443): a player commander's friendly bees.
const OnGotCommander: Lua.OnGotCommander = luaFunction('OnGotCommander', (inst: BeeGuardInstance, data): void => {
  const queen = inst.GetQueen(inst);
  if (queen !== data.commander) {
    inst.components.entitytracker.ForgetEntity('queen');
    inst.components.entitytracker.TrackEntity('queen', data.commander);

    // BeeSort orders them by GUID (Lua 427-429): the order they were spawned in, as the soldiers are kept.
    const allbeeguards = data.commander.components.commander.GetAllSoldiers(BEEGUARD_ID) as BeeGuardInstance[];
    const totalbeeguards = allbeeguards.length;
    const radius = TUNING.BEEGUARD_GUARD_RANGE;
    const { x: qx, z: qz } = data.commander.getPosition();
    for (const [index, v] of allbeeguards.entries()) {
      const i = index + 1;
      const angle = (2 * Math.PI * (i - inst.random())) / totalbeeguards;
      const radiusoffset = inst.random() * 2 - 1 + 2 * (i % 2);
      const distance = dstUnitsToWorld(radius + radiusoffset);
      const offset = new Vector3(distance * Math.cos(angle), 0, distance * Math.sin(angle));
      v.components.knownlocations.RememberLocation('queenoffset', offset, false);

      // An asleep bee is brought back, or it would be lost too far from its queen.
      if (v.IsAsleep()) {
        if (v.components.health.IsDead() || v.sg.hasStateTag('flight')) {
          v.remove();
        } else {
          // Not ported (Lua 471): rooted, which nothing here has.
          v.setPosition(qx + offset.x, 0, qz + offset.z);
          v.physics.Teleport();
          if (!data.commander.IsAsleep()) {
            v.sg.goToState('spawnin', data.commander);
          }
        }
      }
    }
  }
});

// Lua 485-494
const OnLostCommander: Lua.OnLostCommander = luaFunction('OnLostCommander', (inst: BeeGuardInstance, data): void => {
  const queen = inst.GetQueen(inst);
  if (queen === data.commander) {
    inst.components.entitytracker.ForgetEntity('queen');
    inst.components.knownlocations.ForgetLocation('queenoffset');
    FocusTarget(inst, undefined);
  }
});

/** Lua 537-585: fn on the master sim, in its order. */
function fn(
  world: BeeQueenWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): BeeGuardInstance {
  const inst = new BeeGuardInstance(BEEGUARD_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
  });
  inst.beeWorld = world;
  inst.world = CreateBrainWorld(inst, world);

  // Lua 540-553. MakeFlyingCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 468, 475
  inst.AddDynamicShadow().SetSize(1.2, 0.75);
  inst.setRotation(0);
  inst.setScale(CONFIG.scale);

  // Lua 555-557
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.initialClip, true);

  // Lua 559-565
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  addComponent(inst, 'inspectable', Inspectable);

  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.AddChanceLoot(...CONFIG.chanceLoot);

  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeperResistance);
  sleeper.SetSleepTest(() => ShouldSleep(inst));
  sleeper.SetWakeTest(() => ShouldWake(inst));
  sleeper.diminishingreturns = true;

  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: { allowocean: true },
  });
  locomotor.EnableGroundSpeedMultiplier(false);
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = WALK_SPEED;

  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(TUNING.BEEGUARD_HEALTH);

  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(TUNING.BEEGUARD_DAMAGE);
  combat.SetAttackPeriod(TUNING.BEEGUARD_ATTACK_PERIOD);
  combat.SetRange(dstUnitsToWorld(TUNING.BEEGUARD_ATTACK_RANGE));
  combat.SetRetargetFunction(CONFIG.retargetPeriod, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => target !== undefined && KeepTargetFn(inst, target));
  combat.playerdamagepercent = CONFIG.playerdamagepercent;
  combat.battlecryenabled = false;
  combat.hiteffectsymbol = CONFIG.hiteffectsymbol;
  combat.bonusdamagefn = (_attacker, target, damage, weapon) =>
    bonus_damage_via_allergy(inst, target as CombatInst, damage, weapon);

  addComponent(inst, 'stuckdetection', StuckDetection, WORLD_SCALE).SetTimeToStuck(CONFIG.timeToStuck);

  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);
  addComponent(inst, 'knownlocations', KnownLocations);

  MakeSmallBurnableCharacter(inst, CONFIG.hiteffectsymbol);
  MakeSmallFreezableCharacter(inst, CONFIG.hiteffectsymbol);
  inst.components.freezable.SetResistance(CONFIG.freezableResistance);
  inst.components.freezable.diminishingreturns = true;

  // The graph's init state enters idle, which reads nothing fn sets after it.
  inst.SetStateGraph(entity => BeeGuardStateGraph(entity));
  inst.SetBrain(entity => new BeeGuardBrain(entity));

  MakeHauntablePanic(inst);

  inst.ListenForEvent('gotcommander', (_, data) =>
    OnGotCommander(inst, data as { readonly commander: BeeQueenInstance }),
  );
  inst.ListenForEvent('lostcommander', (_, data) =>
    OnLostCommander(inst, data as { readonly commander: BeeQueenInstance }),
  );
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
  inst.ListenForEvent('onattackother', (_, data) => OnAttackOther(inst, data));

  inst.buzzing = true;
  inst.EnableBuzz = EnableBuzz;
  inst.GetQueen = GetQueen;
  inst.AddToArmy = AddToArmy;
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  inst.OnLoadPostPass = OnLoadPostPass;
  inst.OnSpawnedGuard = OnSpawnedGuard;
  inst.FocusTarget = FocusTarget;

  // health.lua SetVal: a dead guard erodes away after two seconds.
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });
  inst.onRemove(() => inst.erosion.dispose());
  pauseAsleep(inst);
  return inst;
}

/** The engine stops an entity's AnimState while it is asleep. */
export function pauseAsleep(inst: PrefabInstance & { readonly animstate: AnimPlayback }): void {
  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
}

/** Prefab("beeguard", fn, assets, prefabs), Lua 587. */
export function beeGuardPrefabs(
  world: BeeQueenWorld,
): Record<typeof BEEGUARD_ID, PrefabEntityDefinition<BeeGuardInstance>> {
  return {
    [BEEGUARD_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: BEEGUARD_ART,
      // freezable.lua tints it and its erosion fades it.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      physics: {
        make: (inst, radius) => MakeFlyingCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
        followHeight: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}
