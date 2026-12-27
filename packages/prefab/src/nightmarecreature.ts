import { GetTime } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import type { GetWatchWorldContent, WorldNightmarePhase } from '@dontstarve-web/signals';
import type { BrainWorld } from '../../behaviours/src/types';
import { NightmareCreatureBrain } from '../../brains/src/nightmarecreaturebrain';
import type { ShadowCreatureTarget } from '../../brains/src/shadowcreaturebrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { luaFunction } from '../../componets/src/luaTrace';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor, type LocoMotorPathfinder } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { COLLISION } from '../../componets/src/physicsState';
import { PlanarDamage } from '../../componets/src/planardamage';
import { PlanarEntity } from '../../componets/src/planarentity';
import { SanityAura } from '../../componets/src/sanityaura';
import { ShadowSubmissive } from '../../componets/src/shadowsubmissive';
import { RuinsNightmareStateGraph } from '../../stategraphs/src/SGruinsnightmare';
import {
  ShadowCreatureStateGraph,
  type ShadowCreatureSounds,
  type ShadowCreatureStateInst,
} from '../../stategraphs/src/SGshadowcreature';
import { addComponent, removeComponent } from './components';
import { CRAWLINGNIGHTMARE_CONFIG as CONFIG } from './generated/crawlingnightmare.schema';
import { RUINSNIGHTMARE_CONFIG } from './generated/ruinsnightmare.schema';
import type * as Lua from './generated/ruinsnightmare.schema';
import { followNightmarePhase } from './nightmarePhase';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import type { RuinsNightmareHornAttackInstance } from './ruinsnightmare_horn_attack';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, RemovePhysicsColliders } from './standardcomponents';
import type { PrefabWorldContext } from './worldContext';

export const NIGHTMARECREATURE_IDS = ['crawlingnightmare', 'nightmarebeak', 'ruinsnightmare'] as const;
export type NightmareCreatureId = (typeof NIGHTMARECREATURE_IDS)[number];

const TARGET_DIST = dstUnitsToWorld(CONFIG.targetDist);
const TARGET_DIST_SQ = TARGET_DIST * TARGET_DIST;

SetSharedLootTable(CONFIG.loot.table, CONFIG.loot.shared);
// Lua 123-137
SetSharedLootTable(RUINSNIGHTMARE_CONFIG.loot.table, RUINSNIGHTMARE_CONFIG.loot.shared);
SetSharedLootTable(RUINSNIGHTMARE_CONFIG.rift.loot.table, RUINSNIGHTMARE_CONFIG.rift.loot.shared);

/** Lua 104 */
const RUINSNIGHTMARE_SCRAPBOOK_HIDE = RUINSNIGHTMARE_CONFIG.scrapbookHide;
/** Lua 106 */
const WALK_SOUNDNAME = 'WALK_SOUNDNAME';

/** What the rows of Lua 266-317's `data` differ in, as each prefab was recorded. */
interface CreatureData {
  readonly initialClip: string;
  readonly initialLoop: boolean;
  readonly multColour: readonly [number, number, number, number];
  readonly clipSeconds: Readonly<Record<string, number>>;
  readonly tags: readonly string[];
  readonly walkspeed: number;
  readonly sounds: ShadowCreatureSounds;
  readonly health: number;
  readonly combat: { readonly damage: number; readonly attackPeriod: number; readonly retargetPeriod: number };
  readonly physics_rad: number;
  readonly master_postinit?: (inst: NightmareCreatureInstance) => void;
}
const data: Readonly<Record<NightmareCreatureId, CreatureData>> = {
  crawlingnightmare: { ...CONFIG.creatures.crawlingnightmare, physics_rad: CONFIG.physics.radius },
  nightmarebeak: { ...CONFIG.creatures.nightmarebeak, physics_rad: CONFIG.physics.radius },
  ruinsnightmare: {
    ...RUINSNIGHTMARE_CONFIG,
    physics_rad: RUINSNIGHTMARE_CONFIG.physics.radius,
    master_postinit: RuinsNightmare_MasterPostInit,
  },
};

