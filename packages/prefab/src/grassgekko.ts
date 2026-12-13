import { Vector3 } from 'three';
import { SpriteState } from '@dontstarve-web/display';
import {
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type WorldPhase,
} from '@dontstarve-web/signals';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { GrassGekkoBrain } from '../../brains/src/grassgekkobrain';
import { AnimState } from '../../componets/src/animstate';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import { Hauntable } from '../../componets/src/hauntable';
import { Health, PLANTMOB_FIRE_DAMAGE_SCALE } from '../../componets/src/health';
import { HerdMember } from '../../componets/src/herdmember';
import { herdSpawn } from './herds';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { PlayerProx } from '../../componets/src/playerprox';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import {
  GrassGekkoStateGraph,
  type GrassGekkoPlayer,
  type GrassGekkoStateInst,
} from '../../stategraphs/src/SGgrassgekko';
import { addComponent } from './components';
import { GRASSGEKKO_CONFIG as CONFIG, type OnLoad as OnLoadCallback } from './generated/grassgekko.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, MakeSmallFreezableCharacter, WORLD_SCALE } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

export const GRASSGEKKO_ID = CONFIG.prefab;

/** TheWorld, AllPlayers and SpawnPrefab as grassgekko.lua and its brain reach them. */
export type GrassGekkoWorld = Pick<PrefabWorldContext, 'scheduler' | 'physics' | 'pathfinder'> & {
  getWatchWorldContent: GetWatchWorldContent;
  componentUpdates?: ComponentUpdates;
  fx?: Pick<import('./world_fx').WorldFx, 'shatter'>;
  /** AllPlayers. */
  getPlayers(): readonly PrefabInstance[];
  /** Map:IsAboveGroundAtPoint, for the brain's Wander. */
  isWalkable(position: Vector3): boolean;
  spawnLoot: LootSpawn;
  /** SpawnPrefab, for herdmember's herd. */
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
};

const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
/** Asset("ANIM", "anim/grassgecko.zip"), and frozen.zip for the frozen states' swap_frozen symbol. */
export const GRASSGEKKO_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.build, 'frozen.zip'],
  bank: CONFIG.bank,
};
SetSharedLootTable(
  CONFIG.prefab,
  CONFIG.loot.map(({ prefab, chance }) => [prefab, chance]),
);

/** tuning.lua HAUNT_CHANCE_ALWAYS. */
const HAUNT_CHANCE_ALWAYS = 1;

type GrassGekkoComponents = PrefabInstance['components'] & {
  timer: Timer;
  inspectable: Inspectable;
  health: Health;
  combat: Combat;
  lootdropper: LootDropper;
  playerprox: PlayerProx<GrassGekkoInstance, PrefabInstance>;
  knownlocations: KnownLocations;
  herdmember: HerdMember;
  sleeper: Sleeper;
  locomotor: LocoMotor;
  burnable: Burnable;
  propagator: Propagator;
  freezable: Freezable;
  hauntable: Hauntable;
};

/**
 * grassgekko.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. Not
 * ported: DynamicShadow, drownable, the
 * burning character fx and the grassgekkoherd / grassgekkocorpse prefabs.
 */
