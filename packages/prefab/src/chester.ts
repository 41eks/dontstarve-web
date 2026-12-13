import { Vector3 } from 'three';
import { FACING } from '@dontstarve-web/animation/facing';
import { SpriteState, type PrefabDisplay, type SpriteResources, type VfxJson } from '@dontstarve-web/display';
import {
  createMemo,
  createRenderEffect,
  createSignal,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type WorldPhase,
} from '@dontstarve-web/signals';
import {
  StorageSlot,
  type InventoryStore,
  type ItemSlot,
  type InventoryStack,
  type ItemEntity,
} from '@dontstarve-web/inventory';
import { AnimState } from '../../componets/src/animstate';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { Container } from '../../componets/src/container';
import { ContainerProxy } from '../../componets/src/container_proxy';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import type { Freezable } from '../../componets/src/freezable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable, HAUNT_COOLDOWN_SMALL } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor, type LocoMotorPathfinder } from '../../componets/src/locomotor';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import {
  DefaultSleepTest,
  DefaultWakeTest,
  StandardSleepChecks,
  StandardWakeChecks,
  Sleeper,
} from '../../componets/src/sleeper';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { ChesterBrain, type ChesterBrainInst } from '../../brains/src/chesterbrain';
import { CreateChesterGraph, type ChesterGraph } from '../../stategraphs/src/SGchester';
import { addComponent, removeComponent } from './components';
import { isIrreplaceable } from './containers';
import { CHESTER_CONFIG as CONFIG } from './generated/chester.schema';
import type * as Lua from './generated/chester.schema';
import {
  createArchiveEntity,
  POPULATING,
  PrefabInstance,
  type PrefabEntityDefinition,
  type PrefabEntityManager,
  type EntityTask,
} from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeCharacterPhysics, WORLD_SCALE } from './standardcomponents';
import type { SoundEmitter } from './soundEmitter';
import type { HeldEntityRecord } from './saveRecord';

export const CHESTER_ID = CONFIG.prefab;
export const SHADOW_CONTAINER_ID = 'shadow_container';
export const CHESTER_SKINS = Object.keys(CONFIG.skins);
export type ChesterState = keyof typeof CONFIG.variants;
const SWIRL = 'shadow_chester_swirl_fx';
const SHOWN = createSignal(true);
const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
const LIGHT_LENGTHS = new Map<string, number>(Object.entries(CONFIG.light.clipSeconds));
const SHADOW_BREATH_LENGTHS = new Map<string, number>(Object.entries(CONFIG.shadowBreath.clipSeconds));

interface FrostBreath {
  lasttime?: number;
  count: number;
  task?: EntityTask;
  stopAnimOver: () => void;
  emissions: Set<PrefabInstance>;
}

interface ShadowBreathPool {
  invalid: boolean;
  readonly free: ShadowBreathFx[];
}

interface ShadowBreath {
  pool: ShadowBreathPool;
  task?: EntityTask;
  task2?: EntityTask;
}

class ShadowBreathFx extends PrefabInstance {
  declare pool: ShadowBreathPool;
  anchor?: ReturnType<SpriteState['followSymbol']>;
}

const FROST_VFX: VfxJson = {
  emitters: [
    {
      texture: 'fx/frostbreath.tex',
      maxParticles: 64,
      maxLifetime: 2.5,
      blendMode: 'premultiplied',
      uvFrameWidth: 1,
      sortOffset: 1,
      colourEnvelope: [
        [0, [1, 1, 1, 0]],
        [0.1, [1, 1, 1, 128 / 255]],
        [0.3, [1, 1, 1, 64 / 255]],
        [1, [1, 1, 1, 0]],
      ],
      scaleEnvelope: [
        [0, [0.4, 0.4]],
        [1, [3, 3]],
      ],
      particlesPerSecond: 0,
      // The shared emitter keeps one unit in its accumulator at the tick boundary.
      initialCount: 2,
      sphereRadius: 0.05,
      velocity: [0, 0.005, 0],
      velocitySpread: [0, 0, 0],
      lifetime: [0.9, 0.1],
    },
  ],
};
const DOWN_FACING_ANIMS = [
  'open',
  'idle_loop_open',
  'closed',
  'hit',
  'sleep_pre',
  'sleep_loop',
  'sleep_pst',
  'death',
  'transition',
] as const;
const SIDE_FACING_ANIMS = ['chomp', 'lick'] as const;

type Storage = Container<InventoryStack, ItemEntity, ItemSlot>;
type ChesterLeader = PrefabInstance & {
  MorphShadowEyebone?(): void;
  MorphSnowEyebone?(): void;
  MorphNormalEyebone?(): void;
};

