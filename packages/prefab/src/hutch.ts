import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { StorageSlot, type InventoryStack, type ItemEntity, type ItemSlot } from '@dontstarve-web/inventory';
import {
  createMemo,
  createRenderEffect,
  createSignal,
  readonlySignal,
  untrack,
  WorldContentKey,
  type WorldPhase,
} from '@dontstarve-web/signals';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { Amorphous, type AmorphousForm } from '../../componets/src/amorphous';
import { AnimState } from '../../componets/src/animstate';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { Container } from '../../componets/src/container';
import { DamageReflect } from '../../componets/src/damagereflect';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import type { Freezable } from '../../componets/src/freezable';
import { Hauntable, HAUNT_COOLDOWN_SMALL } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { luaFunction } from '../../componets/src/luaTrace';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import { SanityAura } from '../../componets/src/sanityaura';
import {
  DefaultSleepTest,
  DefaultWakeTest,
  Sleeper,
  StandardSleepChecks,
  StandardWakeChecks,
} from '../../componets/src/sleeper';
import type { BrainWorld } from '../../behaviours/src/types';
import { ChesterBrain, type ChesterBrainInst } from '../../brains/src/chesterbrain';
import { CreateChesterGraph, type ChesterGraph } from '../../stategraphs/src/SGchester';
import { spawnAcidSmokeFx } from './acidsmoke_fx';
import { CreateBrainWorld, SpawnChesterTransformFx, type ChesterWorld } from './chester';
import { addComponent, removeComponent } from './components';
import { HUTCH_CONFIG as CONFIG } from './generated/hutch.schema';
import type * as Lua from './generated/hutch.schema';
import {
  createArchiveEntity,
  POPULATING,
  PrefabInstance,
  type PrefabEntityDefinition,
  type EntityTask,
} from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, WORLD_SCALE } from './standardcomponents';

export const HUTCH_ID = CONFIG.prefab;
export const HUTCH_SKINS = Object.keys(CONFIG.skins);
export type HutchForm = keyof typeof CONFIG.forms;
type Storage = Container<InventoryStack, ItemEntity, ItemSlot>;
export type HutchWorld = Omit<ChesterWorld, 'getShadowContainer' | 'playFootstep'> & {
  playFootstep?(inst: HutchInstance): void;
};
type ReflectData = { attacker?: unknown };

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    onreflectdamage: ReflectData;
  }
}

const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const SHOWN = readonlySignal(createSignal(true));
const GLOW_ANIMS = CONFIG.glow.stateClips;

interface GlowData {
  rot: number;
  rotrate: number;
  alpha: number;
  alphadir: boolean;
  alpharate: number;
}

export class HutchGlow extends PrefabInstance {
  _fx?: PrefabInstance;
  _task?: EntityTask;
  _data!: GlowData;
  InitFX!: (inst: HutchGlow, hutch: HutchInstance, data: GlowData) => void;
}

class HutchMoveFx extends PrefabInstance {
  readonly _min_scale = 0.3;
  readonly _max_scale = 1.5;
  SetVariation!: (index: number, scale: number) => void;
}

export class HutchInstance extends PrefabInstance implements ChesterBrainInst {
  declare readonly components: PrefabInstance['components'] & {
    amorphous: Amorphous<HutchInstance, HutchForm>;
    combat: Combat;
    container: Storage;
    container_proxy?: never;
    damagereflect?: DamageReflect;
    health: Health;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    follower: Follower<PrefabInstance>;
    sleeper: Sleeper;
    freezable?: Freezable;
    hauntable: Hauntable;
  };
  declare sg: ChesterGraph;
  declare brain: ChesterBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  readonly sounds = CONFIG.sounds;
  readonly leave_slime = true;
  readonly animstate: AnimState;
  readonly moon;
  world!: BrainWorld;
  current_def_build: HutchForm = 'NORMAL';
  _lightbattery?: ItemEntity;
  _pointybattery?: ItemEntity;
  _musicbattery?: ItemEntity;
  _groundglows?: HutchGlow[];
  SetBuild!: (inst: HutchInstance) => void;
  SpawnMoveFx!: (inst: HutchInstance) => HutchMoveFx;
  SpawnTransformFx!: () => void;
  PlayFootstep!: () => void;
  stopReflectDamage?: () => void;

