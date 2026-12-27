import { expect, it } from 'vitest';
import { StatusDisplays, type StatusArt } from '../../packages/ui/src/badge/status-displays';
import type { BadgeOwner } from '../../packages/ui/src/badge/owner';
import type { HealthBadge } from '../../packages/ui/src/badge/health-badge';
import { OldAgeBadge } from '../../packages/ui/src/badge/wanda-age-badge';
import type { UiAnimAsset } from '../../packages/animation/src/uiAnim';
import { UiDisplay, type UiNode } from '../../packages/display/src/uiDisplay';
import { playerStatsFixture } from '../fixtures/playerStatsFixture';
import { bindWorldContent, createSignal, scheduler } from '../../packages/signals/src';
import { createTestWorldSources } from '../fixtures/worldContentFixture';
import { addComponent } from '../../packages/prefab/src/components';
import { Health } from '../../packages/componets/src/health';
import { HealthSyncer } from '../../packages/componets/src/healthsyncer';
import type { PlatformEntity } from '../../packages/prefab/src/walkablePlatformMap';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SpriteState } from '../../packages/display/src';
import { OldAger } from '../../packages/componets/src/oldager';
import { Wereness } from '../../packages/componets/src/wereness';

/**
 * Art with the source clips' frame counts and no images: these tests read the badges' state, not their pixels. Each
 * frame places its own (missing) image, so frames stay distinct pictures.
 */
function art(name: string, clips: Record<string, number>): UiAnimAsset {
  return {
    buildPackage: { build: { name, atlasNames: [], symbols: new Map() }, atlases: [] },
    atlases: [],
    animations: new Map(
      Object.entries(clips).map(([clip, frames]) => [
        clip,
        {
          name: clip,
          facing: 0,
          bankHash: 0,
          frameRate: 30,
          frames: Array.from({ length: frames }, (_, index) => ({
            elements: [{ imageHash: index, imageIndex: 0, layerHash: 0, matrix: [1, 0, 0, 1, 0, 0], z: 0 }],
          })),
        },
      ]),
    ),
    tinted: new Map(),
  };
}

const EFFIGY_CLIPS = { effigy_activate: 10, effigy_idle: 1, effigy_deactivate: 12 };

function statusArt(): StatusArt {
  const meter = art('status_meter', { bg: 1, anim: 100, frame: 23, open: 6, close: 6 });
  const pulse = art('hunger_health_pulse', { pulse: 24, on: 6, on_loop: 30, off: 6, idle: 2 });
  const arrow = art('sanity_arrow', {
    neutral: 4,
    arrow_loop_increase_most: 10,
    arrow_loop_decrease: 10,
    arrow_loop_decrease_more: 10,
    arrow_loop_decrease_most: 10,
  });
  // sanity_arrow's "neutral" is four identical empty frames.
  arrow.animations.get('neutral')!.frames = Array.from({ length: 4 }, () => ({ elements: [] }));
  return {
    effigy: art('effigy_button', { break: 10 }),
    oldage: art('status_oldage', { anim: 1, year: 1, day: 1 }),
    were: art('status_were', { frame: 23, new: 12, destroy: 22 }),
    moisture: { meter, icon: art('status_wet', {}), arrow },
    boat: {
      meter,
      boat: art('status_boat', {
        open_pre: 5,
        open_pst: 5,
        close_pre: 4,
        close_pst: 6,
        arrow_pre: 4,
        arrow_loop: 20,
        arrow_pst: 5,
      }),
    },
    hunger: { meter, pulse, icon: art('status_hunger', {}), arrow },
    health: {
      meter,
      pulse,
      icon: art('status_health', EFFIGY_CLIPS),
      arrow,
      buff: art('status_abigail', { buff_none: 2 }),
    },
    sanity: {
      meter,
      pulse,
      icon: art('status_sanity', { frame: 23, transition_sanity: 11, transition_lunacy: 11 }),
      arrow,
    },
  };
}

/** Draws `nodes` on a canvas that paints nothing (the stub art has no images), counting its repaints. */
function countingDisplay(nodes: readonly UiNode[]) {
  let draws = 0;
  const context = new Proxy(
    {},
    { get: (_target, key) => () => (key === 'clearRect' ? draws++ : undefined), set: () => true },
  );
  const canvas = { width: 1, height: 1, getContext: () => context } as unknown as HTMLCanvasElement;
  const size = createSignal({ width: 100, height: 100 });
  const display = new UiDisplay({ canvas, nodes, size, view: { width: 100, height: 100 } });
  return { display, draws: () => draws };
}

