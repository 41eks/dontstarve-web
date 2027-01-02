import { AnimState, type AnimStateArt } from '@dontstarve-web/animation/animState';
import { smallHash } from '@dontstarve-web/animation/animationAssets';
import type { ArchiveSpriteCommands, SpriteState } from '@dontstarve-web/display';
import { bankAnimationTiming } from './animationTimings';
import type { AnimPlayback } from '../../componets/src/animPlayback';

/** The sprite commands AnimState playback is written with. */
export type AnimStateSprite = Pick<
  ArchiveSpriteCommands,
  | 'start'
  | 'playOnce'
  | 'pushAnimation'
  | 'setMultColour'
  | 'setAddColour'
  | 'setAnimScale'
  | 'setFloatParams'
  | 'setOceanBlendParams'
> &
  /** A factory sprite's state also takes a named bank and build and a playback rate. */
  Partial<Pick<SpriteState, 'setArtSource' | 'setPlaybackRate' | 'setPercent' | 'setFrame'>>;

/** A bank's clip lengths in seconds and anim.bin frame rates, by clip name. */
export type BankTimings = (bank: string) => {
  readonly lengths: ReadonlyMap<string, number>;
  readonly frameRates?: ReadonlyMap<string, number>;
};

/**
 * inst.AnimState: one AnimState for the entity, as in Lua. Playback writes the entity's sprite json; symbol overrides
 * and layers are the inherited AnimState declaration, which takes effect once the entity declares it with
 * `sprite.setAnimState(inst.AnimState.json, art)`.
 */
export class InstanceAnimState extends AnimState {
  private readonly sprite: AnimStateSprite;
  /** The prefab's Asset("ANIM", ...) archives and the cache its display resolves them from; SetBank picks a bank across them. */
  private assets?: { readonly animationArchives: readonly string[]; readonly art: AnimStateArt };
  private bank?: string;
  private buildArchive?: string;
  private currentAnimation?: string;
  private playback?: AnimPlayback;
  private bankTimings?: BankTimings;

  constructor(sprite: AnimStateSprite) {
    super();
    this.sprite = sprite;
  }

  /**
   * Attach clock-driven clip queries to the same Play/Push calls that declare the presentation. `bankTimings` gives the
   * clip lengths of each bank an entity switches to with SetBank, when its banks time their clips differently.
   */
  BindPlayback(playback: AnimPlayback, bankTimings?: BankTimings): void {
    this.playback = playback;
    this.bankTimings = bankTimings;
  }

  /**
   * The prefab's ANIM assets, for an entity that changes its bank or build at run time: AnimState:PlayAnimation finds a
   * clip of the current bank in whichever of them holds it, as the engine does.
   */
  DeclareAnimationAssets(animationArchives: readonly string[], art: AnimStateArt): void {
    this.assets = { animationArchives, art };
    this.applyArt();
  }

  /** AnimState:SetBank(bank). */
  SetBank(bank: string): void {
    if (bank !== this.bank) {
      this.bank = bank;
      if (this.bankTimings !== undefined) {
        const timings = this.bankTimings(bank);
        this.playback?.SetTimings(timings.lengths, timings.frameRates);
      }
      this.applyArt();
    }
  }

  /** AnimState:SetBuild(build), named by its archive. */
  SetBuild(buildArchive: string): void {
    if (buildArchive !== this.buildArchive) {
      this.buildArchive = buildArchive;
      this.applyArt();
    }
  }

