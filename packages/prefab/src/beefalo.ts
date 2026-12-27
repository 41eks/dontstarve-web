import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import {
  createRenderEffect,
  type ReadonlySignal,
  type WorldContentContext,
  type WorldPhase,
} from '@dontstarve-web/signals';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Beard, type BeardSave } from '../../componets/src/beard';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { ColourTweener } from '../../componets/src/colourtweener';
import { Follower } from '../../componets/src/follower';
import { DefaultSleepTest, DefaultWakeTest, Sleeper } from '../../componets/src/sleeper';
import { Inspectable } from '../../componets/src/inspectable';
import { Health } from '../../componets/src/health';
import type { LocoMotorPathfinder } from '../../componets/src/locomotor';
import { LocoMotor } from '../../componets/src/locomotor';
import { KnownLocations } from '../../componets/src/knownlocations';
import { HerdMember } from '../../componets/src/herdmember';
import { herdSpawn } from './herds';
import { PeriodicSpawner } from '../../componets/src/periodicspawner';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { BeefaloBrain, type BeefaloBrainInst } from '../../brains/src/beefalobrain';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import {
  CreateBeefaloStateGraph,
  type BeefaloStateGraph,
  type BeefaloStateName,
} from '../../stategraphs/src/SGBeefalo';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import {
  BEEFALO_CONFIG as CONFIG,
  type CanShaveTest as CanShaveTestFn,
  type CanSpawnPoop as CanSpawnPoopFn,
  type GetStatus as GetStatusFn,
  type OnResetBeard as OnResetBeardFn,
} from './generated/beefalo.schema';
import type { EntityPersistData } from './saveRecord';
import { animationLengths, isTimedArchive } from './animationTimings';
import type { SoundEmitter } from './soundEmitter';
import type { Hauntable } from '../../componets/src/hauntable';
import {
  AddHauntableCustomReaction,
  MakeCharacterPhysics,
  MakeHauntablePanic,
  MakeLargeBurnableCharacter,
  WORLD_SCALE,
} from './standardcomponents';
import type { FootstepWorld } from './worldtiledefs';
import type { PrefabWorldContext } from './worldContext';

export const BEEFALO_ID = CONFIG.prefab;

/** inst.sounds. */
const { sounds } = CONFIG;

/** beefalo.lua, beefalobrain.lua and SGBeefalo.lua; distances use this world's scale. */
export const BEEFALO_BEHAVIOR = {
  radius: CONFIG.physics.radius * WORLD_SCALE,
  walkSpeed: CONFIG.walkspeed * WORLD_SCALE,
  wanderDay: 20 * WORLD_SCALE,
  wanderNight: 5 * WORLD_SCALE,
  faceDistance: 4 * WORLD_SCALE,
  keepFaceDistance: 6 * WORLD_SCALE,
  poopMinSeconds: CONFIG.periodicspawner.randomTimes[0],
  poopMaxSeconds: CONFIG.periodicspawner.randomTimes[0] + CONFIG.periodicspawner.randomTimes[1],
  poopSpacing: CONFIG.periodicspawner.minimumSpacing * WORLD_SCALE,
  poopDensityRadius: CONFIG.periodicspawner.density[0] * WORLD_SCALE,
} as const;

/** TUNING.BEEFALO_BEARD_BITS / BEEFALO_HAIR_GROWTH_DAYS. */
export const BEEFALO_BEARD_BITS = CONFIG.beard.bits;
export const BEEFALO_HAIR_GROWTH_DAYS = CONFIG.beard.growthDays;
export const BEEFALO_PRIZE = CONFIG.beard.prize;

export interface BeefaloWorld extends Pick<WorldContentContext, 'getWatchWorldContent'>, FootstepWorld {
  clock: ReadonlySignal<{ phase: WorldPhase }>;
  /** Seconds from game time `now` to the world's next day boundary; the world owns the day length. */
  secondsUntilNextDay(now: number): number;
  /** beard.lua SpawnPrefab(prize) launched from the beefalo's position. */
  spawnPrize(prefab: string, count: number, position: THREE.Vector3): void;
  /** TheWorld.Pathfinder. */
  pathfinder: LocoMotorPathfinder;
  /** Whether a beefalo can stand here: on land and clear of colliders. */
  isWalkable(point: THREE.Vector3): boolean;
  constrainPosition(position: THREE.Vector3): void;
  /** Logical ground/pending manure positions for periodicspawner's density and spacing rules. */
  getPoopPositions(): Iterable<ReadonlyVector3>;
  spawnPoop(position: THREE.Vector3): void;
  /** math.random. */
  random?: () => number;
  /** SpawnPrefab of an fx.lua effect, for the despawn of a bonded beefalo. */
  fx?: PrefabWorldContext['fx'];
  /** SpawnPrefab, for herdmember's herd. */
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
}