const PULSE_MS = (24 / 30) * 1000;

it('follows the stat delta events: numbers, pulse-delayed warnings and arrows', () => {
  const player = playerStatsFixture({ health: 100, hunger: 50, sanity: 150 });
  const status = new StatusDisplays(statusArt(), player);
  expect([status.heart.number, status.stomach.number, status.brain.number]).toEqual(['100', '50', '150']);

  // A hit below a third of max health pulses red, and the warning waits for the pulse to finish.
  player.stats.health.DoDelta(-60);
  expect(status.heart.number).toBe('40');
  status.advance(PULSE_MS - 50);
  expect(status.heart.warningVisible).toBe(false);
  status.advance(100);
  expect(status.heart.warningVisible).toBe(true);

  // Starving over time warns at once (no pulse) and turns the health arrow down.
  player.stats.hunger.DoDelta(-50, true);
  status.advance(1);
  expect(status.stomach.warningVisible).toBe(true);
  expect((status.heart as HealthBadge).arrow).toBe('arrow_loop_decrease_most');

  // sanity.lua's rate scale drives the brain's arrow.
  player.stats.sanity.dapperness = 0.5;
  player.stats.sanity.OnUpdate(1);
  status.advance(1);
  expect(status.brain.arrow).toBe('arrow_loop_increase_most');
  status.dispose();
});

it('swaps the sanity badge to lunacy six frames after the mode change, and stops listening on dispose', () => {
  const player = playerStatsFixture({ sanity: 100 });
  const status = new StatusDisplays(statusArt(), player);
  player.stats.sanity.EnableLunacy(true, 'test');
  expect(status.brain.mode).toBe(0);
  status.advance(5 * (1000 / 30));
  expect(status.brain.mode).toBe(0);
  status.advance(2 * (1000 / 30));
  expect(status.brain.mode).toBe(1);

  status.dispose();
  player.stats.hunger.DoDelta(-30);
  expect(status.stomach.number).not.toBe(String(Math.ceil(player.stats.hunger.current)));
});

it('redraws a badge only when its picture changes, not on every clock tick', async () => {
  const player = playerStatsFixture({ health: 100, hunger: 50, sanity: 150 });
  const status = new StatusDisplays(statusArt(), player);
  const { display, draws } = countingDisplay(status.heart.nodes);
  const advance = (dt: number) => {
    display.update(dt);
    status.advance(dt);
  };
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const frame = 1000 / 30;
  // circleframe2 plays its "frame" animation once and the bufficon its buff_none, then both hold.
  advance(1000);
  await settle();
  const idle = draws();

  // Idle: no pulse, no warning and the neutral arrow looping identical frames, so advancing draws nothing new.
  advance(10 * frame);
  await settle();
  expect(draws()).toBe(idle);

  // A hit pulses red and redraws once per pulse frame, never within a frame.
  player.stats.health.DoDelta(-10);
  await settle();
  const hit = draws();
  expect(hit).toBe(idle + 1);
  advance(1);
  await settle();
  expect(draws()).toBe(hit);
  advance(frame);
  await settle();
  expect(draws()).toBe(hit + 1);
  // Once the pulse holds its last frame, the badge is still again.
  advance(PULSE_MS);
  await settle();
  const settled = draws();
  advance(PULSE_MS);
  await settle();
  expect(draws()).toBe(settled);

  // Badge:OnGainFocus shows the number.
  status.heart.focused = true;
  await settle();
  expect(draws()).toBe(settled + 1);
  display.dispose();
  status.dispose();
});

