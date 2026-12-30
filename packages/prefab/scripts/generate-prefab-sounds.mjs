// Splits sound.ts's events into the ones the world needs from the start and the ones each prefab needs once one of its
// entities wakes. An event is a prefab's when its path appears only in that prefab's own Lua (its prefab file, the
// stategraphs and brains those files name) or when a profile recorded the prefab playing it and no shared Lua names it.
// A skin's Lua (skinprefabs.lua) names events for the prefab it skins. What only the player's shared Lua plays from a
// bank only characters declare belongs to those characters. An event whose path no Lua spells out, as one
// SGmonkey builds from inst.soundtype, belongs to the prefabs whose assets declare its sound bank; under a prefix shared
// Lua appends to (componentutil.lua's "dontstarve/impacts/impact_") it is global. A shard's world
// (forest or cave) owns what only its own prefab files and the components only they add name, and the banks they
// declare: it is loaded with that world. Anything else (shared components, commonstates, the player, world.lua,
// widgets, or a bank the player declares) stays global.
// prefabDependencies.json lists each prefab's `prefabs` dependencies, as the engine loads them with it: its sounds and its
// effects' art are loaded with them. The prefabs and the files that make them come from running each prefab file's top
// level (tools/profile/prefab-table.mjs).
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readPrefabTable } from '../../../tools/profile/prefab-table.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const luaRoot =
  process.env.DST_LUA_ROOT ?? '/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts';
const target = join(repo, 'packages/prefab/src/prefabSounds.json');
const dependenciesTarget = join(repo, 'packages/prefab/src/prefabDependencies.json');
const check = process.argv.includes('--check');

// The player and the world are always loaded, so what only their Lua plays is global too.
const GLOBAL_PREFAB_FILE =
  /^prefabs\/(player_common.*|wilson|world|forest|cave|forest_network|cave_network|shard_network)\.lua$/;
// Each shard's world: what only these files name is loaded with that world, not with the other.
const WORLD_FILE = /^prefabs\/(forest|cave)(_network)?\.lua$/;
const worldOf = file => file.match(WORLD_FILE)?.[1];
const SHARED_STATEGRAPH = /^stategraphs\/(commonstates|SGwilson.*)\.lua$/;
// haptics.lua maps events to controller rumble and plays nothing.
const IGNORED_FILES = new Set(['haptics.lua']);

async function luaFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await luaFiles(path)));
    } else if (entry.name.endsWith('.lua')) {
      out.push(path);
    }
  }
  return out;
}

function literals(source) {
  const found = new Set();
  for (const match of source.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g)) {
    found.add(match[1] ?? match[2]);
  }
  return found;
}