export interface ChesterWorld {
  scheduler: GameTimeScheduler;
  componentUpdates: ComponentUpdates;
  getWatchWorldContent: GetWatchWorldContent;
  pathfinder?: LocoMotorPathfinder;
  isWalkable(point: Vector3): boolean;
  isPassable(point: Vector3): boolean;
  isCave?: boolean;
  isInLight?(point: Vector3): boolean;
  inventory: Pick<InventoryStore, 'registerContainer' | 'unregisterContainer' | 'transfer' | 'DropItem'>;
  spawnItem(state: InventoryStack): ItemEntity;
  restoreItem(record: HeldEntityRecord): ItemEntity;
  getShadowContainer(): ShadowContainerInstance;
  mountFx(display: PrefabDisplay): void;
  onContainerInteraction?(change: {
    buildId: string;
    isOpen: boolean;
    model: import('three').Group;
    containerId?: string;
  }): void;
  playFootstep?(inst: ChesterInstance): void;
  random?: () => number;
}

export class ShadowContainerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { container: Storage };
}

/** TheWorld:GetPocketDimensionContainer("shadow"), shared by both world proxy prefabs. */
export function getShadowContainer(
  prefabs: Pick<PrefabEntityManager<string, PrefabInstance>, 'instances' | 'spawnAs'>,
) {
  const existing = [...prefabs.instances(SHADOW_CONTAINER_ID)].find(inst => inst instanceof ShadowContainerInstance);
  return existing ?? prefabs.spawnAs(ShadowContainerInstance, SHADOW_CONTAINER_ID, new Vector3());
}

export class ChesterInstance extends PrefabInstance implements ChesterBrainInst {
  declare readonly components: PrefabInstance['components'] & {
    burnable: Burnable;
    combat: Combat;
    container?: Storage;
    container_proxy: ContainerProxy<Storage>;
    follower: Follower<ChesterLeader>;
    freezable?: Freezable;
    health: Health;
    inspectable: Inspectable;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    propagator: Propagator;
    sleeper: Sleeper;
    hauntable: Hauntable;
  };
  declare sg: ChesterGraph;
  declare brain: ChesterBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  readonly sounds = CONFIG.sounds;
  readonly animstate: AnimState;
  readonly chesterWorld: ChesterWorld;
  readonly sprites: SpriteResources;
  world!: BrainWorld;
  _chesterstate: ChesterState = 'NORMAL';
  readonly _isfullmoon;
  stopWatchingMoon?: () => void;
  frostbreath?: FrostBreath;
  shadowbreath?: ShadowBreath;
  SetBuild!: (inst: ChesterInstance) => void;
  MorphChester?: (inst: ChesterInstance) => void;
  SpawnSwirl!: (inst: ChesterInstance) => ChesterSwirl;
  SpawnTransitionLight!: (inst: ChesterInstance) => { TurnOff(): void };
  SpawnTransformFx!: () => void;
  PlayFootstep!: () => void;

  constructor(world: ChesterWorld, sprites: SpriteResources) {
    super(CHESTER_ID, new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }));
    this.chesterWorld = world;
    this.sprites = sprites;
    this.BindScheduler(world.scheduler);
    this.animstate = new AnimState(world.scheduler, LENGTHS, name => this.PushEvent(name));
    this.AnimState.BindPlayback(this.animstate);
    this._isfullmoon = world.getWatchWorldContent(WorldContentKey.Moon, stop => this.onRemove(stop));
  }

  // conventions-allow instance-method: GetTime(), which the brain reads on its inst.
  getTime(): number {
    return this.GetTime();
  }

  // conventions-allow instance-method: math.random, also read by the brain's behaviours.
  random(): number {
    return this.chesterWorld.random?.() ?? Math.random();
  }

  // conventions-allow instance-method: Transform:SetRotation with SetFourFaced, also called by LocoMotor.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

function ShouldWakeUp(inst: ChesterInstance, phase: WorldPhase): boolean {
  const { isCave, isInLight } = inst.chesterWorld;
  const awake = isCave
    ? StandardWakeChecks(inst) || (phase !== 'night' && isInLight?.(inst.getPosition()) === true)
    : DefaultWakeTest(inst, phase);
  return awake || !inst.components.follower.IsNearLeader(CONFIG.followerDistance.wake * WORLD_SCALE);
}

function ShouldSleep(inst: ChesterInstance, phase: WorldPhase): boolean {
  const { isCave, isInLight } = inst.chesterWorld;
  const asleep = isCave
    ? StandardSleepChecks(inst) && phase === 'night' && !isInLight?.(inst.getPosition())
    : DefaultSleepTest(inst, phase);
  return (
    asleep &&
    !inst.sg.hasStateTag('open') &&
    inst.components.follower.IsNearLeader(CONFIG.followerDistance.sleep * WORLD_SCALE) &&
    inst._isfullmoon.value.phase !== 'full'
  );
}

function ShouldKeepTarget(): boolean {
  return false;
}

const OnOpen: Lua.OnOpen = inst => {
  if (!inst.components.health.IsDead()) {
    inst.sg.goToState('open');
  }
};