it('opens the moisture meter in rain, settles dry, and only redraws when its picture changes', async () => {
  const rainRate = createSignal(0);
  const unbind = bindWorldContent({ ...createTestWorldSources(), rainRate });
  const player = playerStatsFixture({});
  const moisture = player.components.moisture!;
  const status = new StatusDisplays(statusArt(), player);
  const meter = status.moisturemeter;
  const { display, draws } = countingDisplay(meter.nodes);
  const advance = (dt: number) => {
    display.update(dt);
    status.advance(dt);
  };
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  try {
    expect(meter.active.value).toBe(false);
    rainRate.set(1);
    moisture.OnUpdate(20);
    expect(moisture.GetMoisture()).toBeCloseTo(15);
    expect(meter.active.value).toBe(true);
    expect(meter.number).toBe('15');
    expect(meter.arrow).toBe('arrow_loop_increase_most');
    advance(1000);
    await settle();

    rainRate.set(0);
    moisture.OnUpdate(1);
    expect(moisture.GetMoisture()).toBeLessThan(15);
    expect(meter.arrow).toBe('arrow_loop_decrease');
    moisture.DoDelta(-100);
    expect(meter.active.value).toBe(false);
    expect(meter.arrow).toBe('neutral');
    advance(1000);
    await settle();
    const closed = draws();
    moisture.OnUpdate(1);
    advance(1000);
    await settle();
    expect(draws()).toBe(closed);

    moisture.SetMoistureLevel(42);
    expect(meter.active.value).toBe(true);
    moisture.ForceDry(true);
    expect(meter.active.value).toBe(false);
    rainRate.set(1);
    moisture.OnUpdate(10);
    expect(moisture.GetMoisture()).toBe(0);
    moisture.ForceDry(false);
    moisture.OnUpdate(10);
    expect(meter.active.value).toBe(true);
    const saved = player.GetPersistData();
    const restored = playerStatsFixture({});
    restored.SetPersistData(saved);
    expect(restored.components.moisture!.GetMoisture()).toBeCloseTo(moisture.GetMoisture());
    restored.remove();
  } finally {
    display.dispose();
    status.dispose();
    player.remove();
    unbind();
  }
});

it('shows the effigy to an attuned player, and gives an attuned ghost the resurrect button until it is lost', async () => {
  const player = playerStatsFixture({ health: 40 });
  const tags = new Set<string>();
  player.components.attuner = { HasAttunement: (tag: string) => tags.has(tag) } as never;
  const proxy = { IsAttunableType: (tag: string) => tag === 'remoteresurrector' } as never;
  const status = new StatusDisplays(statusArt(), player);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    await settle();
    expect(status.heart.effigy).toBe(false);
    tags.add('remoteresurrector');
    player.PushEvent('gotnewattunement', { proxy });
    status.advance(499);
    expect(status.heart.effigy).toBe(false);
    status.advance(1);
    expect(status.heart.effigy).toBe(true);
    // The living see it on the heart only.
    expect(status.resurrectbuttonShown.value).toBe(false);

    player.ghostMode.set(true);
    await settle();
    expect(status.isghostmode.value).toBe(true);
    expect(status.resurrectbuttonShown.value).toBe(true);

    // Losing one of two effigies keeps the button.
    player.PushEvent('attunementlost', { proxy });
    status.advance(600);
    expect(status.resurrectbuttonShown.value).toBe(true);
    tags.clear();
    player.PushEvent('attunementlost', { proxy });
    status.advance(500);
    expect(status.resurrectbuttonShown.value).toBe(false);
    expect(status.resurrectbuttonfx.shown).toBe(true);
    expect(status.heart.effigy).toBe(false);
  } finally {
    status.dispose();
    player.remove();
  }
});

it("shows Wanda's age as a clock: the hands turn with her years, and aging pulses until it stops", () => {
  const player = playerStatsFixture({ health: 60 });
  player.addTag('health_as_oldage');
  const { health } = player.components;
  health.SetMaxHealth(60);
  const oldager = addComponent(player, 'oldager', OldAger);
  health.redirect = (_inst, ...args) => oldager.OnTakeDamage(...args);
  const status = new StatusDisplays(statusArt(), player);
  const heart = status.heart as OldAgeBadge;
  try {
    expect(heart).toBeInstanceOf(OldAgeBadge);
    expect([heart.number, heart.hands.year]).toEqual(['20', 0]);

    // Half a year at oldager's base rate.
    oldager.OnUpdate(20);
    status.advance(1);
    expect(heart.hands.days).toBeCloseTo(180);
    expect(heart.number).toBe('20');

    // 75 damage is 30 years, dealt over time: nothing changes until they pass.
    health.DoDelta(-75);
    expect(heart.number).toBe('20');
    oldager.OnUpdate(10);
    expect(oldager.damage_remaining).toBe(0);
    expect(heart.number).toBe('50');
    expect(heart.hands.year).toBeCloseTo(180);
    expect(heart.pulseClip).toBe('on');
    status.advance(249);
    expect(heart.pulseClip).toBe('on');
    status.advance(1);
    expect(heart.pulseClip).toBe('off');

    // It warns in the last tenth of her years, not the last third.
    oldager.OnTakeDamage(-55);
    oldager.OnUpdate(10);
    expect(health.GetPercent()).toBeLessThan(0.33);
    expect(heart.warningVisible).toBe(false);
    oldager.OnTakeDamage(-10);
    oldager.OnUpdate(10);
    expect(health.GetPercent()).toBeLessThanOrEqual(0.1);
    expect(heart.warningVisible).toBe(true);
  } finally {
    status.dispose();
    player.remove();
  }
});