const soundSource = await readFile(join(repo, 'packages/prefab/src/sound.ts'), 'utf8');
const body = soundSource.slice(soundSource.indexOf('const sounds = {'), soundSource.indexOf('} as const;'));
const events = [...body.matchAll(/^ {2}(?:'([^']+)'|"([^"]+)"): /gm)].map(match => match[1] ?? match[2]);
const eventSet = new Set(events);

const files = new Map();
for (const path of await luaFiles(luaRoot)) {
  const source = await readFile(path, 'utf8');
  files.set(relative(luaRoot, path).replaceAll('\\', '/'), { source, literals: literals(source) });
}

// The prefabs each prefab file makes and their `prefabs` dependencies, from the files run as the engine loads them.
const { prefabs: prefabTable, failed } = await readPrefabTable(luaRoot);
if (failed.length) {
  throw new Error(`Prefab files that did not load:\n${failed.join('\n')}`);
}
// A skin is loaded with the prefab it skins: what its Lua names is that prefab's.
const namesByFile = new Map();
for (const [name, { file, skins }] of prefabTable) {
  (namesByFile.get(file) ?? namesByFile.set(file, []).get(file)).push(skins ?? name);
}
// fx.lua is the table prefabs/fx.lua makes one prefab of per entry: each sound belongs to the entry it is in.
const fxOwners = new Map();
{
  let name;
  for (const match of files.get('fx.lua').source.matchAll(/\bname\s*=\s*"([^"]+)"|"([^"]+)"/g)) {
    if (match[1]) {
      name = match[1];
    } else if (name) {
      if (!fxOwners.has(match[2])) {
        fxOwners.set(match[2], new Set());
      }
      fxOwners.get(match[2]).add(name);
    }
  }
}
// skinprefabs.lua makes one skin per CreatePrefabSkin block: each sound belongs to the prefab its block skins.
const skinOwners = new Map();
for (const block of files
  .get('prefabs/skinprefabs.lua')
  .source.split(/\bCreatePrefabSkin\(/)
  .slice(1)) {
  const base = block.match(/\bbase_prefab\s*=\s*"([^"]+)"/)?.[1];
  if (!base) {
    continue;
  }
  for (const literal of literals(block)) {
    (skinOwners.get(literal) ?? skinOwners.set(literal, new Set()).get(literal)).add(base);
  }
}
// The world files that add each component: a component only they add is that world's.
const componentWorlds = new Map();
for (const [file, { source }] of files) {
  for (const match of source.matchAll(/AddComponent\(\s*"(\w+)"/g)) {
    const worlds = componentWorlds.get(match[1]) ?? componentWorlds.set(match[1], new Set()).get(match[1]);
    worlds.add(worldOf(file) ?? 'global');
  }
}
const ownerNames = (file, event) => {
  if (file === 'fx.lua') {
    return fxOwners.has(event) ? [...fxOwners.get(event)] : undefined;
  }
  if (file === 'prefabs/skinprefabs.lua') {
    return skinOwners.has(event) ? [...skinOwners.get(event)] : undefined;
  }
  const world = worldOf(file);
  if (world) {
    return [world];
  }
  const component = file.match(/^components\/(\w+)\.lua$/)?.[1];
  if (component) {
    const worlds = componentWorlds.get(component);
    return worlds && !worlds.has('global') ? [...worlds] : undefined;
  }
  if (GLOBAL_PREFAB_FILE.test(file) || SHARED_STATEGRAPH.test(file)) {
    return undefined;
  }
  if (file.startsWith('prefabs/')) {
    return namesByFile.get(file);
  }
  const sg = file.match(/^stategraphs\/(SG\w+)\.lua$/);
  const brain = file.match(/^(brains\/\w+)\.lua$/);
  const key = sg?.[1] ?? brain?.[1];
  if (!key) {
    return undefined;
  }
  const users = [];
  for (const [prefabFile, names] of namesByFile) {
    if (files.get(prefabFile).literals.has(key)) {
      if (GLOBAL_PREFAB_FILE.test(prefabFile)) {
        return undefined;
      }
      users.push(...names);
    }
  }
  return users.length ? users : undefined;
};

// Shared Lua also builds paths from a prefix: componentutil.lua's GetCreatureImpactSound appends the target's kind and
// size to "dontstarve/impacts/impact_". Every event under such a prefix is global, whichever prefab spells it out.
const sharedPrefixes = [...files]
  .filter(
    ([file]) => !IGNORED_FILES.has(file) && file !== 'fx.lua' && !file.startsWith('prefabs/') && !ownerNames(file),
  )
  .flatMap(([, { literals }]) => [...literals].filter(literal => /^\w+\/.*_$/.test(literal)));

const owners = new Map();
const global = new Set();
for (const event of events) {
  if (sharedPrefixes.some(prefix => event.startsWith(prefix))) {
    global.add(event);
    continue;
  }
  const named = [...files]
    .filter(([file, { literals }]) => !IGNORED_FILES.has(file) && literals.has(event))
    .map(([file]) => file);
  if (named.length === 0) {
    continue;
  }
  const prefabs = new Set();
  for (const file of named) {
    const names = ownerNames(file, event);
    if (!names) {
      global.add(event);
      break;
    }
    for (const name of names) {
      prefabs.add(name);
    }
  }
  if (!global.has(event)) {
    owners.set(event, prefabs);
  }
}

// Recorded plays add the prefab that played an event; an event no Lua names belongs to the prefabs that played it.
const snapshotDir = join(repo, 'tools/profile/snapshots');
for (const name of (await readdir(snapshotDir)).filter(file => file.endsWith('.json')).sort()) {
  const snapshot = JSON.parse(await readFile(join(snapshotDir, name), 'utf8'));
  const recorded = JSON.stringify(snapshot.recordings ?? []);
  for (const match of recorded.matchAll(/"([^"\\]+)"/g)) {
    const event = match[1];
    if (!eventSet.has(event) || global.has(event)) {
      continue;
    }
    if (!owners.has(event)) {
      owners.set(event, new Set());
    }
    owners.get(event).add(snapshot.prefab);
  }
}
// An event no Lua spells out belongs to the prefabs whose assets declare its sound bank (Asset("SOUND",
// "sound/<bank>.fsb")), or to a world declaring it; a bank the player or world.lua declares is loaded from the start.
const banksOf = new Map();
for (const match of body.matchAll(/^ {2}(?:'([^']+)'|"([^"]+)"): \{([\s\S]*?)^ {2}\},?$/gm)) {
  banksOf.set(match[1] ?? match[2], new Set([...match[3].matchAll(/bank: '([^']+)'/g)].map(bank => bank[1])));
}
const declaring = new Map();
for (const [name, { file, soundBanks, skins }] of prefabTable) {
  const owner = worldOf(file) ?? (GLOBAL_PREFAB_FILE.test(file) ? 'global' : (skins ?? name));
  for (const bank of soundBanks) {
    (declaring.get(bank) ?? declaring.set(bank, new Set()).get(bank)).add(owner);
  }
}
for (const event of events) {
  if (global.has(event) || owners.get(event)?.size) {
    continue;
  }
  const named = new Set([...(banksOf.get(event) ?? [])].flatMap(bank => [...(declaring.get(bank) ?? [])]));
  if (named.size && !named.has('global')) {
    owners.set(event, named);
  }
}
// What the player's own Lua names (its prefab files, SGwilson and commonstates) is spawned by the player. An effect a
// prefab lists in its `prefabs` loads with that prefab: every character lists the effects all players spawn, and the
// player's character loads with its dependencies from the start; one only an item lists (wortox_reviver's
// wortox_teleport_reviver_top) loads with that item. The events of an effect no prefab lists are global.
const PLAYER_FILE = /^(prefabs\/(player_common.*|wilson)|stategraphs\/(commonstates|SGwilson.*))\.lua$/;
// Only effects count, the names of prefabs whose file tags them FX (or fx.lua's): the player's Lua also names tags and
// creatures it tests for, as "spider".
const effects = new Set(fxOwners.size ? [...fxOwners.values()].flatMap(names => [...names]) : []);
for (const [file, names] of namesByFile) {
  if (/AddTag\(\s*"FX"\s*\)/.test(files.get(file).source)) {
    names.forEach(name => effects.add(name));
  }
}
// The world's prefab files list what the whole world loads; they are not dependencies a prefab loads with.
const WORLD_PREFAB_FILE = /^prefabs\/(world|forest|cave|forest_network|cave_network|shard_network)\.lua$/;
const listed = new Set();
for (const { file, dependencies: named } of prefabTable.values()) {
  if (!WORLD_PREFAB_FILE.test(file)) {
    named.forEach(name => listed.add(name));
  }
}
const alwaysLoaded = new Set();
for (const [file, { literals: named }] of files) {
  if (PLAYER_FILE.test(file)) {
    for (const literal of named) {
      if (effects.has(literal) && !listed.has(literal)) {
        alwaysLoaded.add(literal);
      }
    }
  }
}
for (const event of events) {
  const names = owners.get(event);
  if (!names || names.size === 0 || [...names].some(name => alwaysLoaded.has(name))) {
    owners.delete(event);
    global.add(event);
  }
}
// What only the player's shared Lua plays (SGwilson's portal_jumpout plays wortox/soul/hop_out) from a bank only
// characters declare (wortox.lua's Asset("SOUND", "sound/wortox.fsb")) is those characters': it loads with the player
// when it is one of them.
const characters = new Set(
  [...namesByFile]
    .filter(([file]) => /\bMakePlayerCharacter\(/.test(files.get(file).source))
    .flatMap(([, names]) => names),
);
for (const event of global) {
  const named = [...files].filter(([file, { literals }]) => !IGNORED_FILES.has(file) && literals.has(event));
  const banks = [...(banksOf.get(event) ?? [])];
  if (!named.length || !banks.length || !named.some(([file]) => PLAYER_FILE.test(file))) {
    continue;
  }
  const declared = banks.map(bank => [...(declaring.get(bank) ?? [])]);
  if (!declared.every(names => names.length && names.every(name => characters.has(name)))) {
    continue;
  }
  // The other files that name it keep their owners (fx.lua's wortox_soul_spawn_fx plays hop_out too).
  const others = named.filter(([file]) => !PLAYER_FILE.test(file)).map(([file]) => ownerNames(file, event));
  if (others.every(names => names?.length && !names.some(name => alwaysLoaded.has(name)))) {
    global.delete(event);
    owners.set(event, new Set([...declared.flat(), ...others.flat()]));
  }
}

const sounds = {};
for (const [event, names] of owners) {
  for (const name of names) {
    (sounds[name] ??= new Set()).add(event);
  }
}
const dependencies = {};
// A skin's `prefabs` are loaded with the prefab it skins. A character's, wilson's too, load with the player.
for (const [name, { file, dependencies: named, skins }] of prefabTable) {
  if (!WORLD_PREFAB_FILE.test(file) && named.length) {
    const owner = skins ?? name;
    dependencies[owner] = new Set([...(dependencies[owner] ?? []), ...named]);
  }
}

const output = { global: events.filter(event => global.has(event)), prefabs: {} };
for (const name of Object.keys(sounds).sort()) {
  output.prefabs[name] = events.filter(event => sounds[name].has(event));
}
const dependencyOutput = {};
for (const name of Object.keys(dependencies).sort()) {
  dependencyOutput[name] = [...dependencies[name]].sort();
}

const written = [
  [target, `${JSON.stringify(output, null, 1)}\n`],
  [dependenciesTarget, `${JSON.stringify(dependencyOutput, null, 1)}\n`],
];
const owned = events.length - output.global.length;
if (check) {
  for (const [file, text] of written) {
    if ((await readFile(file, 'utf8')) !== text) {
      console.error(`${relative(repo, file)} differs from the generated manifest`);
      process.exit(1);
    }
  }
} else {
  for (const [file, text] of written) {
    await writeFile(file, text);
  }
}
console.log(
  `${check ? 'Checked' : 'Wrote'} ${events.length} events: ${output.global.length} global, ${owned} owned by ` +
    `${Object.keys(output.prefabs).length} prefabs; dependencies of ${Object.keys(dependencyOutput).length} prefabs`,
);
