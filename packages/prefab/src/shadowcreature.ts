import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { ShadowCreatureBrain, type ShadowCreatureTarget } from '../../brains/src/shadowcreaturebrain';
import { AnimState } from '../../componets/src/animstate';
import { Combat, type CombatInst } from '../../componets/src/combat';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { EventData } from '../../componets/src/entityEvents';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { LocoMotor, type LocoMotorPathfinder } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { COLLISION } from '../../componets/src/physicsState';
import { SanityAura } from '../../componets/src/sanityaura';
import { ShadowSubmissive } from '../../componets/src/shadowsubmissive';
import {
  ShadowCreatureStateGraph,
  type ShadowCreatureSounds,
  type ShadowCreatureStateInst,
} from '../../stategraphs/src/SGshadowcreature';
import { addComponent } from './components';
import { CRAWLINGHORROR_CONFIG as CONFIG } from './generated/crawlinghorror.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, RemovePhysicsColliders } from './standardcomponents';

export const SHADOWCREATURE_IDS = ['crawlinghorror', 'terrorbeak'] as const;
export type ShadowCreatureId = (typeof SHADOWCREATURE_IDS)[number];

const TARGET_DIST = dstUnitsToWorld(CONFIG.targetDist);
const TARGET_DIST_SQ = TARGET_DIST * TARGET_DIST;

SetSharedLootTable(CONFIG.loot.table, CONFIG.loot.shared);

/** The art each creature's Asset("ANIM", ...) names: one archive, bank and build. */
const art = (id: ShadowCreatureId) => {
  const { archive, bank } = CONFIG.creatures[id];
  return { animationArchive: archive, buildArchives: [archive], bank };
};
export const SHADOWCREATURE_ART = { crawlinghorror: art('crawlinghorror'), terrorbeak: art('terrorbeak') };

/** A player as retargetfn, keeptargetfn and the sanity aura read it. */
interface ShadowCreaturePlayer extends PrefabInstance {
  readonly components: PrefabComponents & {
    sanity?: { IsCrazy(): boolean; DoDelta(delta: number): void };
    combat?: Combat;
  };
}

/** TheWorld, AllPlayers and SpawnPrefab as shadowcreature.lua and its brain reach them. */
export interface ShadowCreatureWorld {
  scheduler: GameTimeScheduler;
  componentUpdates: ComponentUpdates;
  pathfinder?: LocoMotorPathfinder;
  /** AllPlayers. */
  getPlayers(): readonly PrefabInstance[];
  /** TheWorld.Map:IsPassableAtPoint, and the ground the brain's Wander stays on. */
  isPassableAtPoint(position: Vector3): boolean;
  /** lootdropper:SpawnLootPrefab. */
  spawnLoot: LootSpawn;
}

type ShadowCreatureComponents = PrefabComponents & {
  locomotor: LocoMotor;
  sanityaura: SanityAura;
  health: Health;
  combat: Combat;
  shadowsubmissive: ShadowSubmissive;
  lootdropper: LootDropper;
};

/**
 * shadowcreature.lua MakeShadowCreature's inst: the fields fn and its callbacks keep on it. Not ported:
 * transparentonsanity, the client-side fade by the viewer's sanity (the creature stays at SetMultColour's half alpha),
 * HostileToPlayerTest (the client's hostility test), and the terrorbeak's followtosea / ExchangeWithOceanTerror, which
 * need TheWorld.has_ocean.
 */
export class ShadowCreatureInstance extends PrefabInstance implements ShadowCreatureStateInst {
  declare readonly components: ShadowCreatureComponents;
  declare sg: ReturnType<typeof ShadowCreatureStateGraph> | undefined;
  declare brain: ShadowCreatureBrain | undefined;
  declare readonly SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimState;
  sounds!: ShadowCreatureSounds;
  sanityreward?: number;
  /** shadowcreaturespawner's despawn request, and the player it spawned the creature for; it is not ported. */
  wantstodespawn?: boolean;
  spawnedforplayer?: undefined;
  forceretarget?: boolean;
  keeptargetignoresattackedtime?: boolean;
  _deaggrotime?: number;
  /** inst.ShouldKeepTarget: keeptargetfn, called from the stategraph instead of the combat component. */
  ShouldKeepTarget?: (target: CombatInst) => boolean;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  isPassableAtPoint!: (position: Vector3) => boolean;
  getPlayers!: () => readonly PrefabInstance[];

