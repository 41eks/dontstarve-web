import type { PrefabDisplay, SpriteResources, SpriteState } from '@dontstarve-web/display';
import type { AnimState } from '@dontstarve-web/animation/animState';
import { createArchiveEntity, type EntityTask, type PrefabInstance } from './prefabInstance';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { animationLengths } from './animationTimings';
import { PlaySound, type SoundHandle } from './sound';
import { polarLight } from './stafflight';
import { SPRITE_SCALE } from '@dontstarve-web/animation/units';
import { createSignal, readonlySignal, GetTime } from '@dontstarve-web/signals';

/** The moonbase, by the AnimState it declares to its display. */
type MoonbaseOwner = PrefabInstance & { readonly staffAnimState: AnimState };

interface Fx {
  readonly key: string;
  instance: PrefabInstance;
  display: PrefabDisplay;
  animation: SpriteState;
  /** The FX's own DoTaskInTime(..., inst.Remove). */
  removaltask?: EntityTask;
  createdAt: number;
}
const PATH = 'dontstarve/common/together/moonbase/';
/** stafflight.lua's DoPeriodicTask(.1, pulse_light). */
const PULSE_PERIOD = 0.1;
const SHOWN = readonlySignal(createSignal(true));
/** The lunar_fx and star_cold clips, from the source anim.bin. */
const BEAM_LENGTHS = animationLengths('moonbase_fx.zip'),
  COLD_LENGTHS = animationLengths('star_cold.zip');
const COLD_IDLES = ['idle_loop', 'idle_loop2', 'idle_loop3'];
let nextId = 0;
/** positronbeam.lua SetBank("lunar_fx"), SetBuild("moonbase_fx"). */
const beamSource = (sprites: SpriteResources) =>
  sprites.archive({ animationArchive: 'moonbase_fx.zip', buildArchives: ['moonbase_fx.zip'], bank: 'lunar_fx' });
/** stafflight.lua SetBank/SetBuild("star_cold"), its shadow layer hidden, at the staff light's scale. */
const coldSource = (sprites: SpriteResources) =>
  sprites.archive(
    {
      animationArchive: 'star_cold.zip',
      buildArchives: ['star_cold.zip'],
      bank: 'star_cold',
      hiddenLayers: ['shadow'],
    },
    { scale: SPRITE_SCALE * 0.92 },
  );

/**
 * positronbeam.lua and stafflight.lua's nonpersistent, parented staffcoldlightfx branch. Each effect is an entity drawn
 * at the moonbase's foot point, declared on the moonbase's sprite in the SetFinalOffset order the sources give it.
 */