/** The record saves from before the components saved themselves kept under `components.beefalo`; it loads once and is not written. */
export interface LegacyBeefaloSave {
  home: [number, number, number];
  knownlocations?: { locations: { name: string; x: number; y: number; z: number }[] };
  heading: number;
  poopRemainingSeconds: number;
  beard?: BeardSave;
}

export type BeefaloState = BeefaloStateName;

type BeefaloComponents = PrefabComponents & {
  locomotor: LocoMotor;
  knownlocations: KnownLocations;
  herdmember: HerdMember;
  periodicspawner: PeriodicSpawner;
  beard: Beard;
  sleeper: Sleeper;
  health: Health;
  hauntable: Hauntable;
  follower: Follower<PrefabInstance>;
  colourtweener: ColourTweener<BeefaloInstance>;
};

export const BEEFALO_HEALTH = CONFIG.health.max;

/** The source banks the stategraph's clips come from, first match wins, as the sprite factory merges them. */
const BEEFALO_BANKS = CONFIG.archives.flatMap(archive => (isTimedArchive(archive) ? [archive] : []));
const BEEFALO_CLIP_LENGTHS: ReadonlyMap<string, number> = new Map(
  BEEFALO_BANKS.flatMap(bank => [...animationLengths(bank)]).reverse(),
);

/** beefalo.lua: the fields it keeps on inst, and the engine's Physics and AnimState the stategraph and locomotor drive. */
export class BeefaloInstance extends PrefabInstance implements BeefaloBrainInst {
  declare readonly components: BeefaloComponents;
  declare SoundEmitter: SoundEmitter;
  declare sounds: typeof sounds;
  declare didalertnoise?: true;
  declare sg: BeefaloStateGraph;
  /** The brain's TheWorld: its day and its entity queries. */
  world!: BrainWorld;
  randomSource: () => number = Math.random;
  /** Lua 39 of beef_bell.lua and Lua 909: it leaves with its player, and stays bonded while it does. */
  _marked_for_despawn?: boolean;
  SetBeefBellOwner!: (bell: PrefabInstance | undefined, bell_user?: object) => readonly [boolean, string?];
  GetBeefBellOwner!: () => PrefabInstance | undefined;
  ClearBeefBellOwner!: () => void;
  _BellRemoveCallback!: () => void;
  /** inst.hairGrowthPending, set by OnHairGrowth. */
  hairGrowthPending = false;
  /** The engine's AnimState queue: the stategraph's animover/animqueueover come from game time, not from drawing. */
  readonly animstate: AnimPlayback;
  declare brain: BeefaloBrain | undefined;

  constructor() {
    super(BEEFALO_ID, new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }));
    this.animstate = new AnimPlayback(BEEFALO_CLIP_LENGTHS, event => this.PushEvent(event));
    this.AnimState.BindPlayback(this.animstate);
  }

  get state(): BeefaloState {
    return this.sg.stateName;
  }

  // conventions-allow instance-method: GetTime(), which the brain and its behaviours call on inst.
  getTime(): number {
    return GetTime();
  }
  // conventions-allow instance-method: math.random, which the brain's behaviours call on inst.
  random(): number {
    return this.randomSource();
  }

  /** Transform:SetRotation; Transform:SetSixFaced draws the heading with six facings. */
  // conventions-allow instance-method: the engine's Transform:SetRotation, which locomotor and FaceEntity call on inst.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, 6);
  }
}

/** OnResetBeard; brushable, domestication and skins are not ported. has_beard and the shaved build follow the beard's hairy memo. */
const OnResetBeard: OnResetBeardFn = inst => {
  if (inst.components.sleeper.IsAsleep()) {
    inst.sg.statemem.continuesleeping = true;
  }
  inst.sg.goToState('shaved');
};

