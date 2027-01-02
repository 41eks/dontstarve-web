import type { Page } from '@playwright/test';

/** Puts the mouse on the ground ahead of the player, which stands mid-screen: c_spawn spawns at ConsoleWorldPosition. */
export async function pointAtGround(page: Page): Promise<void> {
  const canvas = (await page.locator('canvas[data-game-canvas]').boundingBox())!;
  await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height * 0.3);
}
