import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import type { GetWatchWorldContent, WorldNightmarePhase } from '@dontstarve-web/signals';
import type { BrainWorld } from '../../behaviours/src/types';
import { NightmareCreatureBrain } from '../../brains/src/nightmarecreaturebrain';
import type { ShadowCreatureTarget } from '../../brains/src/shadowcreaturebrain';
import { AnimState } from '../../componets/src/animstate';
import { Combat, type CombatInst } from '../../componets/src/combat';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { EventData } from '../../componets/src/entityEvents';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { KnownLocations } from '../../componets/src/knownlocations';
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
import { CRAWLINGNIGHTMARE_CONFIG as CONFIG } from './generated/crawlingnightmare.schema';
import { followNightmarePhase } from './nightmarePhase';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld, OnUpdate } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, RemovePhysicsColliders } from './standardcomponents';

/** Not ported: ruinsnightmare (SGruinsnightmare, ruinsnightmare_horn_attack, the rift planar branch and its loot). */
export const NIGHTMARECREATURE_IDS = ['crawlingnightmare', 'nightmarebeak'] as const;
export type NightmareCreatureId = (typeof NIGHTMARECREATURE_IDS)[number];

const TARGET_DIST = dstUnitsToWorld(CONFIG.targetDist);
const TARGET_DIST_SQ = TARGET_DIST * TARGET_DIST;

SetSharedLootTable(CONFIG.loot.table, CONFIG.loot.shared);

/** The art each creature's Asset("ANIM", ...) names: one archive, bank and build. */
const art = (id: NightmareCreatureId) => {
  const { archive, bank } = CONFIG.creatures[id];
  return { animationArchive: archive, buildArchives: [archive], bank };
};
export const NIGHTMARECREATURE_ART = {
  crawlingnightmare: art('crawlingnightmare'),
  nightmarebeak: art('nightmarebeak'),
};

/** TheWorld, AllPlayers and SpawnPrefab as nightmarecreature.lua and its brain reach them. */
export interface NightmareCreatureWorld {
  scheduler: GameTimeScheduler;
  componentUpdates: ComponentUpdates;
  pathfinder?: LocoMotorPathfinder;
  /** TheWorld.state.isnightmaredawn; standalone contexts without world content have no nightmare phase. */
  getWatchWorldContent?: GetWatchWorldContent;
  /** AllPlayers. */
  getPlayers(): readonly PrefabInstance[];
  /** TheWorld.Map:IsPassableAtPoint, and the ground the brain's Wander stays on. */
  isPassableAtPoint(position: Vector3): boolean;
  /** lootdropper:SpawnLootPrefab. */
  spawnLoot: LootSpawn;
}

/** The childspawner home: a nightmarelight, as homeseeker follows it. */
type NightmareHome = PrefabInstance;

type NightmareCreatureComponents = PrefabComponents & {
  locomotor: LocoMotor;
  sanityaura: SanityAura;
  health: Health;
  combat: Combat;
  shadowsubmissive: ShadowSubmissive;
  lootdropper: LootDropper;
  knownlocations: KnownLocations;
  homeseeker?: HomeSeeker<NightmareHome>;
};

/**
 * nightmarecreature.lua MakeShadowCreature's inst. Unlike shadowcreature.lua's, it persists, is always visible and
 * hostile, has no keeptargetfn or sanity reward, and dies at a random time during the nightmare dawn. Not ported:
 * HostileToPlayerTest (the client's hostility test).
 */
export class NightmareCreatureInstance extends PrefabInstance implements ShadowCreatureStateInst {
  declare readonly components: NightmareCreatureComponents;
  declare sg: ReturnType<typeof ShadowCreatureStateGraph> | undefined;
  declare brain: NightmareCreatureBrain | undefined;
  declare readonly SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimState;
  sounds!: ShadowCreatureSounds;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  isPassableAtPoint!: (position: Vector3) => boolean;
  getPlayers!: () => readonly PrefabInstance[];

  /** child.GUID as childspawner saves it: the entity id its save record carries. */
  get id(): string {
    return String(this.entityId);
  }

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

  /**
   * childspawner.lua DoTakeOwnership: knownlocations remembers the home's position, and homeseeker (added if missing)
   * follows the home.
   */
  // conventions-allow instance-method: childspawner:TakeOwnership calls it on the child.
  setHome(home?: NightmareHome): void {
    if (home === undefined) {
      this.components.homeseeker?.SetHome(undefined);
      return;
    }
    this.components.knownlocations.RememberLocation('home', home.getPosition());
    (this.components.homeseeker ?? addComponent(this, 'homeseeker', HomeSeeker<NightmareHome>)).SetHome(home);
  }
}