/** Lua 168-190 */
function ClearBellOwner(inst: BeefaloInstance): void {
  // Lua 169-173: We're marked for despawning, so don't disconnect anything, in case we get saved for real i.e. when
  // despawning in caves.
  if (inst._marked_for_despawn) {
    return;
  }

  // Not ported (Lua 175): RemoveName; named is not ported.

  // Lua 177-178
  const bell_leader = inst.components.follower.leader;
  inst.RemoveEventCallback('onremove', inst._BellRemoveCallback, bell_leader);

  // Lua 180
  inst.components.follower.SetLeader(undefined);
  // Not ported (Lua 181-185): rideable:SetShouldSave, and the nocharring only a shadowbell sets.

  // Lua 187
  inst.persists = true;

  // Not ported (Lua 189): UpdateDomestication; a wild beefalo stays feral.
}

/** Lua 192-198 */
function GetBeefBellOwner(inst: BeefaloInstance): PrefabInstance | undefined {
  // Lua 193: Getting leader directly special case.
  const { leader } = inst.components.follower;
  return (leader?.components.inventoryitem?.GetGrandOwner() ?? undefined) as PrefabInstance | undefined;
}

/** Lua 200-228 */
function SetBeefBellOwner(
  inst: BeefaloInstance,
  bell: PrefabInstance | undefined,
  _bell_user: object | undefined,
): readonly [boolean, string?] {
  // Lua 201
  if (inst.components.follower.GetLeader() === undefined && bell?.components.leader !== undefined) {
    // Lua 202
    bell.components.leader.AddFollower(inst);
    // Not ported (Lua 203-212): rideable:SetShouldSave, and the shadowbell's bond past death.

    // Lua 214
    inst.ListenForEvent('onremove', inst._BellRemoveCallback, bell);

    // Lua 216
    inst.persists = false;
    // Not ported (Lua 217): UpdateDomestication; a wild beefalo stays feral.
    // Lua 218
    inst.components.knownlocations.ForgetLocation('herd');

    // Not ported (Lua 220-222): writeable:BeginWriting names the beefalo, and closing it unnamed ends the bond
    // (Lua 887-895); writeable and named are not ported.

    // Lua 224
    return [true];
  }
  // Lua 226
  return [false, 'ALREADY_USED'];
}

/** Lua 445-460 */
const CanShaveTest: CanShaveTestFn = (inst, shaver) => {
  // Lua 446-448
  if (inst.components.health.IsDead()) {
    return { ok: false };
  }

  // Lua 450
  if (inst.components.sleeper.IsAsleep()) {
    // Lua 451-456
    const partner = GetBeefBellOwner(inst);
    return partner === undefined || partner === shaver ? { ok: true } : { ok: false, reason: 'SOMEONEELSESBEEFALO' };
  }
  // Lua 458
  return { ok: false, reason: 'AWAKEBEEFALO' };
};

/** Lua 374-391; domestication is not ported. */
const GetStatus: GetStatusFn = (inst, viewer) => {
  // Lua 375-376: Getting leader directly special case.
  const { leader } = inst.components.follower;
  const is_holding_bell =
    leader?.components.inventoryitem !== undefined && leader.components.inventoryitem.GetGrandOwner() === viewer;

  // Lua 378-380
  if (inst.components.health.IsDead()) {
    return is_holding_bell ? 'DEAD_MYPARTNER' : 'DEAD';
  }

  // Lua 382-383
  if (leader !== undefined) {
    return is_holding_bell ? 'MYPARTNER' : 'FOLLOWER';
  }
  // Lua 385
  return inst.components.beard.bits.value === 0 ? 'NAKED' : undefined;
};

type SleepTestArgs = [inst: BeefaloInstance, cycle: Parameters<typeof DefaultSleepTest>[1]];

// Lua 897
const WAKE_TO_FOLLOW_DISTANCE = dstUnitsToWorld(15);
/** Lua 898-902 */
function ShouldWakeUp(...[inst, cycle]: SleepTestArgs): boolean {
  const { follower } = inst.components;
  return (
    DefaultWakeTest(inst, cycle) ||
    (follower.GetLeader() !== undefined && !follower.IsNearLeader(WAKE_TO_FOLLOW_DISTANCE))
  );
}

