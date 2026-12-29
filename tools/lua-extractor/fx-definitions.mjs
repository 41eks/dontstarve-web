#!/usr/bin/env node
/**
 * world_fx.ts definitions generated from DST's scripts/fx.lua, the table prefabs/fx.lua MakeFx turns into one-shot
 * effects. An entry is generated only when every field it sets has an FxDefinition field that does the same, its build
 * archive is mirrored under public/dst/data/anim with the clip in it or in the bank's archive, and its sound is in
 * packages/prefab/src/sound.ts; any other entry is
 * listed in the output with the reason, for a port to add by hand (world_fx.ts's own FX_PREFABS wins over these).
 *
 *   node tools/lua-extractor/fx-definitions.mjs [--source-root <DST scripts>] [--check]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { unzipSync } from 'fflate';
import luaparse from 'luaparse';

const repo = fileURLToPath(new URL('../..', import.meta.url));
export const OUTPUT = 'packages/prefab/src/generated/fxDefinitions.ts';

/** The hooks of fx.lua's `fns` table that an FxDefinition field states. UsePointFiltering is not rendered. */
const NAMED_FNS = new Map([
  ['FinalOffset1', { finalOffset: 1 }],
  ['FinalOffset2', { finalOffset: 2 }],
  ['FinalOffset3', { finalOffset: 3 }],
  ['GroundOrientation', { ground: true }],
  ['UsePointFiltering', {}],
]);

/**
 * Keys of fx.lua entries that MakeFx reads and that FxDefinition expresses. `bloom` (SetBloomEffectHandle) has no
 * renderer here, as fire.ts notes, and is listed instead; `autorotate` copies the parent's rotation, and fx.spawn gives
 * an effect no parent; `nofaced` leaves the billboard as it is; `onrecyclefn` undoes `fn` before MakeFx's pool reuses the
 * entity, and an effect here is not reused.
 */
const MAPPED = new Set([
  'name',
  'bank',
  'build',
  'anim',
  'sound',
  'sounddelay',
  'sound2',
  'sounddelay2',
  'tint',
  'tintalpha',
  'transform',
  'fn',
  'onrecyclefn',
  'bloom',
  'autorotate',
  'nofaced',
  'fourfaced',
  'sixfaced',
  'eightfaced',
]);

/** The engine constants a number expression in fx.lua may use. */
const CONSTANTS = new Map([['FRAMES', 1 / 30]]);

/** The value of a number expression: literals, unary minus and + - * / of them. */
function number(node) {
  if (node?.type === 'NumericLiteral') {
    return node.value;
  }
  if (node?.type === 'Identifier') {
    return CONSTANTS.get(node.name);
  }
  if (node?.type === 'UnaryExpression' && node.operator === '-') {
    const value = number(node.argument);
    return value === undefined ? undefined : -value;
  }
  if (node?.type === 'BinaryExpression' && ['+', '-', '*', '/'].includes(node.operator)) {
    const [a, b] = [number(node.left), number(node.right)];
    if (a === undefined || b === undefined) {
      return undefined;
    }
    return { '+': a + b, '-': a - b, '*': a * b, '/': a / b }[node.operator];
  }
  return undefined;
}

/** The name `X` of a member `table.X` of one of fx.lua's file-local helper tables, `fns` and `Tint`. */
const helper = (node, table) =>
  node?.type === 'MemberExpression' && node.base.type === 'Identifier' && node.base.name === table
    ? node.identifier.name
    : undefined;

/** `[x, y, z]` of `Vector3(x, y, z)` with number expressions, `Tint.BLACK` or `UniformScale(n)`. */
function vector(node) {
  if (helper(node, 'Tint') === 'BLACK') {
    return [0, 0, 0];
  }
  if (node?.type === 'CallExpression' && node.base.type === 'Identifier' && node.base.name === 'UniformScale') {
    const scale = number(node.arguments[0]);
    return scale === undefined ? undefined : [scale, scale, scale];
  }
  if (node?.type !== 'CallExpression' || node.base.type !== 'Identifier' || node.base.name !== 'Vector3') {
    return undefined;
  }
  const values = node.arguments.map(number);
  return values.length === 3 && !values.includes(undefined) ? values : undefined;
}

const text = node => (node?.type === 'StringLiteral' ? JSON.parse(node.raw.replace(/^'(.*)'$/, '"$1"')) : undefined);