export class GrassGekkoInstance extends PrefabInstance implements GrassGekkoStateInst {
  declare readonly components: GrassGekkoComponents;
  declare sg: ReturnType<typeof GrassGekkoStateGraph>;
  declare brain: GrassGekkoBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimState;
  hasTail = true;
  tailGrowthPending?: boolean;
  last_sleep_time?: number;
  last_wake_time?: number;
  nap_interval = 0;
  nap_length = 0;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** TheWorld.state.israining. */
  preciptype?: ReadonlySignal<'none' | 'rain' | 'snow'>;
  getPlayers!: GrassGekkoWorld['getPlayers'];
  erosion?: ErodeAway;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return this.GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:GetNearestPlayer over AllPlayers, read by the emerge state.
  GetNearestPlayer(): GrassGekkoPlayer | undefined {
    let closest: PrefabInstance | undefined,
      rangesq = Infinity;
    for (const player of this.getPlayers()) {
      if (player.IsVisible()) {
        const distsq = player.getPosition().distanceToSquared(this.position);
        if (distsq < rangesq) {
          rangesq = distsq;
          closest = player;
        }
      }
    }
    return closest;
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; deathloothandler is not ported.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation drives the source's four facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/** GetRandomWithVariance(baseval, randomval). */
const GetRandomWithVariance = (inst: GrassGekkoInstance, base: number, variance: number) =>
  base + (inst.random() * 2 * variance - variance);
/** math.random(m, n): an integer from m to n. */
const randomInt = (inst: GrassGekkoInstance, [m, n]: readonly [number, number]) =>
  Math.floor(inst.random() * (n - m + 1)) + m;

const ontimerdone = luaFunction('ontimerdone', (inst: GrassGekkoInstance, data: { name: string }): void => {
  if (data.name === 'growTail') {
    inst.tailGrowthPending = true;
  }
});

/** SleepTest: no follower, rainimmunity or combat target is ported beyond combat.target. */
const SleepTest = luaFunction('SleepTest', (inst: GrassGekkoInstance): true | undefined => {
  if (
    inst.components.combat.target !== undefined ||
    inst.components.playerprox.IsPlayerClose() ||
    inst.preciptype?.value === 'rain'
  ) {
    return undefined;
  }
  if (
    !inst.sg.hasStateTag('busy') &&
    (inst.last_wake_time === undefined || inst.GetTime() - inst.last_wake_time >= inst.nap_interval)
  ) {
    inst.nap_length = randomInt(inst, CONFIG.catnap.length);
    inst.last_sleep_time = inst.GetTime();
    return true;
  }
  return undefined;
});

const WakeTest = luaFunction('WakeTest', (inst: GrassGekkoInstance): true | undefined => {
  if (
    inst.last_sleep_time === undefined ||
    inst.GetTime() - inst.last_sleep_time >= inst.nap_length ||
    inst.preciptype?.value === 'rain'
  ) {
    inst.nap_interval = randomInt(inst, CONFIG.catnap.interval);
    inst.last_wake_time = inst.GetTime();
    return true;
  }
  return undefined;
});

const OnLoad: OnLoadCallback = luaFunction('OnLoad', (prefab: PrefabInstance, _data: EntityPersistData): void => {
  const inst = prefab as GrassGekkoInstance;
  if (inst.components.timer.TimerExists('growTail')) {
    inst.hasTail = false;
    inst.AnimState.Hide('tail');
  }
});

/** fn's playerprox:SetOnPlayerNear callback. */
const onnear = luaFunction('function@133', (inst: GrassGekkoInstance): void => {
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
});

/** The brain's TheWorld: simutil.lua FindEntity and GetClosestInstWithTag over TheSim, and the walkable ground. */
function CreateBrainWorld(inst: GrassGekkoInstance, world: GrassGekkoWorld, cycle?: ReadonlySignal<WorldPhase>) {
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return cycle ? cycle.value === 'day' : true;
    },
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) => {
      const [first, second] = inst.TheSim.FindEntities(at(from), radius, tags);
      return first !== from ? first : second;
    },
    isAboveGroundAtPoint: (x, y, z) => world.isWalkable(new Vector3(x, y, z)),
  } satisfies BrainWorld;
}

/** Each frame while awake: the brain and the locomotor; the physics binding moves the gekko with its body. */
function OnUpdate(inst: GrassGekkoInstance, dt: number): void {
  if (inst.status.value !== 'active' || inst.components.health.IsDead()) {
    return;
  }
  inst.brain?.tick(inst.GetTime());
  inst.components.locomotor.update(dt);
}