// Lua 904-905
const TWEEN_TARGET = [0, 0, 0, 1] as const;
const TWEEN_TIME = 13 * FRAMES;
/** Lua 906-911 */
function OnDespawnRequest(inst: BeefaloInstance): void {
  // Lua 907-908
  inst.worldServices?.fx?.spawn('spawn_fx_medium', inst.position.clone());
  // Lua 909
  inst._marked_for_despawn = true;
  // Lua 910
  inst.components.colourtweener.StartTween(TWEEN_TARGET, TWEEN_TIME, () => inst.remove());
}

// Lua 913
const SLEEP_NEAR_LEADER_DISTANCE = dstUnitsToWorld(10);
/** Lua 914-920; riding and hitching (Lua 915, 917) are not ported. */
function MountSleepTest(...[inst, cycle]: SleepTestArgs): boolean {
  const { follower } = inst.components;
  return (
    DefaultSleepTest(inst, cycle) &&
    (follower.GetLeader() === undefined || follower.IsNearLeader(SLEEP_NEAR_LEADER_DISTANCE))
  );
}

/** CanSpawnPoop; hitching and riding are not ported. */
const CanSpawnPoop: CanSpawnPoopFn = inst => !inst.components.health.IsDead();

/** The pristine tags of components that are not ported: their actions would find no component behind them. */
const UNPORTED_TAGS: readonly string[] = ['trader', 'saddleable', 'domesticatable', 'saltlicker'];

/** OnShaved: ApplyBuildOverrides, which the hairy memo below performs for the shaved build. */
function OnShaved(): void {}

/** OnHairGrowth; rideable's Buck is not ported. */
function OnHairGrowth(inst: BeefaloInstance): void {
  if (inst.components.beard.bits.value === 0) {
    inst.hairGrowthPending = true;
  }
}

/** A save from before the components saved themselves: its fields load into the components they belong to. */
function onload(inst: BeefaloInstance, data: EntityPersistData): void {
  const legacy = data.beefalo;
  if (!legacy) {
    return;
  }
  inst.setRotation(legacy.heading);
  if (!data.knownlocations) {
    inst.components.knownlocations.OnLoad(
      legacy.knownlocations ?? {
        locations: [{ name: 'herd', x: legacy.home[0], y: legacy.home[1], z: legacy.home[2] }],
      },
    );
  }
  if (!data.periodicspawner && legacy.poopRemainingSeconds > 0) {
    inst.components.periodicspawner.OnLoad({ time: legacy.poopRemainingSeconds });
  }
  if (!data.beard && legacy.beard) {
    inst.components.beard.OnLoad(legacy.beard);
  }
}

/** The brain's TheWorld: simutil.lua FindEntity / GetClosestInstWithTag over TheSim, and the map's IsAboveGroundAtPoint. */
function CreateBrainWorld(inst: BeefaloInstance, world: BeefaloWorld): BrainWorld {
  // Transform:GetWorldPosition of the searcher, which the brain passes as a BrainEntity.
  const origin = new THREE.Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return world.clock.value.phase === 'day';
    },
    // FindEntity skips the searcher and entities that are not visible, those in limbo among them.
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) => {
      const [first, second] = inst.TheSim.FindEntities(at(from), radius, tags);
      return first !== from ? first : second;
    },
    isAboveGroundAtPoint: (x, y, z) => {
      const point = new THREE.Vector3(x, y, z);
      world.constrainPosition(point);
      return point.x === x && point.z === z && world.isWalkable(point);
    },
  };
}