  // conventions-allow instance-method: GetTime(), read by the brain and its behaviours.
  getTime(): number {
    return this.GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: TheWorld.Map:IsPassableAtPoint, read by the hit state's teleport.
  IsPassableAtPoint(point: Vector3): boolean {
    return this.isPassableAtPoint(point);
  }

  // conventions-allow instance-method: Transform:SetRotation drives the source's four facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, 4);
  }
}

/** Lua 10-14. */
function NotifyBrainOfTarget(inst: ShadowCreatureInstance, target: CombatInst | undefined): void {
  inst.brain?.SetTarget(target as ShadowCreatureTarget | undefined);
}

/**
 * Lua 30-95: the nearest crazy player in range, preferring one with shadow dominance within half the range. Not ported
 * (Lua 41-43, 48, 57-87): the vault targeting; no area of this world is a Vault, so `invault` stays nil.
 */
function retargetfn(inst: ShadowCreatureInstance): [CombatInst | undefined, boolean | undefined] {
  const maxrangesq = TARGET_DIST_SQ;
  let rangesq = maxrangesq,
    rangesq1 = Infinity,
    rangesq2 = Infinity;
  let target1: ShadowCreaturePlayer | undefined, target2: ShadowCreaturePlayer | undefined;
  const { combat, shadowsubmissive } = inst.components;
  for (const v of inst.getPlayers() as readonly ShadowCreaturePlayer[]) {
    if (v.components.sanity?.IsCrazy() && !v.hasTag('playerghost')) {
      const distsq = v.getPosition().distanceToSquared(inst.getPosition());
      if (distsq < rangesq) {
        if (shadowsubmissive.TargetHasDominance(v)) {
          if (distsq < rangesq1 && combat.CanTarget(v as unknown as CombatInst)) {
            target1 = v;
            rangesq1 = distsq;
            rangesq = Math.max(rangesq1, rangesq2);
          }
        } else if (distsq < rangesq2 && combat.CanTarget(v as unknown as CombatInst)) {
          target2 = v;
          rangesq2 = distsq;
          rangesq = Math.max(rangesq1, rangesq2);
        }
      }
    }
  }

  const forcechange = inst.forceretarget;
  inst.forceretarget = undefined;

  if (target1 !== undefined && rangesq1 <= Math.max(rangesq2, maxrangesq * 0.25)) {
    // Targets with shadow dominance have higher priority within half targeting range
    // Force target switch if current target does not have shadow dominance
    return [
      target1 as unknown as CombatInst,
      !shadowsubmissive.TargetHasDominance(combat.target as ShadowCreatureTarget | undefined),
    ];
  }
  return [target2 as unknown as CombatInst | undefined, forcechange];
}

/** Lua 98-139: V2C: called from SG instead of combat component. */
function keeptargetfn(inst: ShadowCreatureInstance, target: ShadowCreaturePlayer): boolean {
  if (inst.sg?.mem.forcedespawn) {
    return true;
  } else if (target.components.sanity === undefined) {
    // not player; could be bernie or other creature
    if (inst.wantstodespawn) {
      // don't deaggro, so you can actually see the despawn
      inst.sg!.mem.forcedespawn = true;
    }
    return true;
  } else if (target.components.sanity.IsCrazy()) {
    inst._deaggrotime = undefined;
    return true;
  }

  // start deaggro timer when target is becomes sane
  const t = inst.GetTime();
  if (inst._deaggrotime === undefined) {
    inst._deaggrotime = t;
    return true;
  }

  // V2C: NOTE: -combat cmp sets lastwasattackedbytargettime when retargeting also
  //            -so it may use the longer delay sometimes even when not attacked
  //            -this is fine XD
  //
  // Deaggro if target has been sane for 2.5s, hasn't hit us in 6s, and hasn't tried to attack us for 5s
  const targetcombat = target.components.combat;
  if (
    !inst.keeptargetignoresattackedtime &&
    (inst._deaggrotime + 2.5 >= t ||
      inst.components.combat.lastwasattackedbytargettime + 6 >= t ||
      (targetcombat !== undefined &&
        targetcombat.IsRecentTarget(inst as unknown as CombatInst) &&
        (targetcombat.laststartattacktime ?? 0) + 5 >= t))
  ) {
    return true;
  } else if (inst.wantstodespawn) {
    // don't deaggro, so you can actually see the despawn
    inst.sg!.mem.forcedespawn = true;
    return true;
  }
  return false;
}

