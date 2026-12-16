import { readdir } from 'node:fs/promises';

/** The snapshots shared by profile generation, scaffold commands and integration tests. */
export function profileSnapshotFile(prefab) {
  return new URL(`../lua-extractor/snapshots/${prefab}.json`, import.meta.url);
}

/** Loads each prefab profile from its config module, in filename order. */
export async function loadProfiles() {
  const files = await readdir(new URL('.', import.meta.url));
  const profiles = await Promise.all(
    files
      .filter(name => name.endsWith('-config.mjs'))
      .sort()
      .map(async name => (await import(new URL(name, import.meta.url))).default),
  );
  return Object.fromEntries(profiles.filter(profile => profile?.prefab).map(profile => [profile.prefab, profile]));
}