/** The art each creature's Asset("ANIM", ...) names: one archive, bank and build. */
const art = (id: NightmareCreatureId) => {
  const { archive, bank } = id === 'ruinsnightmare' ? RUINSNIGHTMARE_CONFIG : CONFIG.creatures[id];
  return { animationArchive: archive, buildArchives: [archive], bank };
};
export const NIGHTMARECREATURE_ART = {
  crawlingnightmare: art('crawlingnightmare'),
  nightmarebeak: art('nightmarebeak'),
  ruinsnightmare: { ...art('ruinsnightmare'), pointFiltering: true },
};

/** TheWorld, AllPlayers and SpawnPrefab as nightmarecreature.lua and its brain reach them. */
export interface NightmareCreatureWorld {
  pathfinder?: LocoMotorPathfinder;
  /** TheWorld.state.isnightmaredawn; standalone contexts without world content have no nightmare phase. */
  getWatchWorldContent?: GetWatchWorldContent;
  /** AllPlayers. */
  getPlayers(): readonly PrefabInstance[];
  /** TheWorld.Map:IsPassableAtPoint, and the ground the brain's Wander stays on. */
  isPassableAtPoint(position: Vector3): boolean;
  /** lootdropper:SpawnLootPrefab. */
  spawnLoot: LootSpawn;
  /** SpawnPrefab("ruinsnightmare_horn_attack"); its SetUp then places it. */
  spawnHornAttack?(position: Vector3): RuinsNightmareHornAttackInstance;
  /** TheWorld.components.riftspawner, read at Lua 142. */
  riftspawner?: PrefabWorldContext['riftspawner'];
  /** TheWorld, whose rift events ruinsnightmare listens for. */
  worldEvents?: PrefabWorldContext['worldEvents'];
  /** SpawnPrefab of planarentity.lua's effects. */
  fx?: PrefabWorldContext['fx'];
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
  /** ruinsnightmare, while a shadow rift is open. */
  planarentity?: PlanarEntity;
  planardamage?: PlanarDamage;
};

/**
 * nightmarecreature.lua MakeShadowCreature's inst. Unlike shadowcreature.lua's, it persists, is always visible and
 * hostile, has no keeptargetfn or sanity reward, and dies at a random time during the nightmare dawn.
 */
export class NightmareCreatureInstance extends PrefabInstance implements ShadowCreatureStateInst {
  declare readonly components: NightmareCreatureComponents;
  declare sg: ReturnType<typeof ShadowCreatureStateGraph> | ReturnType<typeof RuinsNightmareStateGraph> | undefined;
  declare brain: NightmareCreatureBrain | undefined;
  declare readonly SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  sounds!: ShadowCreatureSounds;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  isPassableAtPoint!: (position: Vector3) => boolean;
  HostileToPlayerTest!: (player: { hasTag(tag: string): boolean }) => boolean;
  getPlayers!: () => readonly PrefabInstance[];
  /** retargetfn's legacy flag: SGruinsnightmare sets it, and nothing in nightmarecreature.lua reads it. */
  forceretarget?: boolean;
  /** Read by the stategraphs; nightmarecreature.lua never sets either. */
  wantstodespawn?: boolean;
  ShouldKeepTarget?: (target: CombatInst) => boolean;
  /** SGruinsnightmare.lua SpawnDoubleHornAttack's SpawnPrefab. */
  SpawnHornAttack?: () => RuinsNightmareHornAttackInstance;
  private facings: 4 | '8-travel' = 4;

  /** child.GUID as childspawner saves it: the entity id its save record carries. */
  get id(): string {
    return String(this.entityId);
  }