const OnClose: Lua.OnClose = inst => {
  if (!inst.components.health.IsDead() && inst.sg.stateName !== 'transition' && !inst.sg.hasStateTag('electrocute')) {
    inst.sg.statemem.closing = true;
    inst.sg.goToState('close');
  }
};

function OnStopFollowing(inst: ChesterInstance): void {
  inst.removeTag('companion');
}

function OnStartFollowing(inst: ChesterInstance): void {
  inst.addTag('companion');
}

/** chester.lua:104, applied when the morph or the engine's assigned skin changes. */
const SetBuild: Lua.SetBuild = inst => {
  const state = inst._chesterstate;
  const skin = inst.skinId && CONFIG.skins[inst.skinId as keyof typeof CONFIG.skins];
  for (const symbol of CONFIG.skinSymbols) {
    inst.AnimState.ClearOverrideSymbol(symbol);
  }
  inst.AnimState.SetBuild(CONFIG.variants[skin ? 'NORMAL' : state].build);
  if (skin) {
    const suffix = state === 'NORMAL' ? '' : `_${state.toLowerCase()}`;
    for (const symbol of CONFIG.skinSymbols) {
      inst.AnimState.OverrideSymbol(symbol, skin, symbol + suffix);
    }
  }
  if (state === 'SHADOW') {
    inst.AnimState.AddOverrideBuild('tophat_fx.zip');
  } else {
    inst.AnimState.ClearOverrideBuild('tophat_fx.zip');
  }
};

function GetBreathAnimFacing(inst: ChesterInstance): 'down' | 'side' | undefined {
  for (const clip of DOWN_FACING_ANIMS) {
    if (inst.AnimState.IsCurrentAnimation(CONFIG.clips[clip].name)) {
      return 'down';
    }
  }
  for (const clip of SIDE_FACING_ANIMS) {
    if (inst.AnimState.IsCurrentAnimation(CONFIG.clips[clip].name)) {
      return 'side';
    }
  }
  return undefined;
}

function EmitFrost(inst: ChesterInstance, frostbreath: FrostBreath): void {
  const facing = GetBreathAnimFacing(inst);
  if (inst.status.value === 'active') {
    for (const symbol of ['breath_left', 'breath_right']) {
      const child = new PrefabInstance('frostbreath', new SpriteState({ name: '' }), undefined, inst.status);
      child.persists = false;
      child.addTag('FX');
      child.BindScheduler(inst.chesterWorld.scheduler);
      inst.AddChild(child);
      const sortOffset = facing === 'down' || symbol === 'breath_right' ? 1 : -1;
      const follower = inst.sprite.followSymbol(symbol, inst.random() * 20 - 10, inst.random() * 15 - 10, {
        emitters: FROST_VFX.emitters.map(emitter => ({ ...emitter, sortOffset })),
      });
      frostbreath.emissions.add(child);
      child.onRemove(() => {
        follower.remove();
        frostbreath.emissions.delete(child);
      });
      child.DoTaskInTime(2.5, () => child.remove());
    }
  }
  if (--frostbreath.count <= 0) {
    frostbreath.task?.Cancel();
    frostbreath.task = undefined;
  }
}

function DoFrostBreath(inst: ChesterInstance): void {
  const frostbreath = inst.frostbreath;
  if (!frostbreath || inst.status.value !== 'active') {
    return;
  }
  const delay = inst.AnimState.IsCurrentAnimation(CONFIG.clips.idle_loop.name)
    ? inst.random() + 2
    : inst.AnimState.IsCurrentAnimation(CONFIG.clips.idle_loop_open.name)
      ? inst.random() * 0.5 + 0.25
      : 0;
  const now = inst.GetTime();
  if (delay > 0 && frostbreath.lasttime !== undefined && now < frostbreath.lasttime + delay) {
    return;
  }
  frostbreath.lasttime = delay > 0 ? now : undefined;
  frostbreath.task?.Cancel();
  frostbreath.count = inst.hasTag('moving') ? 2 + Math.floor(inst.random() * 2) : 1;
  frostbreath.task = inst.DoPeriodicTask(
    (4 + Math.floor(inst.random() * 2)) / 30,
    host => EmitFrost(host, frostbreath),
    0,
  );
}

function EnableFrostBreath(inst: ChesterInstance, enable: boolean): void {
  const state = inst.frostbreath;
  if (enable && !state) {
    inst.frostbreath = { count: 0, emissions: new Set(), stopAnimOver: inst.ListenForEvent('animover', DoFrostBreath) };
  } else if (!enable && state) {
    state.stopAnimOver();
    state.task?.Cancel();
    for (const child of state.emissions) {
      child.remove();
    }
    inst.frostbreath = undefined;
  }
}

function OnShadowBreathAnimOver(inst: ShadowBreathFx): void {
  if (inst.pool.invalid) {
    inst.remove();
  } else {
    inst.Hide();
    inst.pool.free.push(inst);
  }
}

