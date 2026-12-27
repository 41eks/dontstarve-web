import { expect, test } from '@playwright/test';

test('dwarf stars decode the source WAVs and stop independent loops on removal', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      errors.push(message.text());
    }
  });
  await page.goto('/tests/browser/dst-lighting.html');
  const result = await page.evaluate(async url => {
    const { prepareStarAudioCheck } = await import(url);
    return prepareStarAudioCheck() as Promise<{
      samples: { loop: boolean; length: number; channels: number; sampleRate: number }[];
      casting: {
        beforeSoundFrame: number;
        onSoundFrame: number;
        afterCastSources: number;
        casts: number;
        cancelledBeforeSound: boolean;
        duration: number;
        loop: boolean;
      };
    }>;
  }, '/tests/browser/stafflight-sound-fixture.ts');
  const { samples, casting } = result;
  expect(casting).toMatchObject({
    // New sources while the cast advances: none before castspell's frame 13, its cast sound on it, nothing after.
    beforeSoundFrame: 0,
    onSoundFrame: 1,
    afterCastSources: 1,
    casts: 1,
    cancelledBeforeSound: true,
    loop: false,
  });
  expect(casting.duration).toBeCloseTo(129478 / 44100, 3);
  // staff_star_LP's sounddef spawns a new wave every 0.2-0.4 s, up to three at once, instead of looping one: no source
  // loops, the star's loop and its staff_star_create one-shot alike.
  expect(samples.map(({ loop }) => loop)).toEqual([false, false, false, false, false, false]);
  // decodeAudioData resamples to the browser's device sample rate.
  expect(samples[1].length / samples[1].sampleRate).toBeCloseTo(61917 / 44100, 3);
  expect(samples[0].length / samples[0].sampleRate).toBeCloseTo(50275 / 44100, 3);
  expect(samples.every(({ channels }) => channels === 1)).toBe(true);
  await page.mouse.click(5, 5);
  const check = (action: string) =>
    page.evaluate(
      value =>
        (
          window as unknown as {
            checkStarAudio: (action: string) => {
              state: string;
              restoredRemoved: boolean;
              playing: boolean[];
            };
          }
        ).checkStarAudio(value),
      action,
    );
  await expect.poll(async () => (await check('inspect')).state).toBe('running');
  // The restored star expires: its removal kills its own loop, and the other stars' loops play on.
  const expired = await check('expire');
  expect(expired.restoredRemoved).toBe(true);
  expect(expired.playing).toEqual([true, true, false]);
  expect((await check('dispose')).playing).toEqual([false, false, false]);
  await expect.poll(async () => (await check('inspect')).state).toBe('closed');
  expect(errors).toEqual([]);
});