/** beefalo.lua beefalo(), as far as it is ported: a wild adult's beard, health, herd location, manure, locomotion, sleep, brain and stategraph. */
function fn(world: BeefaloWorld): BeefaloInstance {
  const random = world.random ?? Math.random;
  const inst = new BeefaloInstance();
  inst.AddSoundEmitter();
  // Lua 1071, 1077
  inst.AddDynamicShadow().SetSize(6, 2);
  inst.sounds = sounds;
  inst.BindWorld({
    fx: world.fx,
    getWatchWorldContent: world.getWatchWorldContent,
    groundMap: world.groundMap,
    groundCreep: world.groundCreep,
  });
  for (const tag of CONFIG.tags) {
    if (!UNPORTED_TAGS.includes(tag)) {
      inst.addTag(tag);
    }
  }
  inst.setRotation(0);

  const beard = addComponent(inst, 'beard', Beard, {
    secondsUntilNextDay: now => world.secondsUntilNextDay(now),
    spawnPrize: (prefab, count, point) => world.spawnPrize(prefab, count, new THREE.Vector3(point.x, point.y, point.z)),
  });
  beard.SetBits(BEEFALO_BEARD_BITS);
  beard.SetDaysGrowth(CONFIG.beard.daysgrowth);
  beard.onreset = () => OnResetBeard(inst);
  beard.canshavetest = (_inst, shaver) => CanShaveTest(inst, shaver);
  beard.prize = BEEFALO_PRIZE;
  beard.AddCallback(0, OnShaved);
  beard.AddCallback(BEEFALO_HAIR_GROWTH_DAYS, () => OnHairGrowth(inst));
  // RemoveTag("has_beard") in OnResetBeard and OnLoadPostPass, and ApplyBuildOverrides' shaved build: both
  // follow whether the beard has bits.
  inst.onRemove(
    createRenderEffect(() => {
      const hairy = beard.hairy.get();
      if (hairy) {
        inst.addTag('has_beard');
      } else {
        inst.removeTag('has_beard');
      }
      inst.sprite.setBuildArchive(hairy ? BEEFALO_BUILD : BEEFALO_SHAVED_BUILD);
    }),
  );

  // The OnDeath and OnHealthDelta listeners are for death, loot and the rider, which are not ported.
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(BEEFALO_HEALTH);
  health.nofadeout = true;
  health.StartRegen(CONFIG.health.regen, CONFIG.health.period);

  addComponent(inst, 'inspectable', Inspectable).getstatus = (_inst, viewer) => GetStatus(inst, viewer);

  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 1180-1182. Not ported (Lua 1179, 1184): leader, and OnNewTarget; nothing gives a beefalo a combat target.
  const follower = addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) =>
    inst.IsNear(leader, distance),
  );
  follower.maxfollowtime = CONFIG.follower.maxfollowtime;
  follower.canaccepttarget = CONFIG.follower.canaccepttarget;

  //Herdmember component is ONLY used when feral; domestication is not ported.
  addComponent(inst, 'herdmember', HerdMember, herdSpawn(world.spawnPrefab)).Enable(true);

  const periodicspawner = addComponent(
    inst,
    'periodicspawner',
    PeriodicSpawner,
    () => {
      if (!CanSpawnPoop(inst)) {
        return { spawned: false };
      }
      // SetPrefab("poop"): it drops a body length behind the beefalo.
      const heading = THREE.MathUtils.degToRad(inst.transform.rotation);
      const position = inst.position
        .clone()
        .add(new THREE.Vector3(-Math.cos(heading) * WORLD_SCALE, 0, Math.sin(heading) * WORLD_SCALE));
      world.constrainPosition(position);
      world.spawnPoop(position);
      return { spawned: true };
    },
    random,
    () => world.getPoopPositions(),
  );
  periodicspawner.SetRandomTimes(...CONFIG.periodicspawner.randomTimes);
  periodicspawner.SetDensityInRange(BEEFALO_BEHAVIOR.poopDensityRadius, CONFIG.periodicspawner.density[1]);
  periodicspawner.SetMinimumSpacing(BEEFALO_BEHAVIOR.poopSpacing);
  periodicspawner.Start();

  // Lua 1218: MakeLargeBurnableCharacter(inst, "beefalo_body")
  MakeLargeBurnableCharacter(inst, 'beefalo_body');

  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
    pathfinder: world.pathfinder,
  });
  locomotor.walkspeed = BEEFALO_BEHAVIOR.walkSpeed;
  locomotor.runspeed = CONFIG.runspeed * WORLD_SCALE;

  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, random);
  sleeper.SetResistance(CONFIG.sleepResistance);
  sleeper.sleeptestfn = (_inst, cycle) => MountSleepTest(inst, cycle);
  sleeper.waketestfn = (_inst, cycle) => ShouldWakeUp(inst, cycle);

  // Lua 1260-1261
  inst.ListenForEvent('despawn', () => OnDespawnRequest(inst));
  inst.ListenForEvent('stopfollowing', () => ClearBellOwner(inst));

  // Lua 1282
  addComponent(inst, 'colourtweener', ColourTweener<BeefaloInstance>);

  // Lua 1286-1287
  MakeHauntablePanic(inst);
  AddHauntableCustomReaction(inst, () => CustomOnHaunt(inst), true, false, true);

  // Lua 1296-1298, 1305-1307
  inst.SetBeefBellOwner = (bell, bell_user) => SetBeefBellOwner(inst, bell, bell_user);
  inst.GetBeefBellOwner = () => GetBeefBellOwner(inst);
  inst.ClearBeefBellOwner = () => ClearBellOwner(inst);
  inst._BellRemoveCallback = () => ClearBellOwner(inst);

  inst.randomSource = random;
  inst.SetStateGraph(host => CreateBeefaloStateGraph(host));
  inst.sg.goToState(CONFIG.initialState);
  inst.world = CreateBrainWorld(inst, world);
  inst.SetBrain(beefalo => new BeefaloBrain(beefalo, WORLD_SCALE));

  inst.OnLoad = onload;
  inst.onRemove(() => {
    inst.animstate.dispose();
  });
  return inst;
}