  // conventions-allow instance-method: GetTime(), read by the brain and its behaviours.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: TheWorld.Map:IsPassableAtPoint, read by the hit state's teleport.
  IsPassableAtPoint(point: Vector3): boolean {
    return this.isPassableAtPoint(point);
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with the current facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, this.facings);
  }

  // conventions-allow instance-method: Transform:SetFourFaced.
  SetFourFaced(): void {
    this.facings = 4;
    this.sprite.setFacingRotation(this.transform.rotation, 4);
  }

  // conventions-allow instance-method: Transform:SetEightFaced.
  SetEightFaced(): void {
    this.facings = '8-travel';
    this.sprite.setFacingRotation(this.transform.rotation, this.facings);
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

/** Lua 85-101: nightmare creatures are always visible and hostile, unlike shadowcreatures. */
function CLIENT_ShadowSubmissive_HostileToPlayerTest(
  _inst: NightmareCreatureInstance,
  player: { hasTag(tag: string): boolean },
): boolean {
  if (player.hasTag('shadowdominance')) {
    return false;
  }
  return true;
}

/** Lua 109-121. */
const RuinsNightmare_OnNewState: Lua.RuinsNightmare_OnNewState = luaFunction(
  'RuinsNightmare_OnNewState',
  (inst: NightmareCreatureInstance, data: EventData<'newstate'> | undefined): void => {
    if (inst.sg!.hasStateTag('moving')) {
      if (!inst.SoundEmitter.PlayingSound(WALK_SOUNDNAME)) {
        inst.SoundEmitter.PlaySound('dontstarve/sanity/creature3/movement', WALK_SOUNDNAME);
      }
    } else if (data !== undefined && data.statename === 'walk_stop') {
      inst.SoundEmitter.KillSound(WALK_SOUNDNAME);
      inst.SoundEmitter.PlaySound('dontstarve/sanity/creature3/movement_pst');
    } else {
      inst.SoundEmitter.KillSound(WALK_SOUNDNAME);
    }
  },
);

/** Lua 141-168. */
const RuinsNightmare_CheckRift: Lua.RuinsNightmare_CheckRift = luaFunction(
  'RuinsNightmare_CheckRift',
  (inst: NightmareCreatureInstance): void => {
    const riftspawner = inst.worldServices?.riftspawner;
    const { rift, loot, walkspeed, multColour } = RUINSNIGHTMARE_CONFIG;
    if (riftspawner !== undefined && riftspawner.IsShadowPortalActive()) {
      if (inst.components.planarentity === undefined) {
        addComponent(inst, 'planarentity', PlanarEntity);

        addComponent(inst, 'planardamage', PlanarDamage).SetBaseDamage(rift.planarDamage);

        inst.components.lootdropper.SetChanceLootTable(rift.loot.table);
        inst.components.locomotor.walkspeed = dstUnitsToWorld(rift.walkspeed);

        inst.sprite.setSymbolHidden('red', false);
        inst.sprite.setLightOverride(rift.lightOverride);
        inst.AnimState.SetMultColour(...rift.multColour);
      }
    } else if (inst.components.planarentity !== undefined) {
      removeComponent(inst, 'planarentity');
      removeComponent(inst, 'planardamage');

      inst.components.lootdropper.SetChanceLootTable(loot.table);
      inst.components.locomotor.walkspeed = dstUnitsToWorld(walkspeed);

      inst.sprite.setSymbolHidden('red', true);
      inst.sprite.setLightOverride(0);
      inst.AnimState.SetMultColour(...multColour);
    }
  },
);

/** Lua 302-326: ruinsnightmare's master_postinit. */
function RuinsNightmare_MasterPostInit(inst: NightmareCreatureInstance): void {
  // Not ported: inst.scrapbook_hide = RUINSNIGHTMARE_SCRAPBOOK_HIDE; no scrapbook is ported.
  for (const symbol of RUINSNIGHTMARE_SCRAPBOOK_HIDE) {
    inst.sprite.setSymbolHidden(symbol, true);
  }

  inst.components.combat.SetRange(dstUnitsToWorld(RUINSNIGHTMARE_CONFIG.combat.attackRange));
  inst.components.lootdropper.SetChanceLootTable(RUINSNIGHTMARE_CONFIG.loot.table);

  const _onriftchanged = () => RuinsNightmare_CheckRift(inst);
  _onriftchanged();

  inst.ListenForEvent('newstate', (_inst, eventData) => RuinsNightmare_OnNewState(inst, eventData));
  const worldEvents = inst.worldServices?.worldEvents;
  if (worldEvents) {
    inst.onRemove(worldEvents.on('ms_riftaddedtopool', _onriftchanged));
    inst.onRemove(worldEvents.on('ms_riftremovedfrompool', _onriftchanged));
  }
}

/** MakeShadowCreature(data).fn on the master sim, in its order. */
function fn(world: NightmareCreatureWorld, id: NightmareCreatureId): NightmareCreatureInstance {
  const creature = data[id];
  const inst = new NightmareCreatureInstance(id, new SpriteState({ name: creature.initialClip, billboard: true }));
  inst.BindWorld({ fx: world.fx, worldEvents: world.worldEvents, riftspawner: world.riftspawner });
  inst.AddSoundEmitter();

  // MakeCharacterPhysics is the definition's physics; RemovePhysicsColliders and the SANITY collision group follow.
  inst.setRotation(0);

  inst.animstate = new AnimPlayback(new Map(Object.entries(creature.clipSeconds)), name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(creature.initialClip, creature.initialLoop);
  // AnimState:SetMultColour(1, 1, 1, 0.5): the alpha is the sprite's opacity. UsePointFiltering is not ported.
  const [r, g, b, a] = creature.multColour;
  inst.sprite.setMultColour([r, g, b, a]);

  for (const tag of creature.tags) {
    inst.addTag(tag);
  }

  inst.getPlayers = world.getPlayers;
  inst.isPassableAtPoint = world.isPassableAtPoint;
  inst.world = CreateBrainWorld(inst, world);

  inst.HostileToPlayerTest = player => CLIENT_ShadowSubmissive_HostileToPlayerTest(inst, player);

  // locomotor must be constructed before the stategraph
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: { ignorecreep: true },
  });
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = dstUnitsToWorld(creature.walkspeed);
  inst.sounds = creature.sounds;

  const { spawnHornAttack } = world;
  inst.SpawnHornAttack = spawnHornAttack && (() => spawnHornAttack(inst.getPosition()));
  if (id === 'ruinsnightmare') {
    inst.SetStateGraph(entity => RuinsNightmareStateGraph(entity));
  } else {
    inst.SetStateGraph(entity => ShadowCreatureStateGraph(entity));
  }
  inst.SetBrain(entity => new NightmareCreatureBrain(entity));

  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanity.aura;

  addComponent(inst, 'health', Health).SetMaxHealth(creature.health);

  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(creature.combat.damage);
  combat.SetAttackPeriod(creature.combat.attackPeriod);
  combat.SetRetargetFunction(creature.combat.retargetPeriod, () => retargetfn(inst));

  addComponent(inst, 'shadowsubmissive', ShadowSubmissive);

  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable(CONFIG.loot.table);

  inst.ListenForEvent('attacked', (_inst, eventData) => OnAttacked(inst, eventData));
  inst.ListenForEvent('death', (_inst, eventData) => OnDeath(inst, eventData));

  followNightmarePhase(inst, world.getWatchWorldContent, (_inst, phase: WorldNightmarePhase) =>
    OnNightmareDawn(inst, phase === 'dawn'),
  );

  addComponent(inst, 'knownlocations', KnownLocations);

  creature.master_postinit?.(inst);

  return inst;
}

