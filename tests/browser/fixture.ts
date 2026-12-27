import { advanceAnimatedBackgrounds, mountGameUi } from '../../packages/ui/src';

const { crafting } = mountGameUi({ assetBaseUrl: '/dst/data/ui/' });
crafting.setMaterialSummary({ cutgrass: 3, twigs: 17 });

// The page has no game loop; the panels' clips advance as they do in the game's front tasks.
let last = performance.now();
const tick = (now: number) => {
  advanceAnimatedBackgrounds(Math.max(0, now - last) / 1000);
  last = now;
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