/** Lua 141-145. */
function onkilledbyother(inst: ShadowCreatureInstance, attacker: ShadowCreaturePlayer): void {
  attacker.components.sanity?.DoDelta(inst.sanityreward ?? CONFIG.sanity.small);
}

/** Lua 153-158. */
function CalcSanityAura(inst: ShadowCreatureInstance, observer: ShadowCreaturePlayer): number {
  return inst.components.combat.HasTarget() && observer.components.sanity?.IsCrazy() ? -CONFIG.sanity.aura : 0;
}

/** Lua 160-162. */
function ShareTargetFn(dude: CombatInst): boolean {
  return dude.hasTag('shadowcreature') && !dude.components.health!.IsDead();
}

/** Lua 164-167. */
function OnAttacked(inst: ShadowCreatureInstance, data: EventData<'attacked'>): void {
  inst.components.combat.SetTarget(data.attacker);
  inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(30), ShareTargetFn, 1);
}

/** Lua 169-174. */
function OnNewCombatTarget(inst: ShadowCreatureInstance, data: EventData<'newcombattarget'>): void {
  NotifyBrainOfTarget(inst, data.target);
  // Reset deaggro delay when we change targets
  inst._deaggrotime = undefined;
}

/**
 * Lua 176-192. Not ported (Lua 184-191): no loot in the vault's key room; there is no vaultroommanager.
 */
function OnDeath(inst: ShadowCreatureInstance, data: EventData<'death'> | undefined): void {
  if (data?.afflicter?.hasTag?.('crazy')) {
    // max one nightmarefuel if killed by a crazy NPC (e.g. Bernie)
    inst.components.lootdropper.SetLoot(['nightmarefuel']);
    inst.components.lootdropper.SetChanceLootTable(undefined);
  }
}

/**
 * The brain's TheWorld: simutil.lua FindEntity and GetClosestInstWithTag over TheSim, and the passable ground. Shared
 * with nightmarecreature.lua's creatures.
 */
export function CreateBrainWorld(
  inst: PrefabInstance,
  world: Pick<ShadowCreatureWorld, 'isPassableAtPoint'>,
): BrainWorld {
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    isDay: true,
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) => {
      const [first, second] = inst.TheSim.FindEntities(at(from), radius, tags);
      return first !== from ? first : second;
    },
    isAboveGroundAtPoint: (x, y, z) => world.isPassableAtPoint(new Vector3(x, y, z)),
  };
}

/** Each frame while awake: the brain and the locomotor; the physics binding moves the creature with its body. */
export function OnUpdate(
  inst: PrefabInstance & {
    readonly brain?: { tick(now: number): void };
    readonly components: { readonly health: Health; readonly locomotor: LocoMotor };
  },
  dt: number,
): void {
  if (inst.status.value !== 'active' || inst.components.health.IsDead()) {
    return;
  }
  inst.brain?.tick(inst.GetTime());
  inst.components.locomotor.update(dt);
}