export class MoonbaseEffects {
  private readonly effects = new Set<Fx>();
  private front?: Fx;
  private back?: Fx;
  private pulse?: Fx;
  private cold?: Fx;
  private beamSound?: SoundHandle;
  private coldSound?: SoundHandle;
  private readonly oneShots = new Set<SoundHandle>();
  private lightstarttask?: EntityTask;
  private lightstoptask?: EntityTask;
  private readonly owner: MoonbaseOwner;
  /** The world's shared sources: moonbase_fx for the beam and pulse, star_cold for the staff's cold light. */
  private readonly sprites: SpriteResources;
  constructor(owner: MoonbaseOwner, sprites: SpriteResources) {
    this.owner = owner;
    this.sprites = sprites;
  }
  private create(prefab: string, clip: string, sortLayer: number, cold = false): Fx {
    const source = cold ? coldSource(this.sprites) : beamSource(this.sprites);
    const { instance, display } = createArchiveEntity(
      prefab,
      source,
      { name: clip, billboard: true },
      prefab,
      entity => {
        entity.persists = false;
        entity.addTag(cold ? 'HASHEATER' : 'FX');
        // positronbeam.lua 38 and 103, stafflight.lua 108
        entity.sprite.setAnimState(entity.AnimState.json);
        entity.AnimState.SetBloomEffectHandle();
        entity.sprite.setLightOverride(1);
      },
      this.owner.status,
    );
    const animstate = new AnimPlayback(cold ? COLD_LENGTHS : BEAM_LENGTHS, event => instance.PushEvent(event));
    instance.AnimState.BindPlayback(animstate);
    instance.onRemove(() => animstate.dispose());
    const fx: Fx = {
      key: `${prefab}:${nextId++}`,
      instance,
      display,
      animation: instance.sprite,
      createdAt: GetTime(),
    };
    this.effects.add(fx);
    this.owner.sprite.attachFx(fx.key, { sprite: instance.sprite, display, active: SHOWN, sortLayer });
    return fx;
  }
  private remove(fx: Fx): void {
    if (!this.effects.delete(fx)) {
      return;
    }
    this.owner.sprite.detachFx(fx.key);
    fx.instance.remove();
    fx.display.dispose();
  }
  private removeAfter(fx: Fx, time: number): void {
    fx.removaltask?.Cancel();
    fx.removaltask = fx.instance.DoTaskInTime(time, () => this.remove(fx));
  }
  private startLight(): void {
    this.cancelLight();
    this.lightstarttask = this.owner.DoTaskInTime(3 / 30, owner => {
      owner.light.set({ radius: 6, intensity: 0.75, falloff: 0.75, colour: [128 / 255, 128 / 255, 1] });
      // moonbase.lua 77-79
      if (!this.cold) {
        this.owner.staffAnimState.SetBloomEffectHandle();
      }
    });
  }
  private stopLight(): void {
    this.cancelLight();
    this.lightstoptask = this.owner.DoTaskInTime(9 / 30, owner => {
      owner.light.set(null);
      // moonbase.lua 44-46
      if (!this.cold) {
        this.owner.staffAnimState.ClearBloomEffectHandle();
      }
    });
  }
  private cancelLight(): void {
    this.lightstarttask?.Cancel();
    this.lightstarttask = undefined;
    this.lightstoptask?.Cancel();
    this.lightstoptask = undefined;
  }
  private sound(event: 'beam_level_up' | 'beam_stop' | 'beam_stop_fail'): void {
    for (const sound of this.oneShots) {
      if (!sound.isPlaying()) {
        this.oneShots.delete(sound);
      }
    }
    this.oneShots.add(PlaySound(`${PATH}${event}` as const, this.owner.position));
  }
  start(level: 1 | 2 | 3, restored = false): void {
    if (this.front && this.back) {
      this.setLevel(level, false);
      return;
    }
    this.back = this.create('positronbeam_back', 'lunar_back_pre', 0);
    this.front = this.create('positronbeam_front', 'lunar_front_pre', 2);
    for (const [fx, layer] of [
      [this.back, 'back'],
      [this.front, 'front'],
    ] as const) {
      // PlayAnimation("lunar_"..layer.."_pre"), PushAnimation("lunar_"..layer.."_loop", true).
      if (restored) {
        fx.instance.AnimState.PlayAnimation(`lunar_${layer}_loop`, true);
      } else {
        fx.instance.AnimState.PlayAnimation(`lunar_${layer}_pre`);
        fx.instance.AnimState.PushAnimation(`lunar_${layer}_loop`, true);
      }
    }
    this.pulse = this.create('positronpulse', 'lunar_2_loop', 3);
    this.pulse.instance.AnimState.PlayAnimation('lunar_2_loop', true);
    this.pulse.animation.setVisible(false);
    this.beamSound = PlaySound(`${PATH}beam`, this.owner.position);
    if (!restored) {
      this.sound('beam_level_up');
    }
    this.setLevel(level, false);
    this.startLight();
  }
  setLevel(level: 1 | 2 | 3, playSound = true): void {
    if (!this.pulse) {
      return;
    }
    this.pulse.animation.setVisible(level > 1);
    if (level > 1) {
      if (!this.pulse.instance.AnimState.IsCurrentAnimation(`lunar_${level}_loop`)) {
        this.pulse.instance.AnimState.PlayAnimation(`lunar_${level}_loop`, true);
      }
      if (playSound) {
        this.sound('beam_level_up');
      }
    }
    this.beamSound?.setParameter?.('intensity', level === 1 ? 0 : level === 2 ? 0.6 : 0.9);
  }
  finish(): void {
    if (!this.pulse) {
      return;
    }
    const pulse = this.pulse;
    this.pulse = undefined;
    this.beamSound?.stop();
    this.beamSound = undefined;
    this.sound('beam_stop');
    pulse.animation.setVisible(true);
    pulse.instance.AnimState.PlayAnimation('lunar_full_pst');
    // DoTaskInTime(AnimState:GetCurrentAnimationLength() + 2 * FRAMES, inst.Remove)
    this.removeAfter(pulse, pulse.instance.AnimState.GetCurrentAnimationLength() + 2 / 30);
  }
  stop(): void {
    if (this.pulse) {
      this.remove(this.pulse);
      this.pulse = undefined;
    }
    this.beamSound?.stop();
    this.beamSound = undefined;
    if (this.front || this.back) {
      for (const [fx, layer] of [
        [this.front, 'front'],
        [this.back, 'back'],
      ] as const) {
        if (fx) {
          if (layer === 'front') {
            this.sound('beam_stop_fail');
          }
          // PlayAnimation("lunar_"..layer.."_pst"), ListenForEvent("animover", inst.Remove) and
          // DoTaskInTime(GetCurrentAnimationLength() + FRAMES, inst.Remove).
          fx.instance.AnimState.PlayAnimation(`lunar_${layer}_pst`);
          fx.instance.ListenForEvent('animover', () => this.remove(fx));
          this.removeAfter(fx, fx.instance.AnimState.GetCurrentAnimationLength() + 1 / 30);
        }
      }
      this.front = undefined;
      this.back = undefined;
      this.stopLight();
    } else {
      this.lightstarttask?.Cancel();
    }
  }
  showCold(): void {
    if (this.cold) {
      return;
    }
    const cold = (this.cold = this.create('staffcoldlightfx', 'appear', 1, true));
    // moonbase.lua 165-167
    if (!this.owner.light.peek()) {
      this.owner.staffAnimState.SetBloomEffectHandle();
    }
    // PlayAnimation("appear"), then ListenForEvent("animover", PlayRandomStarIdle).
    cold.instance.AnimState.PlayAnimation('appear');
    cold.instance.ListenForEvent('animover', () =>
      cold.instance.AnimState.PlayAnimation(COLD_IDLES[Math.floor(Math.random() * COLD_IDLES.length)]),
    );
    // DoPeriodicTask(.1, pulse_light): the light is first enabled by the first pulse, a period after spawning.
    cold.instance.DoPeriodicTask(PULSE_PERIOD, inst => inst.light.set(polarLight(GetTime() - cold.createdAt)));
    this.coldSound = PlaySound('dontstarve/common/staff_coldlight_LP', this.owner.position);
  }
  hideCold(): void {
    if (this.cold) {
      this.remove(this.cold);
      this.cold = undefined;
      // moonbase.lua 175-177
      if (!this.owner.light.peek()) {
        this.owner.staffAnimState.ClearBloomEffectHandle();
      }
    }
    this.coldSound?.stop();
    this.coldSound = undefined;
  }
  dispose(): void {
    this.cancelLight();
    this.beamSound?.stop();
    this.coldSound?.stop();
    for (const sound of this.oneShots) {
      sound.stop();
    }
    this.oneShots.clear();
    for (const fx of this.effects) {
      this.remove(fx);
    }
    this.front = this.back = this.pulse = this.cold = undefined;
    this.owner.light.set(null);
  }
}