/** The Prefabs nightmarecreature.lua returns. */
export function nightmareCreaturePrefabs(
  world: NightmareCreatureWorld,
): Record<NightmareCreatureId, PrefabEntityDefinition<NightmareCreatureInstance>> {
  const define = (id: NightmareCreatureId): PrefabEntityDefinition<NightmareCreatureInstance> => ({
    fn: () => fn(world, id),
    assets: NIGHTMARECREATURE_ART[id],
    // fn SetMultColour(1, 1, 1, .5): each creature draws with its own colour and opacity.
    assetOptions: { colour: [1, 1, 1], opacity: 1 },
    physics: {
      // MakeCharacterPhysics(inst, 10, data.physics_rad or 1.5); RemovePhysicsColliders; SetCollisionGroup / CollidesWith(SANITY).
      make: (inst, radius) => {
        MakeCharacterPhysics(inst, 10, radius);
        RemovePhysicsColliders(inst);
        inst.physics.SetCollisionGroup(COLLISION.SANITY);
        inst.physics.CollidesWith(COLLISION.SANITY);
      },
      radius: data[id].physics_rad,
      followBody: true,
    },
    // A heading set before spawning is the transform's rotation, which SetRotation's facing follows.
    onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, 4),
  });
  return {
    crawlingnightmare: define('crawlingnightmare'),
    nightmarebeak: define('nightmarebeak'),
    ruinsnightmare: define('ruinsnightmare'),
  };
}

export const nightmareCreatureRegistration = {
  create: nightmareCreaturePrefabs,
  families: { nightmareCreatures: definePrefabIds(NIGHTMARECREATURE_IDS, true) },
};