function CreateShadowBreath(pool: ShadowBreathPool, host: ChesterInstance): ShadowBreathFx {
  let inst = pool.free.pop();
  if (inst) {
    inst.Show();
  } else {
    const { archive, bank, clips } = CONFIG.shadowBreath;
    inst = new ShadowBreathFx('shadow_breath', new SpriteState({ name: clips.idle1.name, billboard: true }));
    inst.BindScheduler(host.chesterWorld.scheduler);
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.addTag('FX');
    inst.pool = pool;
    const { instance, display } = createArchiveEntity(
      'shadow_breath',
      host.sprites.archive({ animationArchive: archive, buildArchives: [archive], bank }),
      { name: clips.idle1.name, billboard: true, instance: inst },
      'shadow_breath',
      child => child.sprite.setOpacity(0.5),
    );
    const playback = new AnimState(host.chesterWorld.scheduler, SHADOW_BREATH_LENGTHS, event =>
      instance.PushEvent(event),
    );
    instance.AnimState.BindPlayback(playback);
    instance.ListenForEvent('animover', OnShadowBreathAnimOver);
    instance.onRemove(() => {
      playback.dispose();
      display.dispose();
      instance.anchor?.remove();
    });
    host.chesterWorld.mountFx(display);
  }
  const animations = Object.values(CONFIG.shadowBreath.clips);
  inst.AnimState.PlayAnimation(animations[Math.floor(host.random() * animations.length)].name);
  if (host.random() < 0.5) {
    inst.sprite.setFacing(FACING.DOWN, true);
  }
  return inst;
}

function ReleaseShadowBreath(fx: ShadowBreathFx): void {
  const position = fx.anchor?.getWorldPosition();
  fx.anchor?.remove();
  fx.anchor = undefined;
  if (position) {
    fx.copyPosition(position);
    fx.Show();
  }
}

function EmitShadow(inst: ChesterInstance, isleft: boolean, taskname: 'task' | 'task2'): void {
  const state = inst.shadowbreath;
  if (!state) {
    return;
  }
  if (inst.status.value === 'active') {
    const facing = GetBreathAnimFacing(inst);
    const fx = CreateShadowBreath(state.pool, inst);
    fx.Hide();
    fx.anchor = inst.sprite.followSymbol(
      isleft ? 'breath_left' : 'breath_right',
      inst.random() * 20 - 10,
      inst.random() * 15 - 10,
    );
    const afterFoot = isleft ? facing === 'down' : true;
    fx.sprite.setDepthOffset(afterFoot);
    fx.sprite.setBehindFoot(!afterFoot);
    fx.DoTaskInTime(0, ReleaseShadowBreath);
  }
  state[taskname] = inst.components.health.IsDead()
    ? undefined
    : inst.DoTaskInTime(0.35 + inst.random() * 0.6, host => EmitShadow(host, isleft, taskname));
}

function EnableShadowBreath(inst: ChesterInstance, enable: boolean): void {
  const current = inst.shadowbreath;
  if (enable && !current) {
    inst.shadowbreath = {
      pool: { invalid: false, free: [] },
      task: inst.DoTaskInTime(inst.random() * 0.6, host => EmitShadow(host, true, 'task')),
      task2: inst.DoTaskInTime(inst.random() * 0.6, host => EmitShadow(host, false, 'task2')),
    };
  } else if (!enable && current) {
    current.task?.Cancel();
    current.task2?.Cancel();
    for (const fx of current.pool.free) {
      fx.remove();
    }
    current.pool.free.length = 0;
    current.pool.invalid = true;
    inst.shadowbreath = undefined;
  }
}

function ToggleBreath(inst: ChesterInstance): void {
  EnableFrostBreath(inst, inst._chesterstate === 'SNOW');
  EnableShadowBreath(inst, inst._chesterstate === 'SHADOW');
}

export function containerId(inst: PrefabInstance): string {
  return `world:${inst.prefab}:${String(inst.entityId)}`;
}

function ConfigureStorage(inst: PrefabInstance, world: ChesterWorld, slots: number): Storage {
  const storage = addComponent(
    inst,
    'container',
    Container<InventoryStack, ItemEntity, ItemSlot>,
    () =>
      new StorageSlot(
        inst.prefab === SHADOW_CONTAINER_ID
          ? (_spec, itemId) => itemId === undefined || !isIrreplaceable(itemId)
          : undefined,
      ),
    world.spawnItem,
    world.restoreItem,
  );
  storage.type = 'chest';
  storage.SetNumSlots(slots);
  return storage;
}

function ContainerOpen(inst: object): void {
  if (inst instanceof ChesterInstance) {
    OnOpen(inst);
    const master = inst.components.container_proxy.GetMaster();
    inst.chesterWorld.onContainerInteraction?.({
      buildId: master ? SHADOW_CONTAINER_ID : CHESTER_ID,
      isOpen: true,
      model: inst.transform.model,
      containerId: containerId(master?.inst instanceof PrefabInstance ? master.inst : inst),
    });
  }
}