  readonly hutchWorld: HutchWorld;
  readonly sprites: SpriteResources;

  constructor(hutchWorld: HutchWorld, sprites: SpriteResources) {
    super(HUTCH_ID, new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }));
    this.hutchWorld = hutchWorld;
    this.sprites = sprites;
    this.BindScheduler(hutchWorld.scheduler);
    this.animstate = new AnimState(hutchWorld.scheduler, LENGTHS, name => this.PushEvent(name));
    this.AnimState.BindPlayback(this.animstate);
    this.moon = hutchWorld.getWatchWorldContent(WorldContentKey.Moon, stop => this.onRemove(stop));
  }

  // conventions-allow instance-method: GetTime(), read by the shared Chester brain.
  getTime(): number {
    return this.GetTime();
  }

  // conventions-allow instance-method: math.random, read by the shared Chester brain.
  random(): number {
    return this.hutchWorld.random?.() ?? Math.random();
  }

  // conventions-allow instance-method: Transform:SetRotation with SetFourFaced, read by the locomotor.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

function ShouldWakeUp(inst: HutchInstance, phase: WorldPhase): boolean {
  const { isCave, isInLight } = inst.hutchWorld;
  const awake = isCave
    ? StandardWakeChecks(inst) || (phase !== 'night' && isInLight?.(inst.getPosition()) === true)
    : DefaultWakeTest(inst, phase);
  return awake || !inst.components.follower.IsNearLeader(CONFIG.followerDistance.WAKE_TO_FOLLOW_DISTANCE * WORLD_SCALE);
}

function ShouldSleep(inst: HutchInstance, phase: WorldPhase): boolean {
  const { isCave, isInLight } = inst.hutchWorld;
  const asleep = isCave
    ? StandardSleepChecks(inst) && phase === 'night' && !isInLight?.(inst.getPosition())
    : DefaultSleepTest(inst, phase);
  return (
    asleep &&
    !inst.sg.hasStateTag('open') &&
    inst.moon.value.phase !== 'full' &&
    inst.components.follower.IsNearLeader(CONFIG.followerDistance.SLEEP_NEAR_LEADER_DISTANCE * WORLD_SCALE)
  );
}

function ShouldKeepTarget(): false {
  return false;
}

function containerId(inst: HutchInstance): string {
  return `world:${inst.prefab}:${String(inst.entityId)}`;
}

function OnOpen(inst: object): void {
  if (inst instanceof HutchInstance && !inst.components.health.IsDead()) {
    inst.sg.goToState('open');
    inst.hutchWorld.onContainerInteraction?.({
      buildId: HUTCH_ID,
      isOpen: true,
      model: inst.transform.model,
      containerId: containerId(inst),
    });
  }
}

function OnClose(inst: object): void {
  if (inst instanceof HutchInstance) {
    if (!inst.components.health.IsDead() && inst.sg.stateName !== 'morph') {
      inst.sg.goToState('close');
    }
    inst.hutchWorld.onContainerInteraction?.({
      buildId: HUTCH_ID,
      isOpen: false,
      model: inst.transform.model,
      containerId: containerId(inst),
    });
  }
}

function OnStopFollowing(inst: HutchInstance): void {
  inst.removeTag('companion');
}

function OnStartFollowing(inst: HutchInstance): void {
  inst.addTag('companion');
}

function SetNormalLight(inst: HutchInstance): void {
  SetLight(inst, CONFIG.forms.NORMAL.light);
}

