#!/usr/bin/env node
/**
 * The wardrobe's data and art: CLOTHING and the playable characters' base skins from the Lua tables, their Chinese
 * strings from chinese_s.po, and every build they draw. `--check` compares instead of writing.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { LuaFactory } from 'wasmoon';

const args = process.argv.slice(2);
const check = args.includes('--check');
const sourceIndex = args.indexOf('--source');
const source = sourceIndex < 0 ? '/data/copy/AssetArchive-Dev/data/DST/data' : args[sourceIndex + 1];
const scripts = join(source, 'databundles/scripts_unpacked/scripts');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = path => readFileSync(join(scripts, path), 'utf8').replaceAll('\r\n', '\n');

/** The player prefabs this project has; each has its PREFAB_SKINS, affinity list and base builds. */
const CHARACTERS = ['wilson', 'wortox', 'wanda', 'woodie'];
/** SkinsPuppet and SGwilson banks, and the item frame's bank and its rarity backgrounds. */
const ANIM_ARCHIVES = [
  'player_wardrobe',
  'accountitem_frame',
  'frame_bg',
  // characterbutton.lua's heads play idle_loop_ui.
  'player_idles_ui',
  ...CHARACTERS.map(id => `player_idles_${id}`),
];
/** The atlases images.zip does not hold. */
// popupdialog.lua's CurlyWindow draws dialogcurly_9slice.
const IMAGES = ['bg_redux_wardrobe_bg', 'lobbyscreen', 'dialogcurly_9slice'];
/**
 * The lobby's other characters (constants.lua DST_CHARACTERLIST, less the seamless swap wonkey): characterbutton.lua
 * draws each one's head in its default build, beside the default portrait and gold name. Only their default skins are
 * imported, for the loadout behind DisplayCharacterUnownedPopup; with no player prefab, the account does not own them.
 */
const HEAD_CHARACTERS = [
  'willow',
  'wolfgang',
  'wendy',
  'wx78',
  'wickerbottom',
  'wes',
  'waxwell',
  'wathgrithr',
  'webber',
  'winona',
  'warly',
  'wormwood',
  'wurt',
  'walter',
];
/** The characters whose skins' big portraits the wardrobe shows; the others keep their default portrait. */
const PORTRAIT_CHARACTERS = ['wortox', 'wanda', 'woodie'];
const UNUSED_FIELDS = ['marketable'];