function ContainerClose(inst: object): void {
  if (inst instanceof ChesterInstance) {
    OnClose(inst);
    const master = inst.components.container_proxy.GetMaster();
    inst.chesterWorld.onContainerInteraction?.({
      buildId: master ? SHADOW_CONTAINER_ID : CHESTER_ID,
      isOpen: false,
      model: inst.transform.model,
      containerId: containerId(master?.inst instanceof PrefabInstance ? master.inst : inst),
    });
  }
}

function AttachShadowContainer(inst: ChesterInstance): void {
  inst.components.container_proxy.SetMaster(inst.chesterWorld.getShadowContainer().components.container);
}

function SwitchToContainer(inst: ChesterInstance): void {
  if (inst.components.container === undefined) {
    const container = ConfigureStorage(inst, inst.chesterWorld, CONFIG.containers.normalSlots);
    container.onopenfn = ContainerOpen;
    container.onclosefn = ContainerClose;
    container.SetAutoClose(inst.chesterWorld.getWatchWorldContent, WORLD_SCALE * 3);
    if (inst.entityId !== undefined) {
      inst.chesterWorld.inventory.registerContainer(containerId(inst), container);
    }
  }
  inst.components.container_proxy.Close();
  inst.components.container_proxy.SetCanBeOpened(false);
  inst.components.container_proxy.SetMaster();
}

function SwitchToShadowContainerProxy(inst: ChesterInstance): void {
  const proxy = inst.components.container_proxy;
  proxy.SetOnOpenFn(ContainerOpen);
  proxy.SetOnCloseFn(ContainerClose);
  proxy.SetCanBeOpened(true);
  AttachShadowContainer(inst);
  const container = inst.components.container;
  const master = proxy.GetMaster();
  if (container && master?.inst instanceof PrefabInstance) {
    const inventory = inst.chesterWorld.inventory;
    for (let index = 0; index < container.GetNumSlots(); index++) {
      const item = container.GetItemInSlot(index + 1);
      if (!item) {
        continue;
      }
      const slotKey = String(index);
      if (
        !inventory.transfer(
          { containerId: containerId(inst), slotKey },
          { containerId: containerId(master.inst), slotKey },
          item.components.stackable.count,
          item.snapshot(),
        )
      ) {
        container.dropItem?.(item, index + 1, inst.getPosition());
      }
    }
    container.Close();
    inventory.unregisterContainer(containerId(inst), container);
    removeComponent(inst, 'container');
  }
}

function MorphShadowChester(inst: ChesterInstance): void {
  for (const tag of CONFIG.variants.SHADOW.removeTags) {
    inst.removeTag(tag);
  }
  for (const tag of CONFIG.variants.SHADOW.addTags) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon(CONFIG.variants.SHADOW.icon);
  if (POPULATING && inst.components.container) {
    inst.components.container.SetNumSlots(CONFIG.containers.shadowSlots);
  } else {
    SwitchToShadowContainerProxy(inst);
  }
  inst.components.follower.leader?.MorphShadowEyebone?.();
  inst.sg.mem.isshadow = true;
  inst._chesterstate = 'SHADOW';
  SetBuild(inst);
  ToggleBreath(inst);
}

function MorphSnowChester(inst: ChesterInstance): void {
  for (const tag of CONFIG.variants.SNOW.removeTags) {
    inst.removeTag(tag);
  }
  for (const tag of CONFIG.variants.SNOW.addTags) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon(CONFIG.variants.SNOW.icon);
  SwitchToContainer(inst);
  inst.components.follower.leader?.MorphSnowEyebone?.();
  inst.sg.mem.isshadow = undefined;
  inst._chesterstate = 'SNOW';
  SetBuild(inst);
  ToggleBreath(inst);
}

const CanMorph: Lua.CanMorph = inst => {
  if (inst._chesterstate !== 'NORMAL' || inst._isfullmoon.value.phase !== 'full') {
    return [false, false];
  }
  const container = inst.components.container;
  if (!container || container.IsOpen()) {
    return [false, false];
  }
  let canShadow = true;
  let canSnow = true;
  for (let slot = 1; slot <= container.GetNumSlots(); slot++) {
    const item = container.GetItemInSlot(slot);
    if (!item) {
      return [false, false];
    }
    canShadow = canShadow && item.prefab === 'nightmarefuel';
    canSnow = canSnow && item.prefab === 'bluegem';
    if (!canShadow && !canSnow) {
      return [false, false];
    }
  }
  return [canShadow, canSnow];
};

const CheckForMorph: Lua.CheckForMorph = inst => {
  const [canShadow, canSnow] = CanMorph(inst);
  if (canShadow || canSnow) {
    inst.sg.goToState('transition');
  }
};

function DoMorph(inst: ChesterInstance, fn: (inst: ChesterInstance) => void): void {
  inst.MorphChester = undefined;
  inst.stopWatchingMoon?.();
  inst.stopWatchingMoon = undefined;
  inst.RemoveEventCallback('onclose', CheckForMorph);
  fn(inst);
}

