import { addComponent } from './components';
import { createEffect, createSignal, watchSignal } from '@dontstarve-web/signals';
import { SpriteState, type ArchiveSpriteSource } from '@dontstarve-web/display';
import type { BurnFX, BurnFXData } from '../../componets/src/burnable';
import { FireFX, type FireFXInst, type FireFXLevel, type FireFXLight } from '../../componets/src/firefx';
import { spawnLightEntity } from './localLight';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import { PrefabInstance, type PrefabComponents } from './prefabInstance';
import type { SoundEventPath } from './sound';
import { TILE_SIZE } from './tile';

export const CAMPFIREFIRE_ID = 'campfirefire';
export const CAMPFIREFIRE_ARCHIVE = 'campfire_fire.zip';
/** campfirefire.lua SetBank/SetBuild("campfire_fire"). */
export const CAMPFIREFIRE_ART = {
  animationArchive: CAMPFIREFIRE_ARCHIVE,
  buildArchives: [CAMPFIREFIRE_ARCHIVE],
  bank: 'campfire_fire',
};
export const CAMPFIREFIRE_SOUNDS = [
  'dontstarve/common/campfire',
  'dontstarve/common/fireBurstSmall',
  'dontstarve/common/fireBurstLarge',
  'dontstarve/common/fireOut',
] as const satisfies readonly SoundEventPath[];

const LIGHT_COLOUR = [1, 1, 192 / 255] as const;
/** campfirefire.lua firelevels. Its heater (heats 70–115) is not ported; the entity keeps the HASHEATER tag. */
const FIRE_LEVELS: readonly FireFXLevel[] = [0.1, 0.3, 0.6, 1].map((soundintensity, i) => ({
  anim: `level${i + 1}`,
  sound: 'dontstarve/common/campfire',
  radius: i + 2,
  intensity: 0.8,
  falloff: 0.33,
  colour: LIGHT_COLOUR,
  soundintensity,
}));

/** A fire prefab drawn with campfirefire's clips: its own levels and tags. */
export interface CampfireFireKind {
  readonly prefab: string;
  readonly levels: readonly FireFXLevel[];
  readonly tags: readonly string[];
}
const CAMPFIREFIRE: CampfireFireKind = { prefab: CAMPFIREFIRE_ID, levels: FIRE_LEVELS, tags: ['FX', 'HASHEATER'] };

// A follower is shown for as long as it exists; its removal takes the declaration away.
const SHOWN = createSignal(true);
let nextId = 0;

/**
 * campfirefire.lua, spawned by its owner's Burnable:SpawnFX. It follows the owner's symbol: with followlayered it is drawn
 * in that symbol's layer, otherwise at the symbol's position after its owner (SetFinalOffset(3)). SetBloomEffectHandle
 * has no renderer here.
 */
export class CampfireFire implements BurnFX, FireFXInst {
  readonly instance: PrefabInstance;
  get prefab(): string {
    return this.instance.prefab;
  }
  /** The fx is the inst its firefx sees; the component is stored on, and torn down with, the fx's prefab instance. */
  get components(): PrefabComponents {
    return this.instance.components;
  }
  get isRemoved(): boolean {
    return this.instance.isRemoved;
  }
  onRemove(remove: () => void): () => void {
    return this.instance.onRemove(remove);
  }
  private readonly owner: PrefabInstance;
  private readonly key: string;
  private readonly cleanups: (() => void)[] = [];
  private onAnimOver?: () => void;

  /** `updates` is firefx.lua's StartUpdatingComponent, as for fire.lua. */
  constructor(
    source: ArchiveSpriteSource,
    owner: PrefabInstance,
    data: BurnFXData,
    updates?: ComponentUpdates,
    kind = CAMPFIREFIRE,
  ) {
    this.owner = owner;
    this.key = `${kind.prefab}:${nextId++}`;
    // It only plays and queues clips: its owner's display draws it from the fire's shared frames, with no display of its own.
    const instance = new PrefabInstance(
      kind.prefab,
      new SpriteState({ name: kind.levels[0].anim, plainClips: source }),
      undefined,
      owner.status,
    );
    // Lua campfirefire.lua:47 / nightlight_flame.lua:26: inst.entity:AddSoundEmitter()
    // A plain child at its owner's origin has no Follower; both paths read the position intended by SpawnFX.
    instance.AddSoundEmitter({ position: () => (instance.Follower ? instance.getPosition() : owner.getPosition()) });
    for (const tag of kind.tags) {
      instance.addTag(tag);
    }
    instance.persists = false;
    this.instance = instance;
    owner.AddChild(instance);
    instance.onRemove(() => this.OnRemoveEntity());
    if (data.follow === undefined) {
      owner.sprite.attachFx(this.key, { sprite: instance.sprite, active: SHOWN, sortLayer: 2 });
    } else {
      this.FollowSymbol(owner, data.follow, data.x, data.y, data.z, data.followlayered);
    }
    const firefx = addComponent(this, 'firefx', FireFX);
    firefx.levels = kind.levels;
    if (updates) {
      this.cleanups.push(updates.register(firefx));
    }
    firefx.SetLevel(1);
    // OnEntitySleep / OnEntityWake follow the owner's tile with the fx entity.
    const status = watchSignal(instance.status, stop => this.cleanups.push(stop));
    createEffect(() => {
      const value = status.get();
      if (value === 'asleep') {
        firefx.OnEntitySleep();
      } else if (value === 'active') {
        firefx.OnEntityWake();
      }
    });
  }

  /** fx.Follower:FollowSymbol, as Burnable:SpawnFX and FixFX call it on the owner that spawned this fire. */
  FollowSymbol(_inst: unknown, symbol: string, x: number, y: number, z: number, layered?: boolean): void {
    this.instance.AddFollower().FollowSymbol(this.owner, symbol, x, y, z, layered);
  }

  Remove(): void {
    this.instance.remove();
  }

  private OnRemoveEntity(): void {
    this.onAnimOver = undefined;
    this.cleanups.splice(0).forEach(stop => stop());
    this.owner.sprite.detachFx(this.key);
  }

  RemoveOnAnimOver(): void {
    this.onAnimOver = () => this.Remove();
  }

  PlayAnimation(name: string, loop = false): void {
    if (loop) {
      this.instance.sprite.start(name);
    } else {
      this.instance.sprite.playOnce(name, () => this.onAnimOver?.());
    }
  }
  PushAnimation(name: string, loop = false): void {
    this.instance.sprite.pushAnimation(name, loop);
  }

  PlaySound(path: SoundEventPath, name?: string): void {
    this.instance.SoundEmitter!.PlaySound(path, name);
  }
  KillSound(name: string): void {
    this.instance.SoundEmitter!.KillSound(name);
  }
  PlayingSound(name: string): boolean {
    return this.instance.SoundEmitter!.PlayingSound(name);
  }
  SetSoundParameter(name: string, parameter: string, value: number): void {
    this.instance.SoundEmitter!.SetParameter(name, parameter, value);
  }
  IsAsleep(): boolean {
    return this.instance.status.value === 'asleep';
  }

  /** SpawnPrefab("firefx_light"): its radius is in DST units. */
  SpawnLight(): FireFXLight {
    const light = spawnLightEntity('firefx_light');
    return {
      set: json => light.instance.light.set(json && { ...json, radius: json.radius * (TILE_SIZE / 4) }),
      // FireFX parents it to this entity, then Burnable:SpawnFX AttachLightTo(inst), the owner that spawned this fire. This
      // entity has no model in the scene: the light stands at the owner either way.
      SetParent: () => light.setParent(this.owner),
      Remove: () => light.remove(),
    };
  }
}