const stale = [];
function emit(path, bytes) {
  const target = join(root, path);
  if (check) {
    let current;
    try {
      current = readFileSync(target);
    } catch {
      current = undefined;
    }
    if (!current?.equals(bytes)) {
      stale.push(path);
    }
    return;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
}

/** The four default clothing entries constants.lua adds. */
const defaults = [...read('constants.lua').matchAll(/^CLOTHING\.\w+_default1 =\n\{[\s\S]*?^\}/gm)].map(
  match => match[0],
);
if (defaults.length !== 4) {
  throw new Error(`Expected constants.lua to add 4 default clothing entries, found ${defaults.length}`);
}

const lua = await new LuaFactory().createEngine();
const json = await lua.doString(`
  ${read('clothing.lua')}
  ${defaults.join('\n')}
  local skins = {}
  -- prefabskin.lua CreatePrefabSkin, as far as a player's base skin reads it.
  setmetatable(_G, { __index = function(_, name) return nil end })
  function CreatePrefabSkin(name, info) info.name = name; skins[name] = info; return info end
  do
    ${read('prefabs/skinprefabs.lua').replace(/return unpack\(prefs\)\s*$/, '')}
  end
  local affinity = (function() ${read('skin_affinity_info.lua')} end)()

  do ${read('item_blacklist.lua')} end
  local function encode(value)
    local kind = type(value)
    if kind == 'string' then return string.format('%q', value) end
    if kind == 'number' or kind == 'boolean' then return tostring(value) end
    if kind ~= 'table' then return 'null' end
    if next(value) == nil then return '[]' end
    local out = {}
    if value[1] ~= nil then
      for _, item in ipairs(value) do out[#out + 1] = encode(item) end
      return '[' .. table.concat(out, ',') .. ']'
    end
    for key, item in pairs(value) do
      if type(item) ~= 'function' then out[#out + 1] = encode(key) .. ':' .. encode(item) end
    end
    return '{' .. table.concat(out, ',') .. '}'
  end
  return encode({ CLOTHING = CLOTHING, skins = skins, affinity = affinity, blacklist = ITEM_DISPLAY_BLACKLIST })
`);
lua.global.close();
const tables = JSON.parse(json);

const sorted = value =>
  Array.isArray(value) || value === null || typeof value !== 'object'
    ? value
    : Object.fromEntries(
        Object.keys(value)
          .sort()
          .map(key => [key, sorted(value[key])]),
      );
const CLOTHING = sorted(tables.CLOTHING);
for (const data of Object.values(CLOTHING)) {
  for (const field of UNUSED_FIELDS) {
    delete data[field];
  }
}

// prefabskins.lua PREFAB_SKINS[character], in its order.
const prefabSkins = read('prefabskins.lua');
const skinsOf = character => {
  const body = new RegExp(`^\\t${character} =\\s*\\{([^}]*)\\}`, 'm').exec(prefabSkins)?.[1];
  if (!body) {
    throw new Error(`prefabskins.lua has no ${character}`);
  }
  return [...body.matchAll(/"(\w+)"/g)].map(match => match[1]);
};
// The lobby's characters have their lists too, as in Lua, so IsPrefabSkinned holds for them; their skins are not imported.
const PREFAB_SKINS = Object.fromEntries(
  [...CHARACTERS, ...HEAD_CHARACTERS].map(character => [character, skinsOf(character)]),
);
const SKINS = {};
for (const name of [
  ...CHARACTERS.flatMap(character => PREFAB_SKINS[character]),
  ...HEAD_CHARACTERS.map(character => `${character}_none`),
]) {
  const info = tables.skins[name];
  if (!info?.skins?.normal_skin || info.type !== 'base') {
    throw new Error(`${name} is not a base skin`);
  }
  const { name: _name, bigportrait_anim: _portrait, assets: _assets, ...data } = info;
  for (const field of UNUSED_FIELDS) {
    delete data[field];
  }
  SKINS[name] = sorted(data);
}
const items = [...Object.keys(CLOTHING), ...Object.keys(SKINS)];
const known = new Set(items);
const ITEM_DISPLAY_BLACKLIST = Object.keys(tables.blacklist)
  .filter(name => known.has(name))
  .sort();
const SKIN_AFFINITY_INFO = Object.fromEntries(
  [...CHARACTERS, ...HEAD_CHARACTERS].map(character => [
    character,
    tables.affinity[character].filter(name => known.has(name)).sort(),
  ]),
);
emit(
  'packages/componets/src/clothing.json',
  Buffer.from(
    JSON.stringify(
      { CLOTHING, PREFAB_SKINS, SKINS, SKIN_AFFINITY_INFO, ITEM_DISPLAY_BLACKLIST, PLAYER_CHARACTERS: CHARACTERS },
      null,
      1,
    ) + '\n',
  ),
);

// The strings the wardrobe and the lobby show, keyed as under STRINGS.
const ENTRY = /^msgctxt "STRINGS\.((?:[^"\\]|\\.)*)"\nmsgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm;
const PREFIXES = [
  'UI.RARITY.',
  'UI.WARDROBESCREEN.',
  'UI.WARDROBE_POPUP.',
  'SKIN_TAG_CATEGORIES.COLLECTION.',
  'UI.LOBBYSCREEN.',
  'CHARACTER_DETAILS.',
];
const NAMES = new Set([
  ...[...items, 'none', 'missing'].flatMap(name => [`SKIN_NAMES.${name}`, `SKIN_DESCRIPTIONS.${name}`]),
  // loadoutselect.lua's quote under the portrait, and the item frame's mark on new items.
  ...items.map(name => `SKIN_QUOTES.${name}`),
  ...CHARACTERS.map(character => `CHARACTER_QUOTES.${character}`),
  'UI.SKINSSCREEN.NEW',
  // DisplayCharacterUnownedPopup's button.
  'UI.POPUPDIALOG.OK',
  // lobbyscreen.lua's titles and its character details.
  'UI.COLLECTIONSCREEN.SKINS',
  ...[...CHARACTERS, ...HEAD_CHARACTERS, 'random'].flatMap(character =>
    ['CHARACTER_TITLES', 'CHARACTER_DESCRIPTIONS', 'CHARACTER_SURVIVABILITY', 'CHARACTER_NAMES'].map(
      table => `${table}.${character}`,
    ),
  ),
]);
const strings = {};
for (const [, key, msgid, msgstr] of read('languages/chinese_s.po').matchAll(ENTRY)) {
  if (!NAMES.has(key) && !PREFIXES.some(prefix => key.startsWith(prefix))) {
    if (!CHARACTERS.some(character => key === `NAMES.${character.toUpperCase()}`)) {
      continue;
    }
  }
  let node = strings;
  const path = key.split('.');
  for (const part of path.slice(0, -1)) {
    node = node[part] ??= {};
  }
  node[path.at(-1)] = JSON.parse(`"${msgstr || msgid}"`);
}
const unnamed = items.filter(name => !name.endsWith('default1') && !strings.SKIN_NAMES[name]);
if (unnamed.length) {
  throw new Error(`No Chinese name for ${unnamed.join(', ')}`);
}
emit('packages/widget/src/skin_strings.json', Buffer.from(JSON.stringify(sorted(strings), null, 1) + '\n'));