const MorphChester: Lua.MorphChester = inst => {
  const [canShadow, canSnow] = CanMorph(inst);
  if (!canShadow && !canSnow) {
    return;
  }
  inst.components.container?.DestroyContents();
  DoMorph(inst, canShadow ? MorphShadowChester : MorphSnowChester);
};

const OnSave: Lua.OnSave = (inst, data) => {
  data.ChesterState = inst._chesterstate;
};

const OnPreLoad: Lua.OnPreLoad = (inst, data) => {
  if (data.ChesterState === 'SHADOW') {
    DoMorph(inst, MorphShadowChester);
  } else if (data.ChesterState === 'SNOW') {
    DoMorph(inst, MorphSnowChester);
  }
};

const OnLoadPostPass: Lua.OnLoadPostPass = inst => {
  if (inst._chesterstate === 'SHADOW') {
    SwitchToShadowContainerProxy(inst);
  }
};

function OnHaunt(inst: ChesterInstance): boolean {
  if (inst.random() <= CONFIG.tuning.HAUNT_CHANCE_ALWAYS) {
    inst.components.hauntable.Panic(CONFIG.tuning.HAUNT_PANIC_TIME_SMALL);
    inst.components.hauntable.SetHauntValue(CONFIG.tuning.HAUNT_SMALL);
    return true;
  }
  return false;
}

export class ChesterSwirl extends PrefabInstance {
  declare host: ChesterInstance;
  declare display: PrefabDisplay;
  ReleaseSwirl!: (inst: ChesterSwirl) => void;
}

const ReleaseSwirl: Lua.ReleaseSwirl = inst => {
  const host = inst.host;
  const point = host.getPosition().clone();
  host.RemoveChild(inst);
  host.sprite.detachFx(SWIRL);
  inst.copyPosition(point);
  inst.setRotation(host.rotation);
  host.chesterWorld.mountFx(inst.display);
  inst.AnimState.PlayAnimation(CONFIG.clips.swirl_pst.name);
  inst.ListenForEvent('animover', () => inst.remove());
};

function SpawnSwirl(host: ChesterInstance): ChesterSwirl {
  const sprite = new SpriteState({ name: CONFIG.clips.swirl_pre.name, billboard: true });
  const child = new ChesterSwirl(SWIRL, sprite, undefined, host.status);
  child.host = host;
  child.ReleaseSwirl = ReleaseSwirl;
  child.persists = false;
  child.addTag('NOCLICK');
  child.addTag('CLASSIFIED');
  child.BindScheduler(host.chesterWorld.scheduler);
  const playback = new AnimState(host.chesterWorld.scheduler, LENGTHS, event => child.PushEvent(event));
  child.AnimState.BindPlayback(playback);
  child.OnEntitySleep = () => playback.pause();
  child.OnEntityWake = () => playback.resume();
  const { display } = createArchiveEntity(
    SWIRL,
    host.sprites.archive({ animationArchive: CONFIG.archive, bank: CONFIG.bank, buildArchives: ['tophat_fx.zip'] }),
    { name: CONFIG.clips.swirl_pre.name, instance: child, billboard: true },
    SWIRL,
    inst => {
      sprite.setFacingRotation(host.rotation, CONFIG.facings);
      inst.AnimState.PlayAnimation(CONFIG.clips.swirl_pre.name);
      inst.AnimState.PushAnimation(CONFIG.clips.swirl_loop.name, true);
    },
  );
  child.display = display;
  child.onRemove(() => {
    playback.dispose();
    display.dispose();
  });
  host.AddChild(child);
  host.sprite.attachFx(SWIRL, { sprite, display, active: SHOWN, sortLayer: 2 });
  return child;
}

function SpawnTransitionLight(host: ChesterInstance): { TurnOff(): void } {
  const { archive, bank, clips } = CONFIG.light;
  const { instance, display } = createArchiveEntity(
    'chesterlight',
    host.sprites.archive({ animationArchive: archive, buildArchives: [archive], bank }),
    { name: clips.on.name, billboard: true },
  );
  instance.persists = false;
  instance.BindScheduler(host.chesterWorld.scheduler);
  const playback = new AnimState(host.chesterWorld.scheduler, LIGHT_LENGTHS, name => instance.PushEvent(name));
  instance.AnimState.BindPlayback(playback);
  instance.onRemove(() => {
    playback.dispose();
    display.dispose();
  });
  instance.addTag('FX');
  instance.addTag('NOCLICK');
  instance.copyPosition(host.getPosition());
  host.chesterWorld.mountFx(display);
  instance.light.set({ radius: 0, intensity: 0.9, falloff: 0.3, colour: [180 / 255, 195 / 255, 150 / 255] });
  let frame = 0;
  let lit = true;
  const stepLight = () => {
    frame += lit ? 1 : -1;
    instance.light.set({ ...instance.light.peek()!, radius: (frame / 6) * 5 * WORLD_SCALE });
    if (lit ? frame < 6 : frame > 0) {
      instance.DoTaskInTime(1 / 30, stepLight);
    }
  };
  instance.AnimState.PlayAnimation(clips.on.name);
  instance.AnimState.PushAnimation(clips.idle_loop.name, false);
  instance.DoTaskInTime(1 / 30, stepLight);
  return {
    TurnOff() {
      instance.CancelAllPendingTasks();
      lit = false;
      instance.AnimState.PlayAnimation(clips.off.name);
      instance.ListenForEvent('animover', () => instance.remove());
      if (frame > 0) {
        instance.DoTaskInTime(1 / 30, stepLight);
      }
    },
  };
}