/** Lua 15-44: the nearest non-ghost player in range, preferring one with shadow dominance within half the range. */
function retargetfn(inst: NightmareCreatureInstance): [CombatInst | undefined, boolean | undefined] {
  const maxrangesq = TARGET_DIST_SQ;
  let rangesq = maxrangesq,
    rangesq1 = Infinity,
    rangesq2 = Infinity;
  let target1: PrefabInstance | undefined, target2: PrefabInstance | undefined;
  const { combat, shadowsubmissive } = inst.components;
  for (const v of inst.getPlayers()) {
    if (/* v.components.sanity:IsCrazy() and */ !v.hasTag('playerghost')) {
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

  if (target1 !== undefined && rangesq1 <= Math.max(rangesq2, maxrangesq * 0.25)) {
    // Targets with shadow dominance have higher priority within half targeting range
    // Force target switch if current target does not have shadow dominance
    return [
      target1 as unknown as CombatInst,
      !shadowsubmissive.TargetHasDominance(combat.target as ShadowCreatureTarget | undefined),
    ];
  }
  return [target2 as unknown as CombatInst | undefined, undefined];
}

/** Lua 52-54. */
function CanShareTargetWith(dude: CombatInst): boolean {
  return dude.hasTag('nightmarecreature') && !dude.components.health!.IsDead();
}

/** Lua 56-61. */
function OnAttacked(inst: NightmareCreatureInstance, data: EventData<'attacked'>): void {
  if (data.attacker !== undefined) {
    inst.components.combat.SetTarget(data.attacker);
    inst.components.combat.ShareTarget(data.attacker, dstUnitsToWorld(30), CanShareTargetWith, 1);
  }
}

/** Lua 63-69. */
function OnDeath(inst: NightmareCreatureInstance, data: EventData<'death'> | undefined): void {
  if (data?.afflicter?.hasTag?.('crazy') && inst.components.lootdropper.loot === undefined) {
    // max one nightmarefuel if killed by a crazy NPC (e.g. Bernie)
    inst.components.lootdropper.SetLoot(['nightmarefuel']);
    inst.components.lootdropper.SetChanceLootTable(undefined);
  }
}

/** Lua 71-77: no loot, killed at a random time within the dawn phase. */
function ScheduleCleanup(inst: NightmareCreatureInstance): void {
  inst.DoTaskInTime(Math.random() * CONFIG.dawnSeconds, () => {
    inst.components.lootdropper.SetLoot([]);
    inst.components.lootdropper.SetChanceLootTable(undefined);
    inst.components.health.Kill();
  });
}

/** Lua 79-83: WatchWorldState("isnightmaredawn"), which is true exactly in the dawn phase. */
function OnNightmareDawn(inst: NightmareCreatureInstance, dawn: boolean): void {
  if (dawn) {
    ScheduleCleanup(inst);
  }
}

/** MakeShadowCreature(data).fn on the master sim, in its order. */
function fn(world: NightmareCreatureWorld, id: NightmareCreatureId): NightmareCreatureInstance {
  const data = CONFIG.creatures[id];
  const { scheduler } = world;
  const inst = new NightmareCreatureInstance(id, new SpriteState({ name: data.initialClip, billboard: true }));
  inst.BindScheduler(scheduler);
  inst.AddSoundEmitter();

  // MakeCharacterPhysics is the definition's physics; RemovePhysicsColliders and the SANITY collision group follow.
  inst.setRotation(0);

  inst.animstate = new AnimState(scheduler, new Map(Object.entries(data.clipSeconds)), name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(data.initialClip, data.initialLoop);
  // AnimState:SetMultColour(1, 1, 1, 0.5): the alpha is the sprite's opacity. UsePointFiltering is not ported.
  const [r, g, b, a] = data.multColour;
  inst.sprite.setMultColour([r, g, b, a]);

  for (const tag of data.tags) {
    inst.addTag(tag);
  }

  inst.getPlayers = world.getPlayers;
  inst.isPassableAtPoint = world.isPassableAtPoint;
  inst.world = CreateBrainWorld(inst, world);

  // locomotor must be constructed before the stategraph
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: { ignorecreep: true },
  });
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = dstUnitsToWorld(data.walkspeed);
  inst.sounds = data.sounds;

  inst.SetStateGraph(entity => ShadowCreatureStateGraph(entity, scheduler));
  inst.SetBrain(entity => new NightmareCreatureBrain(entity));

  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanity.aura;

  addComponent(inst, 'health', Health, undefined, scheduler).SetMaxHealth(data.health);

  const combat = addComponent(inst, 'combat', Combat, () => inst.GetTime());
  combat.SetDefaultDamage(data.combat.damage);
  combat.SetAttackPeriod(data.combat.attackPeriod);
  combat.SetRetargetFunction(data.combat.retargetPeriod, () => retargetfn(inst));

  addComponent(inst, 'shadowsubmissive', ShadowSubmissive);

  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable(data.loot.table);

  inst.ListenForEvent('attacked', (_inst, eventData) => OnAttacked(inst, eventData));
  inst.ListenForEvent('death', (_inst, eventData) => OnDeath(inst, eventData));

  followNightmarePhase(inst, world.getWatchWorldContent, (_inst, phase: WorldNightmarePhase) =>
    OnNightmareDawn(inst, phase === 'dawn'),
  );

  addComponent(inst, 'knownlocations', KnownLocations);

  inst.onRemove(world.componentUpdates.register({ OnUpdate: dt => OnUpdate(inst, dt) }));
  return inst;
}

/** The Prefabs nightmarecreature.lua returns, without ruinsnightmare. */
export function nightmareCreaturePrefabs(
  world: NightmareCreatureWorld,
): Record<NightmareCreatureId, PrefabEntityDefinition<NightmareCreatureInstance>> {
  const define = (id: NightmareCreatureId): PrefabEntityDefinition<NightmareCreatureInstance> => ({
    fn: () => fn(world, id),
    assets: NIGHTMARECREATURE_ART[id],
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
  return { crawlingnightmare: define('crawlingnightmare'), nightmarebeak: define('nightmarebeak') };
}

export const nightmareCreatureRegistration = {
  create: nightmareCreaturePrefabs,
  families: { nightmareCreatures: definePrefabIds(NIGHTMARECREATURE_IDS, true) },
};