// Every build the tables name: a clothing item's or base skin's own, and each skin mode's.
const builds = new Set();
for (const [name, data] of [...Object.entries(CLOTHING), ...Object.entries(SKINS)]) {
  // A default entry's build only has its icon.
  builds.add(data.build_name_override ?? name);
  for (const build of Object.values(data.skins ?? {})) {
    builds.add(build);
  }
}
// characterbutton.lua SetCharacter: a character without skin data, such as random, wears the build of its own name.
builds.add('random');
const bundle = unzipSync(readFileSync(join(source, 'databundles/anim_dynamic.zip')), {
  filter: file => builds.has(/^anim\/dynamic\/(.*)\.zip$/.exec(file.name)?.[1]),
});
for (const build of [...builds].sort()) {
  const path = `anim/dynamic/${build}`;
  if (!bundle[`${path}.zip`]) {
    throw new Error(`anim_dynamic.zip has no ${build}`);
  }
  emit(`public/dst/data/${path}.zip`, Buffer.from(bundle[`${path}.zip`]));
  emit(`public/dst/data/${path}.dyn`, readFileSync(join(source, `${path}.dyn`)));
}
const files = [
  ...ANIM_ARCHIVES.map(name => `anim/${name}.zip`),
  ...IMAGES.flatMap(name => [`images/${name}.xml`, `images/${name}.tex`]),
  // characterutil.lua SetHeroNameTexture_Gold: the lobby characters' gold names.
  ...HEAD_CHARACTERS.flatMap(character => [
    `images/names_gold_cn_${character}.xml`,
    `images/names_gold_cn_${character}.tex`,
  ]),
];
for (const file of files) {
  emit(`public/dst/data/${file}`, readFileSync(join(source, file)));
}
// skinsutils.lua GetPortraitNameForItem: a default skin's own portrait, else the shared one or the build's.
const portraits = new Set([
  ...PORTRAIT_CHARACTERS.flatMap(character => PREFAB_SKINS[character]).map(name =>
    name.endsWith('_none') ? name : (SKINS[name].share_bigportrait_name ?? SKINS[name].build_name_override ?? name),
  ),
  // characterutil.lua SetSkinnedOvalPortraitTexture: the lobby characters' default portraits.
  ...HEAD_CHARACTERS.map(character => `${character}_none`),
]);
const portraitXml = unzipSync(readFileSync(join(source, 'databundles/bigportraits.zip')), {
  filter: file => portraits.has(/^bigportraits\/(.*)\.xml$/.exec(file.name)?.[1]),
});
for (const name of [...portraits].sort()) {
  const xml = portraitXml[`bigportraits/${name}.xml`];
  if (!xml) {
    throw new Error(`bigportraits.zip has no ${name}`);
  }
  emit(`public/dst/data/bigportraits/${name}.xml`, Buffer.from(xml));
  emit(`public/dst/data/bigportraits/${name}.tex`, readFileSync(join(source, `bigportraits/${name}.tex`)));
}
if (stale.length) {
  throw new Error(`Missing or outdated: ${stale.slice(0, 10).join(', ')}${stale.length > 10 ? ', ...' : ''}`);
}
console.log(
  `${check ? 'Checked' : 'Imported'} ${items.length} skins, ${builds.size} builds, ${files.length} UI files and ${portraits.size} portraits`,
);
process.exit(0);