it("puts Woodie's were meter in the stomach's place while he is transformed, but not while he is a ghost", async () => {
  const player = playerStatsFixture({ hunger: 50 });
  const wereness = addComponent(player, 'wereness', Wereness);
  const weremode = createSignal(0);
  const owner: BadgeOwner = {
    weremode,
    ghostMode: player.ghostMode,
    components: player.components,
    hasTag: tag => player.hasTag(tag),
    GetCurrentPlatform: () => player.GetCurrentPlatform(),
    ListenForEvent: (event, fn) => player.ListenForEvent(event, fn as never),
  };
  const status = new StatusDisplays(statusArt(), owner);
  const badge = status.wereness!;
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const shown = () => [status.stomach.shown, badge.shown];
  try {
    await settle();
    expect(shown()).toEqual([true, false]);
    expect(badge.shatterfx.shown).toBe(false);

    wereness.SetPercent(1);
    wereness.SetDrainRate(-1);
    player.addTag('beaver');
    weremode.set(1);
    await settle();
    expect(shown()).toEqual([false, true]);
    expect(badge.number).toBe('100');
    // The badge drains ahead of the component's own updates.
    status.advance(10_000);
    expect(badge.number).toBe('90');
    expect(badge.arrow).toBe('arrow_loop_decrease_more');
    wereness.DoDelta(-60);
    expect(badge.number).toBe('40');

    player.ghostMode.set(true);
    await settle();
    expect(badge.shown).toBe(false);
    player.ghostMode.set(false);
    await settle();
    expect(shown()).toEqual([false, true]);

    weremode.set(0);
    await settle();
    expect(shown()).toEqual([true, false]);
    expect(badge.shatterfx.shown).toBe(true);
  } finally {
    status.dispose();
    player.remove();
  }
});

it('opens the boat meter aboard, shows and pulses its health, points at a leak, and closes ashore', () => {
  const player = playerStatsFixture({});
  const status = new StatusDisplays(statusArt(), player);
  const meter = status.boatmeter;
  const { display } = countingDisplay(meter.nodes);
  const advance = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      display.update(1000 / 30);
      status.advance(1000 / 30);
      scheduler.advance(1 / 30);
    }
  };
  const boat: PrefabInstance & { readonly components: { healthsyncer?: HealthSyncer } } = new PrefabInstance(
    'boat',
    new SpriteState({ name: '' }),
  );
  const health = addComponent(boat, 'health', Health, 200);
  addComponent(boat, 'healthsyncer', HealthSyncer).max_health = 200;
  const platform = boat as unknown as PlatformEntity;
  advance(2);
  expect([meter.stateName, meter.active.value]).toEqual(['closed', false]);

  player.PushEvent('got_on_platform', platform);
  advance(2);
  expect([meter.stateName, meter.active.value]).toEqual(['open_pre', false]);
  advance(20);
  expect([meter.stateName, meter.active.value, meter.number]).toEqual(['open', true, '200']);
  expect(meter.badge.playback.value!.clip).toMatchObject({ name: 'anim', percent: 0 });

  health.DoDelta(-50.5);
  advance(1);
  expect(meter.number).toBe('150');
  expect(meter.icon.look.value.tint).toEqual([1, 0, 0]);
  advance(7);
  expect(meter.icon.look.value.tint).toEqual([1, 1, 1]);

  boat.addTag('is_leaking');
  advance(1);
  expect(meter.leak_anim.playback.value).toMatchObject({
    clip: { name: 'arrow_pre' },
    queue: [{ name: 'arrow_loop' }],
  });
  boat.removeTag('is_leaking');
  advance(1);
  expect(meter.leak_anim.playback.value!.clip.name).toBe('arrow_pst');

  player.PushEvent('got_off_platform', platform);
  advance(20);
  expect([meter.stateName, meter.active.value]).toEqual(['closed', false]);
  display.dispose();
  status.dispose();
});