/** MakeShadowCreature(data).fn on the master sim, in its order. */
function fn(world: ShadowCreatureWorld, id: ShadowCreatureId): ShadowCreatureInstance {
  const data = CONFIG.creatures[id];
  const { scheduler } = world;
  const inst = new ShadowCreatureInstance(id, new SpriteState({ name: data.initialClip, billboard: true }));
  inst.BindScheduler(scheduler);
  inst.AddSoundEmitter();

  // MakeCharacterPhysics is the definition's physics; RemovePhysicsColliders and the SANITY collision group follow.
  inst.setRotation(0);

  for (const tag of data.tags) {
    inst.addTag(tag);
  }

  inst.animstate = new AnimState(scheduler, new Map(Object.entries(data.clipSeconds)), name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(data.initialClip, true);
  // AnimState:SetMultColour(1, 1, 1, .5): the alpha is the sprite's opacity.
  const [r, g, b, a] = data.multColour;
  inst.sprite.setMultColour([r, g, b, a]);

  inst.getPlayers = world.getPlayers;
  inst.isPassableAtPoint = world.isPassableAtPoint;
  inst.world = CreateBrainWorld(inst, world);

  // locomotor must be constructed before the stategraph
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: { ignorecreep: true },
  });
  locomotor.walkspeed = dstUnitsToWorld(data.walkspeed);
  locomotor.SetTriggersCreep(false);

  inst.sounds = data.sounds;

  addComponent(inst, 'sanityaura', SanityAura).aurafn = (_inst, observer) =>
    CalcSanityAura(inst, observer as ShadowCreaturePlayer);

  const health = addComponent(inst, 'health', Health, undefined, scheduler);
  health.SetMaxHealth(data.health);
  health.nofadeout = true;

  inst.sanityreward = data.sanityreward;

  const combat = addComponent(inst, 'combat', Combat, () => inst.GetTime());
  combat.SetDefaultDamage(data.combat.damage);
  combat.SetAttackPeriod(data.combat.attackPeriod);
  combat.SetRetargetFunction(data.combat.retargetPeriod, () => retargetfn(inst));
  inst.ShouldKeepTarget = target => keeptargetfn(inst, target as unknown as ShadowCreaturePlayer);
  combat.onkilledbyother = (_inst, attacker) => onkilledbyother(inst, attacker as unknown as ShadowCreaturePlayer);

  addComponent(inst, 'shadowsubmissive', ShadowSubmissive);

  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable(data.loot.table);

  inst.ListenForEvent('attacked', (_inst, eventData) => OnAttacked(inst, eventData));
  inst.ListenForEvent('newcombattarget', (_inst, eventData) => OnNewCombatTarget(inst, eventData));
  inst.ListenForEvent('death', (_inst, eventData) => OnDeath(inst, eventData));

  inst.SetStateGraph(entity => ShadowCreatureStateGraph(entity, scheduler));
  inst.SetBrain(entity => new ShadowCreatureBrain(entity));

  inst.persists = false;

  inst.onRemove(world.componentUpdates.register({ OnUpdate: dt => OnUpdate(inst, dt) }));
  return inst;
}

/** The Prefabs shadowcreature.lua returns: crawlinghorror and terrorbeak. */
export function shadowCreaturePrefabs(
  world: ShadowCreatureWorld,
): Record<ShadowCreatureId, PrefabEntityDefinition<ShadowCreatureInstance>> {
  const define = (id: ShadowCreatureId): PrefabEntityDefinition<ShadowCreatureInstance> => ({
    fn: () => fn(world, id),
    assets: SHADOWCREATURE_ART[id],
    // fn SetMultColour(1, 1, 1, .5): each creature draws with its own colour and opacity.
    assetOptions: { colour: [1, 1, 1], opacity: 1 },
    physics: {
      // MakeCharacterPhysics(inst, 10, 1.5); RemovePhysicsColliders; SetCollisionGroup / CollidesWith(SANITY).
      make: (inst, radius) => {
        MakeCharacterPhysics(inst, 10, radius);
        RemovePhysicsColliders(inst);
        inst.physics.SetCollisionGroup(COLLISION.SANITY);
        inst.physics.CollidesWith(COLLISION.SANITY);
      },
      radius: CONFIG.physics.radius,
      followBody: true,
    },
    // A heading set before spawning is the transform's rotation, which SetRotation's facing follows.
    onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, 4),
  });
  return { crawlinghorror: define('crawlinghorror'), terrorbeak: define('terrorbeak') };
}

export const shadowCreatureRegistration = {
  create: shadowCreaturePrefabs,
  // inst.persists = false: c_spawn makes them, and no save holds them.
  families: { shadowCreatures: definePrefabIds([], SHADOWCREATURE_IDS) },
};