function SpawnTransformFx(this: ChesterInstance): void {
  SpawnChesterTransformFx(this, this.sprites, this.chesterWorld);
}

export function SpawnChesterTransformFx(
  inst: PrefabInstance,
  sprites: SpriteResources,
  world: Pick<ChesterWorld, 'scheduler' | 'mountFx'>,
): void {
  const { archive, bank, clips, clipSeconds } = CONFIG.transformFx;
  const { instance, display } = createArchiveEntity(
    'chester_transform_fx',
    sprites.archive({ animationArchive: archive, buildArchives: [archive], bank }),
    { name: clips.small.name, billboard: true },
  );
  instance.persists = false;
  instance.addTag('FX');
  instance.addTag('NOCLICK');
  instance.copyPosition(inst.getPosition());
  instance.sprite.setVisualHeight(WORLD_SCALE);
  instance.BindScheduler(world.scheduler);
  instance.AnimState.PlayAnimation(clips.small.name);
  instance.DoTaskInTime(clipSeconds.small, () => instance.remove());
  instance.onRemove(() => display.dispose());
  world.mountFx(display);
}

function PlayFootstep(this: ChesterInstance): void {
  this.chesterWorld.playFootstep?.(this);
}

export function CreateBrainWorld(
  inst: PrefabInstance,
  world: Pick<ChesterWorld, 'getWatchWorldContent' | 'isWalkable'>,
): BrainWorld {
  const cycle = world.getWatchWorldContent(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  const point = new Vector3();
  const at = (from: BrainEntity) => {
    const origin = from.getPosition();
    return point.set(origin.x, origin.y, origin.z);
  };
  return {
    get isDay() {
      return cycle.value === 'day';
    },
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) =>
      inst.TheSim.FindEntities(at(from), radius, tags).find(entity => entity !== from),
    isAboveGroundAtPoint: (x, y, z) => world.isWalkable(point.set(x, y, z)),
  };
}

