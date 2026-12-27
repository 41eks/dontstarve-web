import { Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { GetDebugEntity, SetDebugEntity, tostring } from '../../packages/prefab/src/debughelpers';
import type { AnyPrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { createSignal } from '../../packages/signals/src/signal';
import { executeDebugCommand } from '../../src/debugCommands';
import { testInventoryStore } from '../fixtures/testInventory';

function entity(entityId: string, prefab: string) {
  let valid = true;
  const inst = {
    entityId,
    prefab,
    components: {},
    isValid: () => valid,
    remove() {
      valid = false;
    },
  };
  return inst;
}
const asInstance = (inst: object) => inst as AnyPrefabInstance;

function consoleWorld(under?: object) {
  const lines: string[] = [];
  const world = {
    ConsoleWorldEntityUnderMouse: vi.fn(() => under && asInstance(under)),
    print: (line: string) => void lines.push(line),
  };
  const none = undefined;
  const run = (command: string) =>
    executeDebugCommand(command, testInventoryStore([], {}), none, none, none, none, none, none, none, world);
  return { lines, world, run };
}

afterEach(() => SetDebugEntity(undefined));

it('dumps the selected entity: its fields, then those of each component, without running accessors', async () => {
  const accessor = vi.fn();
  class Combat {
    target = entity('2', 'spider');
    hits = [1, 2];
    tags = new Set(['a']);
    onhit = function onhitfn() {};
    laststate = createSignal('idle');
    unset = undefined;
    get dangerous() {
      return accessor();
    }
  }
  const pig = Object.assign(entity('1', 'pigman'), {
    position: new Vector3(1, 0, 2.5),
    components: { combat: new Combat() },
  });
  const { lines, world, run } = consoleWorld(pig);
  expect(await run('c_select(); c_dump()')).toEqual({ ok: true, message: '已选中 1 - pigman\n已输出 1 - pigman' });
  expect(world.ConsoleWorldEntityUnderMouse).toHaveBeenCalledOnce();
  expect(lines[0]).toContain('Dumping entity 1 - pigman');
  expect(lines).toContain('   prefab = pigman');
  expect(lines).toContain('   position = (1.00, 0.00, 2.50)');
  expect(lines.slice(lines.indexOf('   Dumping component combat'), -1)).toEqual([
    '   Dumping component combat',
    '      target = 2 - spider (valid:true)',
    '      hits = Array(2)',
    '      tags = Set(1)',
    '      onhit = function - onhitfn',
    '      laststate = WritableSignal(idle)',
  ]);
  expect(accessor).not.toHaveBeenCalled();
});

it('dumps the entity under the mouse with none selected, and reports when there is neither', async () => {
  const under = consoleWorld(entity('3', 'rabbit'));
  expect((await under.run('c_dump()')).message).toBe('已输出 3 - rabbit');
  expect(GetDebugEntity()).toBeUndefined();
  const empty = consoleWorld();
  expect((await empty.run('c_dump()')).ok).toBe(false);
  expect(empty.lines).toEqual([]);
});

it('clears the selection over empty ground and refuses a removed entity', async () => {
  const rabbit = entity('3', 'rabbit');
  SetDebugEntity(asInstance(rabbit));
  expect(tostring(GetDebugEntity())).toBe('3 - rabbit');
  await consoleWorld().run('c_select()');
  expect(GetDebugEntity()).toBeUndefined();
  rabbit.remove();
  SetDebugEntity(asInstance(rabbit));
  expect(GetDebugEntity()).toBeUndefined();
});