function SetDimLight(inst: HutchInstance): void {
  SetLight(inst, CONFIG.forms.FUGU.light);
}

function SetMusicLight(inst: HutchInstance): void {
  SetLight(inst, CONFIG.forms.MUSIC.light);
}

function SetLight(
  inst: HutchInstance,
  { radius, intensity, falloff, color }: (typeof CONFIG.forms)[HutchForm]['light'],
): void {
  inst.light.set(inst._lightbattery ? { radius: radius * WORLD_SCALE, intensity, falloff, colour: color } : null);
}

const LightBattery: Lua.LightBattery = luaFunction('LightBattery', (item: ItemEntity) => item.hasTag('lightbattery'));
const DamageReflectBattery: Lua.DamageReflectBattery = luaFunction('DamageReflectBattery', (item: ItemEntity) =>
  item.hasTag('pointy'),
);
const MusicBattery: Lua.MusicBattery = luaFunction('MusicBattery', (item: ItemEntity) => item.hasTag('band'));
const FindBattery: Lua.FindBattery = luaFunction(
  'FindBattery',
  (inst: HutchInstance, fn: (item: ItemEntity) => boolean) => inst.components.container.FindItem(fn),
);

const OnReflectDamage = luaFunction('OnReflectDamage', (inst: HutchInstance, data: ReflectData): void => {
  const spear = inst.components.container.FindItem(DamageReflectBattery);
  spear?.components.finiteuses?.use(spear.components.weapon?.attackwear ?? 1);
  if (data.attacker instanceof PrefabInstance && data.attacker.isValid()) {
    SpawnImpact(inst, data.attacker);
  }
});

const CreateGroundGlow: Lua.CreateGroundGlow = luaFunction(
  'CreateGroundGlow',
  (inst: HutchInstance, rotrate: number): HutchGlow => {
    const groundglow = hutch_music_light_fx(inst);
    const scale = (inst.random() * 0.2 + 1.2) * (inst.random() < 0.5 ? 1 : -1);
    groundglow.setScale(scale);
    groundglow.InitFX(groundglow, inst, {
      rot: Math.floor(inst.random() * 360),
      rotrate,
      alpha: inst.random(),
      alphadir: inst.random() < 0.5,
      alpharate: inst.random() * 0.02 + 0.005,
    });
    return groundglow;
  },
);

const CheckBattery: Lua.CheckBattery = luaFunction('CheckBattery', (inst: HutchInstance): void => {
  const current_form = inst.components.amorphous.GetCurrentForm();
  const lightbattery = FindBattery(inst, LightBattery);
  const pointybattery = current_form === 'FUGU' ? FindBattery(inst, DamageReflectBattery) : undefined;
  const musicbattery = current_form === 'MUSIC' && lightbattery ? FindBattery(inst, MusicBattery) : undefined;
  if (inst._lightbattery !== lightbattery) {
    if (lightbattery && !inst._lightbattery) {
      inst._lightbattery = lightbattery;
      SetLight(inst, CONFIG.forms[inst.current_def_build].light);
      inst.AnimState.Show(CONFIG.hiddenLayer);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/together/hutch/light_on');
    } else if (!lightbattery) {
      inst.SoundEmitter.PlaySound('dontstarve/creatures/together/hutch/light_off');
      inst.light.set(null);
      inst.AnimState.Hide(CONFIG.hiddenLayer);
    }
    inst._lightbattery = lightbattery;
  }
  if (inst._pointybattery !== pointybattery) {
    if (pointybattery && !inst._pointybattery) {
      addComponent(inst, 'damagereflect', DamageReflect).SetDefaultDamage(CONFIG.tuning.HUTCH_PRICKLY_DAMAGE);
      inst.stopReflectDamage = inst.ListenForEvent('onreflectdamage', OnReflectDamage);
    } else if (!pointybattery) {
      removeComponent(inst, 'damagereflect');
      inst.stopReflectDamage?.();
      inst.stopReflectDamage = undefined;
    }
    inst._pointybattery = pointybattery;
  }
  if (inst._musicbattery !== musicbattery) {
    if (inst._musicbattery?.isValid()) {
      inst._musicbattery.components.fueled?.StopConsuming();
    }
    if (musicbattery) {
      if (!inst._musicbattery) {
        addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.tuning.SANITYAURA_MED;
        inst.SoundEmitter.PlaySound(inst.sounds.musicbox, 'hutchMusic');
        inst.SoundEmitter.SetParameter('hutchMusic', 'intensity', inst.components.container.IsOpen() ? 1 : 0);
        inst._groundglows = [CreateGroundGlow(inst, 0.5), CreateGroundGlow(inst, -0.5), CreateGroundGlow(inst, 1)];
      }
      musicbattery.components.fueled?.StartConsuming();
    } else {
      removeComponent(inst, 'sanityaura');
      inst.SoundEmitter.KillSound('hutchMusic');
      inst._groundglows?.forEach(glow => glow.remove());
      inst._groundglows = undefined;
    }
    inst._musicbattery = musicbattery;
  }
});

