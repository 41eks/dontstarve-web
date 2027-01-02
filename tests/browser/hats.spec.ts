import { expect, test } from '@playwright/test';

const modules = {
  hats: '/packages/prefab/src/hats.ts',
  inventory: '/tests/fixtures/testInventory.ts',
  ents: '/tests/fixtures/entsFixture.ts',
  world: '/tests/fixtures/worldContentFixture.ts',
  ui: '/packages/ui/src/index.ts',
  atlas: '/packages/animation/src/imageAtlas.ts',
};

test('all hats have inventory icons; craft respects single hats and nonconsumed tools', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/tests/browser/fixture.html');
  const result = await page.evaluate(async modules => {
    // The burnable hats' propagators follow the season, and search the world's Ents as they are removed.
    (await import(modules.world)).bindTestWorld();
    (await import(modules.ents)).testEnts();
    const { HAT_IDS, HAT_DEFINITIONS, HAT_ITEM_SPECS, HAT_RECIPES } = await import(modules.hats);
    const { createInventoryStore } = await import(modules.inventory);
    const { inventorySlotAddress, equipmentSlotAddress, INVENTORY_RECIPES } = await import(modules.ui);
    const { loadImageAtlas } = await import(modules.atlas);
    const missingIcons: string[] = [];
    for (const id of HAT_IDS) {
      const { icon, atlas } = HAT_ITEM_SPECS[id];
      const sprite = (await loadImageAtlas('/dst/data/databundles/images.zip', atlas)).require(icon);
      if (!sprite.pixels.some((v: number, index: number) => index % 4 === 3 && v > 0)) {
        missingIcons.push(id);
      }
    }
    const store = createInventoryStore([{ slot_index: 0, id: 'cutgrass', num: 24 }]);
    const crafted = [store.craft(INVENTORY_RECIPES.strawhat), store.craft(INVENTORY_RECIPES.strawhat)];
    const hatStacks = store
      .exportState()
      .slots.flatMap(({ item }: { item: { itemId: string; count: number } | null }) =>
        item?.itemId === 'strawhat' ? [item.count] : [],
      );
    const equipped = store.applySlotChanges([
      { slot: inventorySlotAddress(1), itemId: 'strawhat', delta: -1 },
      { slot: equipmentSlotAddress('head'), itemId: 'strawhat', delta: 1 },
    ]);
    const unequipped = store.applySlotChanges([
      { slot: equipmentSlotAddress('head'), itemId: 'strawhat', delta: -1 },
      { slot: inventorySlotAddress(2), itemId: 'strawhat', delta: 1 },
    ]);
    const woodie = createInventoryStore([
      { slot_index: 0, id: 'log', num: 6 },
      { slot_index: 1, id: 'pinecone', num: 1 },
    ]);
    const noTool = woodie.craft(HAT_RECIPES.woodcarvedhat);
    woodie.add('lucy', 1);
    const withTool = woodie.craft(HAT_RECIPES.woodcarvedhat);
    return {
      hatCount: HAT_IDS.length,
      sourceRecipes: Object.keys(HAT_RECIPES).length,
      missingIcons,
      crafted,
      hatStacks,
      equipped,
      unequipped,
      noTool,
      withTool,
      toolCount: woodie.materialSummary().lucy,
      balloonCraftable: Boolean(INVENTORY_RECIPES.balloonhat),
      droppedHatHasRecipe: Boolean(HAT_RECIPES.walrushat),
      mirrorPaths: Object.values(HAT_DEFINITIONS).every((hat: any) => hat.archive.startsWith('hat_')),
    };
  }, modules);
  expect(result).toEqual({
    hatCount: 86,
    sourceRecipes: 51,
    missingIcons: [],
    crafted: [true, true],
    hatStacks: [1, 1],
    equipped: true,
    unequipped: true,
    noTool: false,
    withTool: true,
    toolCount: 1,
    balloonCraftable: false,
    droppedHatHasRecipe: false,
    mirrorPaths: true,
  });
});