  /** AnimState:GetBuild(): the build's name, without its archive's folder and extension. */
  GetBuild(): string {
    return (this.buildArchive ?? '').replace(/^dynamic\//, '').replace(/\.zip$/, '');
  }

  /** AnimState:GetBankHash(): the bank's own name, as SetBank takes it, in place of the engine's hash of it. */
  GetBankHash(): string {
    return this.bank ?? '';
  }

  /** AnimState:SetSkin(skin, default_build): the build anim/dynamic/<skin>.zip, or the default without a skin. */
  SetSkin(skin: string, default_build = ''): void {
    this.SetBuild(`dynamic/${skin || default_build}.zip`);
  }

  private applyArt(): void {
    if (!this.assets || this.bank === undefined || this.buildArchive === undefined) {
      return;
    }
    if (!this.sprite.setArtSource) {
      throw new Error('This sprite cannot change its bank or build');
    }
    this.sprite.setArtSource({
      animationArchives: this.assets.animationArchives,
      bank: this.bank,
      buildArchive: this.buildArchive,
      art: this.assets.art,
    });
  }

  /** AnimState:PlayAnimation(name, loop): replaces the clip and clears the queue. */
  PlayAnimation(name: string, loop = false): void {
    this.currentAnimation = name;
    this.playback?.PlayAnimation(name, loop);
    if (loop) {
      this.sprite.start(name);
    } else {
      this.sprite.playOnce(name);
    }
  }

  /** AnimState:SetPercent(name, percent): `name` held at `percent` of its length, with the queue cleared. */
  SetPercent(name: string, percent: number): void {
    if (!this.sprite.setPercent) {
      throw new Error('This sprite cannot hold a clip at a percent');
    }
    this.currentAnimation = name;
    this.sprite.setPercent(name, percent);
  }

  /** AnimState:SetFrame(frame): the playing clip continues from that frame, for the logical clock and the art alike. */
  SetFrame(frame: number): void {
    if (!this.sprite.setFrame || !this.playback) {
      throw new Error('AnimState has no logical playback clock or its sprite cannot start at a frame');
    }
    this.playback.SetFrame(frame);
    this.sprite.setFrame(frame);
  }

  /** AnimState:PushAnimation(name, loop); the loop the source omits is decided by the caller (see lua-api-map). */
  PushAnimation(name: string, loop = false): void {
    this.playback?.PushAnimation(name, loop);
    this.sprite.pushAnimation(name, loop);
  }

  /** AnimState:GetCurrentAnimationLength(): the played clip's length in seconds at its own frame rate, from the source anim.bin. */
  GetCurrentAnimationLength(): number {
    if (this.playback) {
      return this.playback.length;
    }
    if (!this.assets || this.bank === undefined || this.currentAnimation === undefined) {
      throw new Error('AnimState has no declared clip playing');
    }
    const timing = bankAnimationTiming(this.assets.animationArchives, this.currentAnimation, smallHash(this.bank));
    return timing.frames / timing.frameRate;
  }

  /** AnimState:AnimDone(); only the logical clock knows it, so an entity that never bound one is a porting error. */
  AnimDone(): boolean {
    if (!this.playback) {
      throw new Error('AnimState has no logical playback clock');
    }
    return this.playback.AnimDone();
  }

  IsCurrentAnimation(name: string): boolean {
    return this.playback?.IsCurrentAnimation(name) ?? this.currentAnimation === name;
  }

  GetCurrentAnimationTime(): number {
    if (!this.playback) {
      throw new Error('AnimState has no logical playback clock');
    }
    return this.playback.GetCurrentAnimationTime();
  }

  GetCurrentAnimationFrame(): number {
    if (!this.playback) {
      throw new Error('AnimState has no logical playback clock');
    }
    return this.playback.GetCurrentAnimationFrame();
  }

  /** The logical clock's frame, or the first one of an entity whose clips have no logical clock. */
  GetCurrentAnimationFrameOrFirst(): number {
    return this.playback?.GetCurrentAnimationFrame() ?? 0;
  }

  GetCurrentAnimationNumFrames(): number {
    if (!this.playback) {
      throw new Error('AnimState has no logical playback clock');
    }
    return this.playback.GetCurrentAnimationNumFrames();
  }

  /** AnimState:SetDeltaTimeMultiplier(multiplier). */
  SetDeltaTimeMultiplier(multiplier: number): void {
    if (!this.sprite.setPlaybackRate) {
      throw new Error('This sprite cannot change its playback rate');
    }
    this.sprite.setPlaybackRate(multiplier);
  }

  /** AnimState:Pause(): the playing clip holds its frame, on the logical clock and in the art. */
  Pause(): void {
    this.playback?.pause();
    this.SetDeltaTimeMultiplier(0);
  }
  /** AnimState:Resume(): a paused clip goes on from its frame. */
  Resume(): void {
    this.playback?.resume();
    this.SetDeltaTimeMultiplier(1);
  }
  /** AnimState:SetTime(seconds): the playing clip continues from there. */
  SetTime(seconds: number): void {
    if (!this.playback || !this.sprite.setFrame) {
      throw new Error('AnimState has no logical playback clock or its sprite cannot start at a time');
    }
    this.playback.SetTime(seconds);
    this.sprite.setFrame(this.playback.GetCurrentAnimationFrame());
  }

  /** AnimState:SetFloatParams(offset, enabled, bob): anim.ksh bobs the sprite and cuts it below the waterline. */
  SetFloatParams(offset: number, enabled: number, bob: number): void {
    this.sprite.setFloatParams(offset, enabled, bob);
  }
  /** AnimState:SetOceanBlendParams(amount): anim.ksh multiplies the colour by the ocean's under it by `amount`. */
  SetOceanBlendParams(amount: number): void {
    this.sprite.setOceanBlendParams(amount);
  }
  /** AnimState:SetMultColour(r, g, b, a): the entity's own multiplied colour; the alpha is its opacity. */
  SetMultColour(r: number, g: number, b: number, a = 1): void {
    this.sprite.setMultColour([r, g, b, a]);
  }
  /** AnimState:OverrideMultColour(r, g, b, a): the colour drawn in place of SetMultColour's. */
  OverrideMultColour(r: number, g: number, b: number, a = 1): void {
    this.sprite.setMultColour([r, g, b, a]);
  }
  /** AnimState:SetAddColour(r, g, b, a): the entity's added colour; the source's freeze tint keeps alpha 0. */
  SetAddColour(r: number, g: number, b: number, _a = 0): void {
    this.sprite.setAddColour([r, g, b]);
  }
  /**
   * AnimState:SetScale(x, y, z): the art alone is scaled, not the transform, its children or its physics; a negative x
   * mirrors it. The flat art has no depth to scale, so z (hull.lua passes one) is ignored.
   */
  SetScale(x: number, y: number, _z?: number): void {
    this.sprite.setAnimScale(x, y);
  }
}