const SetBuild: Lua.SetBuild = luaFunction('SetBuild', (inst: HutchInstance): void => {
  const form = CONFIG.forms[inst.current_def_build];
  if (inst.skinId) {
    for (const symbol of CONFIG.skinSymbols) {
      inst.AnimState.OverrideItemSkinSymbol(
        symbol,
        inst.skinId,
        symbol + form.skinSuffix,
        String(inst.entityId),
        form.build,
        symbol,
      );
    }
  } else {
    for (const symbol of CONFIG.skinSymbols) {
      inst.AnimState.ClearOverrideSymbol(symbol);
    }
    inst.AnimState.SetBuild(form.build);
  }
});

function CreateForm(
  name: HutchForm,
  itemtags: readonly string[],
  build: string,
  icon: string,
  onenter: (inst: HutchInstance) => void,
  onexit?: AmorphousForm<HutchInstance, HutchForm>['exitformfn'],
): AmorphousForm<HutchInstance, HutchForm> {
  const enterfn = luaFunction('enterfn', (inst: HutchInstance): void => {
    inst.current_def_build = name;
    inst.AnimState.SetBuild(build);
    SetBuild(inst);
    inst.minimap.SetIcon(icon);
    onenter(inst);
    CheckBattery(inst);
  });
  return {
    name,
    itemtags,
    exitformfn: onexit,
    enterformfn(inst, instant) {
      if (!instant) {
        inst.PushEvent('morph', {
          morphfn: host => {
            if (host instanceof HutchInstance) {
              enterfn(host);
            }
          },
        });
      } else {
        enterfn(inst);
      }
    },
  };
}

const forms = [
  CreateForm('FUGU', CONFIG.forms.FUGU.itemTags, CONFIG.forms.FUGU.build, CONFIG.forms.FUGU.icon, SetDimLight),
  CreateForm('MUSIC', CONFIG.forms.MUSIC.itemTags, CONFIG.forms.MUSIC.build, CONFIG.forms.MUSIC.icon, SetMusicLight),
  CreateForm(
    'NORMAL',
    CONFIG.forms.NORMAL.itemTags,
    CONFIG.forms.NORMAL.build,
    CONFIG.forms.NORMAL.icon,
    SetNormalLight,
  ),
] as const;

function OnHaunt(inst: HutchInstance): boolean {
  if (inst.random() <= CONFIG.tuning.HAUNT_CHANCE_ALWAYS) {
    inst.components.hauntable.Panic(CONFIG.tuning.HAUNT_PANIC_TIME_SMALL);
    inst.components.hauntable.SetHauntValue(CONFIG.tuning.HAUNT_SMALL);
    return true;
  }
  return false;
}

