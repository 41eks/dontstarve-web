// Shares the game's item catalog and save validator with the DST importer.
import { createInterface } from 'node:readline';
import { stdin } from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('../../', import.meta.url)),
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { SAVE_CATALOG } = await server.ssrLoadModule('/src/save/catalog.ts');
  if (process.argv.includes('--validate')) {
    const { deserializeSave } = await server.ssrLoadModule('/src/save/deserialize.ts');
    for await (const line of createInterface({ input: stdin })) {
      const [path, text, player] = JSON.parse(line);
      try {
        deserializeSave(text, SAVE_CATALOG, player ?? undefined);
      } catch (error) {
        throw new Error(`${path}: ${error.message}`);
      }
    }
  } else {
    const { noArtItemPrefabIds } = await server.ssrLoadModule('/src/scenePrefabs/items.ts');
    // Making the definitions reads nothing from the item world: an inert one is enough to list them.
    const inertWorld = new Proxy({}, { get: () => () => undefined });
    printCatalog(SAVE_CATALOG, noArtItemPrefabIds(inertWorld));
  }
} finally {
  await server.close();
}

function printCatalog(catalog, noArtItems) {
  const fields = [
    'maxStack',
    'maxUses',
    'useStep',
    'keepsDepleted',
    'maxFuel',
    'perishTime',
    'equippable',
    'canGoInContainer',
    'containerSlots',
    'savesSubmersible',
    'savesHarvest',
    'savesWeight',
  ];
  const items = Object.fromEntries(
    Object.entries(catalog.items).map(([itemId, spec]) => [
      itemId,
      Object.fromEntries(fields.filter(field => spec[field] !== undefined).map(field => [field, spec[field]])),
    ]),
  );
  const skins = Object.fromEntries(
    Object.entries(catalog.skins).map(([skinId, skin]) => [skinId, skin.itemId ?? null]),
  );
  process.stdout.write(JSON.stringify({ items, skins, noArtItems }));
}