/** grassgekko.lua fn on the master sim, in its order. */
function fn(world: GrassGekkoWorld, position: ReadonlyVector3, sprites: { readonly archives: unknown }) {
  const { scheduler } = world;
  if (!scheduler) {
    throw new Error('grassgekko needs the world scheduler');
  }
  const inst = new GrassGekkoInstance(
    GRASSGEKKO_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindScheduler(scheduler);
  inst.AddSoundEmitter();
  // DynamicShadow:SetSize is not ported. Transform:SetFourFaced.
  inst.setRotation(0);
  // MakeCharacterPhysics is the definition's physics. SetBank / SetBuild are the definition's assets; the layers and
  // symbols AnimState declares (Hide("tail"), swap_frozen) are drawn from inst.AnimState.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimState(scheduler, LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name);

  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  const cleanup = (stop: () => void) => inst.onRemove(stop);
  inst.getPlayers = world.getPlayers;
  inst.preciptype = world.getWatchWorldContent?.(WorldContentKey.PrecipType, cleanup);
  inst.world = CreateBrainWorld(inst, world, world.getWatchWorldContent?.(WorldContentKey.Cycle, cleanup));

  addComponent(inst, 'timer', Timer, scheduler);
  inst.hasTail = true;
  inst.ListenForEvent('timerdone', (_inst, data) => ontimerdone(inst, data as { name: string }));

  addComponent(inst, 'inspectable', Inspectable);

  const health = addComponent(inst, 'health', Health, undefined, scheduler);
  health.SetMaxHealth(CONFIG.health);
  health.fire_damage_scale = PLANTMOB_FIRE_DAMAGE_SCALE;

  addComponent(inst, 'combat', Combat, () => inst.getTime()).SetHurtSound(CONFIG.hurtSound);

  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable(CONFIG.prefab);

  const playerprox = addComponent(
    inst,
    'playerprox',
    PlayerProx<GrassGekkoInstance, PrefabInstance>,
    world.getWatchWorldContent,
  );
  const [near, far] = CONFIG.playerprox;
  playerprox.SetDist(near * WORLD_SCALE, far * WORLD_SCALE);
  playerprox.SetOnPlayerNear(onnear);

  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'herdmember', HerdMember, herdSpawn(world.spawnPrefab)).SetHerdPrefab(CONFIG.herdPrefab);

  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.testperiod = GetRandomWithVariance(inst, CONFIG.sleepTestPeriod.base, CONFIG.sleepTestPeriod.variance);
  inst.last_sleep_time = undefined;
  inst.last_wake_time = inst.GetTime();
  inst.nap_interval = randomInt(inst, CONFIG.catnap.interval);
  inst.nap_length = randomInt(inst, CONFIG.catnap.length);
  sleeper.SetWakeTest(() => WakeTest(inst) === true);
  sleeper.SetSleepTest(() => SleepTest(inst) === true);

  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: 0.15 * WORLD_SCALE,
    pathfinder: world.pathfinder,
  });
  locomotor.runspeed = CONFIG.runspeed * WORLD_SCALE;
  locomotor.walkspeed = CONFIG.walkspeed * WORLD_SCALE;

  // MakeSmallBurnableCharacter(inst, "grassgecko_body", FX_OFFSET) and its MakeSmallPropagator; the burning
  // character fx is not ported, so the burnable spawns none.
  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  burnable.SetFXLevel(CONFIG.burnable.fxLevel);
  burnable.SetBurnTime(6);
  burnable.canlight = false;
  burnable.AddBurnFX('character', { x: 1, y: 0, z: 1 }, CONFIG.burnable.symbol);
  addComponent(
    inst,
    'propagator',
    Propagator,
    CONFIG.propagator,
    range => inst.TheSim.FindEntities(inst.position, range, undefined, PROPAGATOR_CANT_TAGS),
    WORLD_SCALE,
    scheduler,
    world.getWatchWorldContent,
  ).acceptsheat = false;
  MakeSmallFreezableCharacter(inst, { scheduler, fx: world.fx });
  burnable.SetBurnTime(CONFIG.burnable.burnTime);

  inst.SetBrain(entity => new GrassGekkoBrain(entity));
  inst.SetStateGraph(entity => GrassGekkoStateGraph(entity, scheduler));
  inst.sg.mem.burn_on_electrocute = true;

  // MakeHauntablePanicAndIgnite(inst): the ignite branch is commented out in the source.
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.panicable = CONFIG.hauntable.panicable;
  hauntable.SetCooldown(CONFIG.hauntable.cooldown);
  hauntable.SetOnHauntFn(() => {
    if (inst.random() <= HAUNT_CHANCE_ALWAYS) {
      hauntable.Panic(CONFIG.hauntPanicTime);
      return true;
    }
    return false;
  });

  inst.OnLoad = OnLoad;

  // health.lua SetVal: a dead gekko that is not a corpse erodes away after two seconds.
  const erosion = new ErodeAway(
    scheduler,
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
  );
  inst.erosion = erosion;
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    erosion.start(2);
  });
  inst.onRemove(() => erosion.dispose());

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
          inst.sg.pause();
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.sg.resume();
          inst.animstate.resume();
        }
      });
    }),
  );
  if (world.componentUpdates) {
    inst.onRemove(world.componentUpdates.register({ OnUpdate: dt => OnUpdate(inst, dt) }));
  }
  return inst;
}

/** Prefab("grassgekko", fn, assets). */
export function grassGekkoPrefabs(
  world: GrassGekkoWorld,
): Record<typeof GRASSGEKKO_ID, PrefabEntityDefinition<GrassGekkoInstance>> {
  return {
    [GRASSGEKKO_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: GRASSGEKKO_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const grassGekkoRegistration = {
  create: grassGekkoPrefabs,
  families: { grassGekkos: definePrefabIds([GRASSGEKKO_ID], true) },
};
