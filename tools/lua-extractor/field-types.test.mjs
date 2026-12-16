import assert from 'node:assert/strict';
import test from 'node:test';
import { emitComponentScaffold } from './component-scaffold.mjs';
import { knownTypes, typeParts } from './field-types.mjs';
import { analyzeState } from './state-analysis.mjs';
import { parseLua } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';

/** The facts of the fields of `self` that `fn` reads in a component file, by name. */
function factsOf(source, file) {
  const chunk = parseLua(source);
  const { fact, hints } = analyzeState(source, file, chunk);
  const facts = {};
  const read = chunk.body.find(
    node => node.type === 'FunctionDeclaration' && node.identifier.identifier?.name === 'Read',
  );
  read.body.forEach(statement =>
    walkLua(statement, node => {
      if (node.type === 'MemberExpression' && node.base.name === 'self') {
        const { types, typeSource } = fact(node);
        facts[node.identifier.name] = { types, typeSource };
      }
    }),
  );
  return { facts, hints: hints(read) };
}

test('only the outermost union of a type has members', () => {
  assert.deepEqual(typeParts('Map<string | number, X> | null'), ['Map<string | number, X>', 'null']);
  assert.deepEqual(typeParts('(a: number) => string | undefined'), ['(a: number) => string | undefined']);
  assert.deepEqual(typeParts('((a: number) => void) | undefined'), ['((a: number) => void)', 'undefined']);
  assert.deepEqual(typeParts('"a | b" | 1'), ['"a | b"', '1']);
  assert.deepEqual(knownTypes('number (seconds) | nil'), ['number', 'undefined']);
  assert.deepEqual(knownTypes('number', true), ['number', 'undefined']);
  assert.equal(knownTypes('number | unknown'), undefined);
});

test('a field says what it holds and where that is known from', () => {
  const { facts, hints } = factsOf(
    `local InventoryItem = Class(function(self, inst)
      self.owner = nil
      self.count = 1
      self.mixed = 1
    end)
    function InventoryItem:Set(owner, x)
      self.owner = owner
      self.count = nil
      self.mixed = false
      self.other = x
    end
    function InventoryItem:Read()
      return self.owner, self.count, self.mixed, self.other
    end
    return InventoryItem`,
    'components/inventoryitem.lua',
  );
  // An entity keeps the null of its declaration.
  assert.deepEqual(facts.owner, { types: ['Owner', 'null'], typeSource: 'ts' });
  assert.deepEqual(facts.count, { types: ['number', 'undefined'], typeSource: 'lua' });
  assert.deepEqual(facts.mixed, { types: ['number', 'boolean'], typeSource: 'lua' });
  assert.deepEqual(facts.other, { types: undefined, typeSource: undefined });
  assert.ok(hints.some(line => line.includes('InventoryItem.owner: Owner | null')));
  assert.ok(hints.some(line => line.includes('InventoryItem.count: number | nil')));
});

test('a field that holds an entity is compared with the null of its declaration', () => {
  const output = emitComponentScaffold(
    `local InventoryItem = Class(function(self, inst) self.owner = nil end)
    function InventoryItem:SetOwner(owner) self.owner = owner end
    function InventoryItem:IsHeld()
      local owner = self.owner
      if owner == nil then return false end
      return self.owner ~= nil
    end
    return InventoryItem`,
    'components/inventoryitem.lua',
    { stateDrafts: true },
  );
  assert.match(output, /JS draft: return \(this\.owner !== null\);/);
  assert.match(output, /\(owner === null\)/);
  assert.doesNotMatch(output, /owner [!=]== undefined/);
});
