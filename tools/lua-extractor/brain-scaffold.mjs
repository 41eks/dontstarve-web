/**
 * `--scaffold brains/<name>.lua`: a whole brain file as one TS module. A brain is a `Class(Brain, ctor)` with local
 * functions and methods, the layout of a component, so the class scaffold of component-scaffold.mjs writes it; this
 * module adds what a brain port is in packages/brains/src: a class that extends `Brain<Inst>` (brain.ts), whose
 * constructor calls `super(inst)` where the Lua calls `Brain._ctor(self, inst)`, and whose `OnStart` and other hooks
 * of the base are `protected override`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { emitClassFileScaffold } from './component-scaffold.mjs';
import { stringValue } from './lua-eval.mjs';

const BRAIN_FILE = /^brains\/[\w-]+\.lua$/;

export function isBrainScaffold(value) {
  return BRAIN_FILE.test(value);
}

const PACKAGES = new URL('../../packages/', import.meta.url);

/** The hooks brain.ts lets a brain define: its `protected` methods, abstract or optional. */
function brainHooks() {
  const text = readFileSync(new URL('brains/src/brain.ts', PACKAGES), 'utf8');
  return new Set([...text.matchAll(/^\s*protected (?:abstract )?(\w+)\??\(/gm)].map(([, name]) => name));
}

/** `require "behaviours/wander"` or `local X = require("brains/braincommon")`: the module it requires. */
function requiredModule(statement) {
  const call =
    statement.type === 'CallStatement'
      ? statement.expression
      : statement.type === 'LocalStatement' && statement.init.length === 1
        ? statement.init[0]
        : undefined;
  if (!call || call.base?.type !== 'Identifier' || call.base.name !== 'require') {
    return undefined;
  }
  const argument = call.type === 'StringCallExpression' ? call.argument : call.arguments?.[0];
  return stringValue(argument);
}

/** Where the TS port of a required `behaviours/` or `brains/` module is, relative to packages/brains/src. */
function requireNote(statement) {
  const required = requiredModule(statement);
  const [folder, name] = required?.split('/') ?? [];
  if (!['behaviours', 'brains'].includes(folder) || !name) {
    return undefined;
  }
  const path = `${folder}/src/${name}.ts`;
  return existsSync(fileURLToPath(new URL(path, PACKAGES)))
    ? `import from '${folder === 'brains' ? `./${name}` : `../../${folder}/src/${name}`}'`
    : `packages/${path} is not ported yet`;
}

/** A TS scaffold of a whole Lua brain file (see the module comment and README "A whole brain"). */
export function emitBrainScaffold(source, file, options = {}) {
  const overrides = brainHooks();
  return emitClassFileScaffold(source, file, options, {
    bases: {
      Brain: {
        heritage: owner => `Brain<${owner.name}Inst>`,
        instType: owner => `${owner.name}Inst`,
        preamble: owner =>
          `/** The entity ${file} reads: add what its functions use to BrainInst. */\nexport type ${owner.name}Inst = BrainInst;`,
        overrides,
      },
    },
    noteOf: requireNote,
    eventModule: '../../componets/src/entityEvents',
    // OnStart's tree, which uses most of them, is one hole until it is ported.
    exportFunctions: true,
    imports: ["import type { BrainInst } from '../../behaviours/src/types';", "import { Brain } from './brain';"],
  });
}