function OnLoadPostPass(inst: HutchInstance): void {
  if (POPULATING) {
    // EntityScript's saved-component phase calls LoadPostPass for forms written by OnSave.
    if (!inst.saveRecord?.components?.amorphous) {
      inst.components.amorphous.LoadPostPass();
    }
    CheckBattery(inst);
  }
}

function SpawnFX(inst: HutchGlow, hutch: HutchInstance): void {
  const key = `hutch_music_light_fx:${inst._data.rotrate}`;
  const { archive, bank, clips } = CONFIG.glow;
  const { instance, display } = createArchiveEntity(
    key,
    hutch.sprites.archive(
      { animationArchive: archive, buildArchives: [archive], bank },
      { opacity: 1, dynamicParent: true, pickable: false, instancedAnimations: 'all' },
    ),
    { name: clips.idle_loop.name, billboard: false },
    key,
    fx => {
      fx.addTag('FX');
      fx.persists = false;
      fx.sprite.setGround(0);
      fx.sprite.setLayer('background');
      fx.sprite.setMeshOrder(3);
      fx.sprite.setLightOverride(1);
      fx.AnimState.PlayAnimation(clips.idle_loop.name, true);
    },
    inst.status,
  );
  inst._fx = instance;
  inst.AddChild(instance);
  hutch.sprite.attachFx(key, { sprite: instance.sprite, display, active: SHOWN, sortLayer: 0, background: true });
  instance.onRemove(() => {
    hutch.sprite.detachFx(key);
    display.dispose();
  });
}

function PushFXParams(inst: HutchGlow, data: GlowData): void {
  inst._fx?.sprite.setOpacity(data.alpha * 0.2);
  inst._fx?.setRotation(data.rot);
}

function OnUpdateFX(inst: HutchGlow, data: GlowData): void {
  data.rot = (data.rot + data.rotrate + 360) % 360;
  data.alpha += data.alphadir ? data.alpharate : -data.alpharate;
  if (data.alpha >= 1) {
    data.alpha = 1;
    data.alphadir = false;
  } else if (data.alpha <= 0.1) {
    data.alpha = 0.1;
    data.alphadir = true;
  }
  PushFXParams(inst, data);
}

function OnAnimDirty(inst: HutchGlow, name: keyof typeof GLOW_ANIMS): void {
  const anim = GLOW_ANIMS[name];
  if (anim) {
    inst._fx?.AnimState.PlayAnimation(anim, true);
  }
}

function InitFX(inst: HutchGlow, hutch: HutchInstance, data: GlowData): void {
  inst._data = data;
  SpawnFX(inst, hutch);
  PushFXParams(inst, data);
  OnAnimDirty(inst, hutch.sg.stateName as keyof typeof GLOW_ANIMS);
  const stop = hutch.sg.onNewState(({ name }) => OnAnimDirty(inst, name as keyof typeof GLOW_ANIMS));
  inst.onRemove(stop);
  inst._task = inst.DoPeriodicTask(1 / 30, () => OnUpdateFX(inst, data));
}

function hutch_music_light_fx(hutch: HutchInstance): HutchGlow {
  const inst = new HutchGlow(
    'hutch_music_light_fx',
    new SpriteState({ name: '', none: true }),
    undefined,
    hutch.status,
  );
  inst.BindScheduler(hutch.hutchWorld.scheduler);
  inst.addTag('FX');
  inst.persists = false;
  inst.InitFX = InitFX;
  hutch.AddChild(inst);
  return inst;
}