/** The FxDefinition fields of an fn hook, or undefined for one that does more than they state. */
function hookFields(node) {
  if (helper(node, 'fns')) {
    return NAMED_FNS.get(helper(node, 'fns'));
  }
  // `function(inst) inst.AnimState:SetFinalOffset(n) end` with n above 0: drawn after what shares its foot point.
  if (node.type === 'FunctionDeclaration' && node.body.length === 1) {
    const [statement] = node.body;
    const call = statement.type === 'CallStatement' ? statement.expression : undefined;
    const method = call?.base.type === 'MemberExpression' && call.base.indexer === ':' ? call.base : undefined;
    const offset = call?.arguments.length === 1 ? number(call.arguments[0]) : undefined;
    if (
      method?.identifier.name === 'SetFinalOffset' &&
      method.base.type === 'MemberExpression' &&
      method.base.identifier.name === 'AnimState' &&
      offset > 0
    ) {
      return { finalOffset: offset };
    }
  }
  return undefined;
}

/**
 * Whether the archive's anim.bin has a clip `anim`: its names are length-prefixed strings, a uint32 then the bytes.
 * world_fx.ts plays the clip from the build's archive, as fx.lua names both.
 */
function hasClip(path, anim) {
  const files = unzipSync(readFileSync(path), { filter: file => file.name === 'anim.bin' });
  const bin = files['anim.bin'];
  if (!bin) {
    return false;
  }
  const name = Buffer.from(anim, 'latin1');
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32LE(name.length);
  return Buffer.from(bin).includes(Buffer.concat([prefix, name]));
}