function create_chester(world: ChesterWorld, sprites: SpriteResources): ChesterInstance {
  const inst = new ChesterInstance(world, sprites);
  inst.AddSoundEmitter();
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon(CONFIG.variants.NORMAL.icon);
  inst.minimap.SetCanUseCache(false);
  inst.AnimState.DeclareAnimationAssets([CONFIG.archive], sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.variants.NORMAL.build);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.setRotation(0);

  addComponent(inst, 'container_proxy', ContainerProxy<Storage>, world.getWatchWorldContent, WORLD_SCALE * 3);
  addComponent(inst, 'combat', Combat, () => inst.GetTime()).SetKeepTargetFunction(ShouldKeepTarget);
  const health = addComponent(inst, 'health', Health, CONFIG.health, world.scheduler);
  health.SetMaxHealth(CONFIG.health);
  health.StartRegen(...CONFIG.regen);
  const erosion = new ErodeAway(
    world.scheduler,
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
  );
  health.SetDeathFade(() => {
    inst.addTag('NOCLICK');
    inst.persists = false;
    erosion.start(2);
  });
  inst.onRemove(() => erosion.dispose());
  addComponent(inst, 'inspectable', Inspectable);
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    arriveDistance: 0.15 * WORLD_SCALE,
  });
  locomotor.walkspeed = CONFIG.walkspeed * WORLD_SCALE;
  locomotor.runspeed = CONFIG.runspeed * WORLD_SCALE;
  locomotor.SetAllowPlatformHopping(true);
  addComponent(inst, 'follower', Follower<ChesterLeader>, (leader, distance) => inst.IsNear(leader, distance));
  inst.ListenForEvent('stopfollowing', OnStopFollowing);
  inst.ListenForEvent('startfollowing', OnStartFollowing);
  addComponent(inst, 'knownlocations', KnownLocations);
  const burnable = addComponent(inst, 'burnable', Burnable, world.scheduler);
  burnable.SetFXLevel(CONFIG.burnable.fxLevel);
  burnable.SetBurnTime(CONFIG.burnable.time);
  burnable.canlight = false;
  burnable.AddBurnFX('character', { x: 0, y: 0, z: 0.1 }, CONFIG.burnable.symbol);
  const propagator = addComponent(
    inst,
    'propagator',
    Propagator,
    CONFIG.propagator,
    range => inst.TheSim.FindEntities(inst.getPosition(), range, undefined, PROPAGATOR_CANT_TAGS),
    WORLD_SCALE,
    world.scheduler,
    world.getWatchWorldContent,
  );
  propagator.acceptsheat = false;
  SwitchToContainer(inst);

  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleepResistance);
  const { base, variance } = CONFIG.sleepTestPeriod;
  sleeper.testperiod = base + (inst.random() * 2 - 1) * variance;
  sleeper.sleeptestfn = (host, phase) => host instanceof ChesterInstance && ShouldSleep(host, phase);
  sleeper.waketestfn = (host, phase) => host instanceof ChesterInstance && ShouldWakeUp(host, phase);

  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(HAUNT_COOLDOWN_SMALL);
  hauntable.SetOnHauntFn(host => host instanceof ChesterInstance && OnHaunt(host));
  inst.SpawnSwirl = SpawnSwirl;
  inst.SpawnTransitionLight = SpawnTransitionLight;
  inst.SpawnTransformFx = SpawnTransformFx;
  inst.PlayFootstep = PlayFootstep;
  inst.SetStateGraph(() => CreateChesterGraph(inst, world.scheduler));
  inst.sg.goToState(CONFIG.initialState);
  inst.world = CreateBrainWorld(inst, world);
  inst.SetBrain(host => new ChesterBrain(host, WORLD_SCALE));

  inst.MorphChester = MorphChester;
  let isfull = inst._isfullmoon.value.phase === 'full';
  inst.stopWatchingMoon = createRenderEffect(() => {
    const current = inst._isfullmoon.get().phase === 'full';
    if (current !== isfull) {
      isfull = current;
      untrack(() => CheckForMorph(inst));
    }
  });
  inst.ListenForEvent('onclose', CheckForMorph);
  inst.OnSave = OnSave;
  inst.OnPreLoad = OnPreLoad;
  inst.OnLoadPostPass = OnLoadPostPass;
  inst.SetBuild = SetBuild;

  const skin = createMemo(() => inst.sprite.sprite.get().skinId);
  const stopSkin = createRenderEffect(() => {
    skin.get();
    untrack(() => inst.SetBuild(inst));
  });
  inst.OnEntitySleep = host => host.animstate.pause();
  inst.OnEntityWake = host => host.animstate.resume();
  inst.onRemove(() => {
    inst.stopWatchingMoon?.();
    stopSkin();
    skin.dispose();
    inst.animstate.dispose();
    EnableShadowBreath(inst, false);
    const container = inst.components.container;
    if (container) {
      world.inventory.unregisterContainer(containerId(inst), container);
    }
  });
  return inst;
}

export function chesterPrefabs(world: ChesterWorld) {
  const chester: PrefabEntityDefinition<ChesterInstance> = {
    fn: (_point, sprites) => create_chester(world, sprites),
    assets: { animationArchive: CONFIG.archive, bank: CONFIG.bank, buildArchives: [CONFIG.variants.NORMAL.build] },
    skins: CONFIG.skins,
    physics: {
      radius: CONFIG.physics.radius,
      followBody: true,
      make(inst, radius) {
        MakeCharacterPhysics(inst, CONFIG.physics.mass, radius).SetCollisionMask(...CONFIG.physics.collisionMask);
      },
    },
    onSpawned(inst) {
      inst.setRotation(inst.transform.rotation);
      const container = inst.components.container;
      if (container) {
        world.inventory.registerContainer(containerId(inst), container);
      }
      inst.onRemove(
        world.componentUpdates.register({
          OnUpdate(dt) {
            if (inst.status.value === 'active') {
              inst.components.locomotor.update(dt);
              inst.sg.update(dt);
              inst.brain?.tick(world.scheduler.now);
            }
          },
        }),
      );
    },
  };
  const shadow: PrefabEntityDefinition<ShadowContainerInstance> = {
    alwaysActive: true,
    targetable: false,
    fn() {
      const inst = new ShadowContainerInstance(SHADOW_CONTAINER_ID, new SpriteState({ name: '' }));
      inst.addTag('pocketdimension_container');
      inst.addTag('CLASSIFIED');
      inst.addTag('irreplaceable');
      inst.addTag('spoiler');
      ConfigureStorage(inst, world, CONFIG.containers.shadowSlots);
      return inst;
    },
    onSpawned(inst) {
      world.inventory.registerContainer(containerId(inst), inst.components.container);
      inst.onRemove(() => world.inventory.unregisterContainer(containerId(inst), inst.components.container));
    },
  };
  return { [CHESTER_ID]: chester, [SHADOW_CONTAINER_ID]: shadow };
}

export const chesterRegistration = {
  create: chesterPrefabs,
  families: { chesters: definePrefabIds([CHESTER_ID, SHADOW_CONTAINER_ID], [CHESTER_ID]) },
};