function SpawnMoveFx(inst: HutchInstance): HutchMoveFx {
  const { archive, bank } = CONFIG.trail;
  const fx = new HutchMoveFx('hutch_move_fx', new SpriteState({ name: CONFIG.trail.clips.trail1.name, none: true }));
  fx.addTag('FX');
  fx.persists = false;
  fx.BindScheduler(inst.hutchWorld.scheduler);
  const { display } = createArchiveEntity(
    fx.prefab,
    inst.sprites.archive(
      { animationArchive: archive, bank, buildArchives: [archive] },
      { colour: [0.6, 1, 1], pickable: false },
    ),
    { name: CONFIG.trail.clips.trail1.name, instance: fx },
  );
  fx.sprite.setLayer('background');
  fx.sprite.setMeshOrder(3);
  fx.sprite.setColour([0.6, 1, 1]);
  fx.SetVariation = (index, scale) => SetVariation(fx, index, scale);
  fx.onRemove(() => display.dispose());
  inst.hutchWorld.mountFx(display);
  return fx;
}

const SetVariation = luaFunction('SetVariation', (fx: HutchMoveFx, rand: number, scale: number): void => {
  const step = Math.max(
    0,
    Math.min(7, Math.floor(((scale - fx._min_scale) / (fx._max_scale - fx._min_scale)) * 7 + 0.5)),
  );
  fx.setScale(fx._min_scale + (step / 7) * (fx._max_scale - fx._min_scale));
  const name = CONFIG.trail.clips[`trail${rand as 1 | 2 | 3 | 4 | 5 | 6 | 7}`].name;
  fx.AnimState.PlayAnimation(name);
  fx.DoTaskInTime(CONFIG.trail.clipSeconds[name], () => fx.remove());
});

function SpawnImpact(inst: HutchInstance, attacker: PrefabInstance): void {
  const { archive, bank, clips } = CONFIG.impact;
  const { instance, display } = createArchiveEntity(
    'impact',
    inst.sprites.archive({ animationArchive: archive, bank, buildArchives: [archive] }),
    { name: clips.idle.name, billboard: true },
  );
  instance.addTag('FX');
  instance.persists = false;
  instance.copyPosition(attacker.getPosition());
  instance.ForceFacePoint(inst.getPosition());
  instance.BindScheduler(inst.hutchWorld.scheduler);
  instance.AnimState.PlayAnimation(clips.idle.name);
  instance.DoTaskInTime(0.5, () => instance.remove());
  instance.onRemove(() => display.dispose());
  inst.hutchWorld.mountFx(display);
}

function SpawnTransformFx(this: HutchInstance): void {
  SpawnChesterTransformFx(this, this.sprites, this.hutchWorld);
}

function PlayFootstep(this: HutchInstance): void {
  this.hutchWorld.playFootstep?.(this);
}