/** The sound events packages/prefab/src/sound.ts has: the keys of its `sounds` table. */
function portedSounds() {
  const source = readFileSync(join(repo, 'packages/prefab/src/sound.ts'), 'utf8');
  return new Set([...source.matchAll(/^ {2}'([^']+)': \{/gm)].map(([, path]) => path));
}

/** `{ entries: [[name, definition]], skipped: Map<reason, names[]> }` of fx.lua. */
export function fxDefinitions(sourceRoot) {
  const chunk = luaparse.parse(readFileSync(join(sourceRoot, 'fx.lua'), 'utf8'), { luaVersion: '5.1' });
  const local = chunk.body.find(
    statement =>
      statement.type === 'LocalStatement' &&
      statement.variables[0]?.name === 'fx' &&
      statement.init[0]?.type === 'TableConstructorExpression',
  );
  if (!local) {
    throw new Error(`No \`local fx = { ... }\` in ${join(sourceRoot, 'fx.lua')}`);
  }
  const sounds = portedSounds();
  const entries = [];
  const unrendered = [];
  const skipped = new Map();
  const skip = (name, reason) => skipped.set(reason, [...(skipped.get(reason) ?? []), name]);
  for (const field of local.init[0].fields) {
    const table = field.value;
    if (table?.type !== 'TableConstructorExpression') {
      continue;
    }
    const values = new Map(
      table.fields
        .filter(entry => entry.type === 'TableKey' || entry.type === 'TableKeyString')
        .map(entry => [entry.key.name ?? text(entry.key), entry.value]),
    );
    const name = text(values.get('name'));
    if (!name) {
      continue;
    }
    const other = [...values.keys()].filter(key => !MAPPED.has(key));
    if (other.length) {
      skip(name, `sets ${other.sort().join(', ')}`);
      continue;
    }
    const [bank, build, anim, sound, sound2] = ['bank', 'build', 'anim', 'sound', 'sound2'].map(key =>
      text(values.get(key)),
    );
    if (!bank || !build || !anim) {
      skip(name, 'bank, build or anim is not a string');
      continue;
    }
    if ((values.has('sound') && !sound) || (values.has('sound2') && !sound2)) {
      skip(name, 'sound is not a string');
      continue;
    }
    if ((sound && !sounds.has(sound)) || (sound2 && !sounds.has(sound2))) {
      skip(name, 'its sound is not in sound.ts');
      continue;
    }
    const [soundDelay, sound2Delay] = ['sounddelay', 'sounddelay2'].map(key =>
      values.has(key) ? number(values.get(key)) : 0,
    );
    if (soundDelay === undefined || sound2Delay === undefined) {
      skip(name, 'a sound delay is not a number expression');
      continue;
    }
    // MakeFx: twofaced, else eightfaced, else sixfaced, else unless nofaced SetFourFaced. FxDefinition has no two.
    const flag = key => values.get(key)?.type === 'BooleanLiteral' && values.get(key).value;
    const facings = flag('eightfaced') ? 8 : flag('sixfaced') ? 6 : flag('nofaced') ? undefined : 4;
    const archive = `${build}.zip`;
    const path = join(repo, 'public/dst/data/anim', archive);
    if (!existsSync(path)) {
      skip(name, 'its archive is not mirrored under public/dst/data/anim');
      continue;
    }
    // The clip may be in the bank's archive instead (ocean_splash_small1: bank splash_weregoose_fx).
    const bankPath = join(repo, 'public/dst/data/anim', `${bank}.zip`);
    const animArchive = hasClip(path, anim)
      ? undefined
      : existsSync(bankPath) && hasClip(bankPath, anim)
        ? `${bank}.zip`
        : null;
    if (animArchive === null) {
      skip(name, `neither ${archive} nor a mirrored ${bank}.zip has the clip`);
      continue;
    }
    const tint = values.has('tint') ? vector(values.get('tint')) : undefined;
    const opacity = values.has('tintalpha') ? number(values.get('tintalpha')) : undefined;
    const transform = values.has('transform') ? vector(values.get('transform')) : undefined;
    if ((values.has('tint') && !tint) || (values.has('tintalpha') && opacity === undefined)) {
      skip(name, 'tint or tintalpha is not a number expression');
      continue;
    }
    // MakeFx's AnimState:SetScale(transform:Get()); a uniform one draws as FxDefinition's scale on an effect with no
    // children.
    if (values.has('transform') && (!transform || transform.some(value => value !== transform[0]))) {
      skip(name, 'transform is not a uniform scale');
      continue;
    }
    const hooked = values.has('fn') ? hookFields(values.get('fn')) : {};
    if (!hooked) {
      skip(name, 'its fn does more than FinalOffset or GroundOrientation');
      continue;
    }
    entries.push([
      name,
      {
        archive,
        ...(animArchive ? { animArchive } : {}),
        bank,
        anim,
        ...(sound ? { sound } : {}),
        ...(soundDelay ? { soundDelay } : {}),
        ...(sound2 ? { sound2 } : {}),
        ...(sound2Delay ? { sound2Delay } : {}),
        ...(facings ? { facings } : {}),
        ...(tint ? { tint } : {}),
        ...(opacity !== undefined ? { opacity } : {}),
        ...(transform ? { scale: transform[0] } : {}),
        ...hooked,
      },
    ]);
    if (flag('bloom')) {
      unrendered.push(name);
    }
  }
  return { entries, unrendered, skipped };
}

const literal = value =>
  Array.isArray(value)
    ? `[${value.map(literal).join(', ')}]`
    : typeof value === 'string'
      ? `'${value}'`
      : String(value);

/** The generated module. */
export function fxModule({ entries, unrendered, skipped }) {
  const lines = [
    '// Generated by tools/lua-extractor/fx-definitions.mjs from DST scripts/fx.lua; do not edit.',
    '// pnpm fx:definitions rewrites it; world_fx.ts spreads it under its own FX_PREFABS, which win.',
    '',
    '/** fx.lua entries whose every field has an FxDefinition field that does the same. */',
    'export const FX_LUA_PREFABS = {',
    ...entries.map(
      ([name, definition]) =>
        `  ${/^[A-Za-z_]\w*$/.test(name) ? name : `'${name}'`}: { ${Object.entries(definition)
          .map(([key, value]) => `${key}: ${literal(value)}`)
          .join(', ')} },`,
    ),
    '} as const;',
    '',
    `// Generated without what has no renderer here, SetBloomEffectHandle (${unrendered.length}):`,
    `//   ${unrendered.join(' ')}`,
    ...[...skipped]
      .sort((a, b) => b[1].length - a[1].length)
      .flatMap(([reason, names]) => [`// Not generated (${names.length}), ${reason}:`, `//   ${names.join(' ')}`]),
    '',
  ];
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      'source-root': { type: 'string', default: process.env.DST_LUA_ROOT },
      check: { type: 'boolean', default: false },
    },
  });
  if (!values['source-root']) {
    throw new Error('Pass --source-root <DST scripts directory> or set DST_LUA_ROOT');
  }
  const found = fxDefinitions(values['source-root']);
  const module = fxModule(found);
  const path = join(repo, OUTPUT);
  if (values.check) {
    if (!existsSync(path) || readFileSync(path, 'utf8') !== module) {
      console.error(`${OUTPUT} is out of date; run pnpm fx:definitions`);
      process.exit(1);
    }
  } else {
    writeFileSync(path, module);
  }
  const count = [...found.skipped.values()].reduce((sum, names) => sum + names.length, 0);
  console.log(`${found.entries.length} fx.lua entries generated, ${count} not:`);
  for (const [reason, names] of [...found.skipped].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${String(names.length).padStart(4)} ${reason}`);
  }
}