/** beefalo.lua CustomOnHaunt: a haunted beefalo tries to drop manure. */
function CustomOnHaunt(inst: BeefaloInstance): boolean {
  inst.components.periodicspawner.TrySpawn();
  return true;
}

/** The engine's physics step: the beefalo follows its body. Its locomotor and brain update themselves. */
function OnUpdate(inst: BeefaloInstance, world: BeefaloWorld): void {
  if (inst.status.value !== 'active') {
    return;
  }
  const body = inst.physicsBody;
  if (body) {
    const position = new THREE.Vector3(body.position.x, 0, body.position.z);
    world.constrainPosition(position);
    inst.setPosition(position.x, 0, position.z);
    if (body.position.x !== position.x || body.position.z !== position.z) {
      body.position.x = position.x;
      body.position.z = position.z;
      body.aabbNeedsUpdate = true;
    }
  }
}

/** AnimState:SetBuild names; the shaved build replaces the whole hairy build while hair regrows. */
export const BEEFALO_BUILD = CONFIG.build;
export const BEEFALO_SHAVED_BUILD = CONFIG.shavedBuild;
/**
 * beefalo.lua SetBank("beefalo") over its basic, actions, domestic and quirky ANIM archives, with both builds it switches
 * between, and Hide("HEAT"). Its six faces are the clips' facings, mirrored for the left-hand ones.
 */
export const BEEFALO_ART = {
  animationArchive: BEEFALO_BANKS[0],
  extraAnimationArchives: BEEFALO_BANKS.slice(1),
  buildArchives: [BEEFALO_BUILD, BEEFALO_SHAVED_BUILD],
  bank: CONFIG.bank,
  hiddenLayers: [...CONFIG.hiddenLayers],
};

/** The Prefab beefalo.lua returns, drawn from its shared archive over its hairy and shaved builds. */
export function beefaloPrefabs(
  world: BeefaloWorld,
): Readonly<Record<typeof BEEFALO_ID, PrefabEntityDefinition<BeefaloInstance>>> {
  return {
    [BEEFALO_ID]: {
      fn: position => {
        const inst = fn(world);
        const placed = new THREE.Vector3(position.x, 0, position.z);
        world.constrainPosition(placed);
        inst.copyPosition(placed);
        return inst;
      },
      assets: BEEFALO_ART,
      // Lua 1282: OnDespawnRequest's colourtweener blackens the one beefalo that leaves.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      // MakeCharacterPhysics
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
      },
      onSpawned: inst => {
        // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
        inst.setRotation(inst.transform.rotation);
        inst.StartUpdatingComponent({ OnUpdate: () => OnUpdate(inst, world) });
      },
    },
  };
}

export const beefaloRegistration = {
  create: beefaloPrefabs,
  families: { beefalos: definePrefabIds([BEEFALO_ID], true) },
};