function create_hutch(world: HutchWorld, sprites: SpriteResources): HutchInstance {
  const inst = new HutchInstance(world, sprites);
  inst.AddSoundEmitter();
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon(CONFIG.forms.NORMAL.icon);
  inst.minimap.SetCanUseCache(false);
  inst.AnimState.DeclareAnimationAssets([CONFIG.archive], sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.forms.NORMAL.build);
  inst.AnimState.Hide(CONFIG.hiddenLayer);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.setRotation(0);
  SetNormalLight(inst);

  const combat = addComponent(inst, 'combat', Combat, () => inst.GetTime());
  combat.hiteffectsymbol = 'hutch_body';
  combat.SetKeepTargetFunction(ShouldKeepTarget);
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
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));
  inst.ListenForEvent('stopfollowing', OnStopFollowing);
  inst.ListenForEvent('startfollowing', OnStartFollowing);
  addComponent(inst, 'knownlocations', KnownLocations);
  const burnable = addComponent(inst, 'burnable', Burnable, world.scheduler);
  burnable.SetFXLevel(CONFIG.burnable.fxLevel);
  burnable.SetBurnTime(CONFIG.burnable.time);
  burnable.canlight = false;
  burnable.AddBurnFX('character', { x: 0, y: 0, z: 0.1 }, CONFIG.burnable.symbol);
  addComponent(
    inst,
    'propagator',
    Propagator,
    CONFIG.propagator,
    range => inst.TheSim.FindEntities(inst.getPosition(), range, undefined, PROPAGATOR_CANT_TAGS),
    WORLD_SCALE,
    world.scheduler,
    world.getWatchWorldContent,
  ).acceptsheat = false;
  const container = addComponent(
    inst,
    'container',
    Container<InventoryStack, ItemEntity, ItemSlot>,
    () => new StorageSlot(),
    world.spawnItem,
    world.restoreItem,
  );
  container.type = 'chest';
  container.SetNumSlots(9);
  container.SetAutoClose(world.getWatchWorldContent, WORLD_SCALE * 3);
  container.onopenfn = OnOpen;
  container.onclosefn = OnClose;
  container.dropItem = (item, _slot, position) => world.inventory.DropItem(item, position);

  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleepResistance);
  const { base, variance } = CONFIG.sleepTestPeriod;
  sleeper.testperiod = base + (inst.random() * 2 - 1) * variance;
  sleeper.SetSleepTest((host, phase) => host instanceof HutchInstance && ShouldSleep(host, phase));
  sleeper.SetWakeTest((host, phase) => host instanceof HutchInstance && ShouldWakeUp(host, phase));
  const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible, world.scheduler, world.getWatchWorldContent);
  acidinfusible.SetMultipliers(CONFIG.tuning.ACID_INFUSION_MULT.STRONGER);
  acidinfusible.SetFXLevel(1);
  acidinfusible.SetFXSpawner(() => spawnAcidSmokeFx(inst, sprites, world.scheduler));
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(HAUNT_COOLDOWN_SMALL);
  hauntable.SetOnHauntFn(host => host instanceof HutchInstance && OnHaunt(host));

  inst.SpawnMoveFx = SpawnMoveFx;
  inst.SpawnTransformFx = SpawnTransformFx;
  inst.PlayFootstep = PlayFootstep;
  inst.SetStateGraph(() => CreateChesterGraph(inst, world.scheduler));
  inst.sg.goToState('idle');
  inst.world = CreateBrainWorld(inst, world);
  inst.SetBrain(host => new ChesterBrain(host, WORLD_SCALE, CONFIG.brain));
  const amorphous = addComponent(inst, 'amorphous', Amorphous<HutchInstance, HutchForm>, () => POPULATING);
  forms.forEach(form => amorphous.AddForm(form));
  amorphous.MorphToForm(forms[2], true);
  inst.OnLoadPostPass = OnLoadPostPass;
  inst.ListenForEvent('itemget', CheckBattery);
  inst.ListenForEvent('itemlose', CheckBattery);
  inst.SetBuild = SetBuild;

  const skin = createMemo(() => inst.sprite.sprite.get().skinId);
  const stopSkin = createRenderEffect(() => {
    skin.get();
    untrack(() => inst.SetBuild(inst));
  });
  inst.OnEntitySleep = host => host.animstate.pause();
  inst.OnEntityWake = host => host.animstate.resume();
  inst.onRemove(() => {
    inst.stopReflectDamage?.();
    stopSkin();
    skin.dispose();
    inst.animstate.dispose();
    inst._musicbattery?.components.fueled?.StopConsuming();
  });
  return inst;
}

export function hutchPrefabs(world: HutchWorld) {
  const hutch: PrefabEntityDefinition<HutchInstance> = {
    fn: (_point, sprites) => create_hutch(world, sprites),
    assets: { animationArchive: CONFIG.archive, bank: CONFIG.bank, buildArchives: [CONFIG.forms.NORMAL.build] },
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
      world.inventory.registerContainer(containerId(inst), container);
      const stopItems = container.ListenForItemEvents();
      inst.onRemove(() => {
        stopItems();
        world.inventory.unregisterContainer(containerId(inst), container);
      });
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
  return { [HUTCH_ID]: hutch };
}

export const hutchRegistration = {
  create: hutchPrefabs,
  families: { hutches: definePrefabIds([HUTCH_ID], true) },
};
