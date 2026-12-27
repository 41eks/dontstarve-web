import { expect, it, vi } from 'vitest';
import { Debuff } from '../src/debuff';
import { Debuffable, type DebuffableInst, type DebuffEntity } from '../src/debuffable';

interface Record {
  prefab: string;
  left: number;
}

class BuffEnt implements DebuffEntity<Record> {
  persists = true;
  removed = false;
  readonly listeners: (() => void)[] = [];
  readonly components: { debuff?: Debuff<BuffEnt, Target> };
  left = 10;
  readonly prefab: string;
  constructor(prefab: string, withDebuff = true) {
    this.prefab = prefab;
    this.components = withDebuff ? { debuff: new Debuff<BuffEnt, Target>(this) } : {};
  }
  GetSaveRecord(): Record {
    return { prefab: this.prefab, left: this.left };
  }
  remove(): void {
    this.removed = true;
    for (const listener of this.listeners.splice(0)) {
      listener();
    }
  }
}

class Target implements DebuffableInst {
  readonly tags = new Set<string>();
  readonly components: { debuffable?: Debuffable<Target, Record, BuffEnt> } = {};
  addTag(tag: string): void {
    this.tags.add(tag);
  }
  removeTag(tag: string): void {
    this.tags.delete(tag);
  }
  ListenForEvent(_event: 'onremove', fn: (source: unknown) => void, source: object): () => void {
    const listeners = (source as BuffEnt).listeners,
      listener = () => fn(source);
    listeners.push(listener);
    return () => listeners.splice(listeners.indexOf(listener), 1);
  }
}

function setup() {
  const target = new Target();
  const spawned: BuffEnt[] = [];
  const spawn = (prefab: string, withDebuff = prefab !== 'plain') => {
    const ent = new BuffEnt(prefab, withDebuff);
    const debuff = ent.components.debuff;
    debuff?.SetAttachedFn(vi.fn());
    debuff?.SetExtendedFn(vi.fn());
    debuff?.SetDetachedFn(buff => buff.remove());
    spawned.push(ent);
    return ent;
  };
  const debuffable = new Debuffable<Target, Record, BuffEnt>(target, {
    SpawnPrefab: prefab => spawn(prefab),
    SpawnSaveRecord: record => {
      const ent = spawn(record.prefab);
      ent.left = record.left;
      return ent;
    },
  });
  target.components.debuffable = debuffable;
  return { target, debuffable, spawned };
}

it('adds, extends, stops and removes debuffs, keeping the debuffable tag with enable', () => {
  const { target, debuffable, spawned } = setup();
  expect(target.tags.has('debuffable')).toBe(true);

  const added = vi.fn();
  const removed = vi.fn();
  debuffable.ondebuffadded = added;
  debuffable.ondebuffremoved = removed;
  const buff = debuffable.AddDebuff('regen', 'regen_buff', 'data')!;
  expect([debuffable.HasDebuff('regen'), debuffable.GetDebuff('regen'), buff.persists]).toEqual([true, buff, false]);
  expect([buff.components.debuff!.name, buff.components.debuff!.target]).toEqual(['regen', target]);
  expect(added).toHaveBeenCalledWith(target, 'regen', buff, 'data', undefined);

  // A second add extends the held debuff instead of spawning another.
  expect(debuffable.AddDebuff('regen', 'regen_buff')).toBe(buff);
  expect(spawned).toHaveLength(1);

  // Debuff:Stop removes it through the target: OnDetach runs and the detached fn removes the buff entity.
  buff.components.debuff!.Stop();
  expect([debuffable.HasDebuff('regen'), buff.removed, buff.components.debuff!.target]).toEqual([
    false,
    true,
    undefined,
  ]);
  expect(removed).toHaveBeenCalledWith(target, 'regen', buff);

  // A buff entity that goes away on its own is forgotten; one without a debuff component is removed at once.
  const other = debuffable.AddDebuff('other', 'other_buff')!;
  other.remove();
  expect(debuffable.HasDebuff('other')).toBe(false);
  const plain = debuffable.AddDebuff('plain', 'plain')!;
  expect([debuffable.HasDebuff('plain'), plain.removed]).toEqual([false, true]);

  // Disabling removes every debuff and refuses new ones.
  debuffable.AddDebuff('a', 'a_buff');
  debuffable.AddDebuff('b', 'b_buff');
  debuffable.Enable(false);
  expect([debuffable.HasDebuff('a'), debuffable.HasDebuff('b'), target.tags.has('debuffable')]).toEqual([
    false,
    false,
    false,
  ]);
  expect(debuffable.AddDebuff('a', 'a_buff')).toBeUndefined();
});

it('keeps only keepondespawn debuffs on despawn, and saves and loads its buffs by name', () => {
  const { debuffable } = setup();
  const kept = debuffable.AddDebuff('kept', 'kept_buff')!;
  kept.components.debuff!.keepondespawn = true;
  kept.left = 4;
  debuffable.AddDebuff('dropped', 'dropped_buff');
  debuffable.RemoveOnDespawn();
  expect([debuffable.HasDebuff('kept'), debuffable.HasDebuff('dropped')]).toEqual([true, false]);

  const saved = debuffable.OnSave();
  expect(saved).toEqual({ debuffs: { kept: { prefab: 'kept_buff', left: 4 } } });

  const loaded = setup();
  loaded.debuffable.OnLoad(saved);
  expect(loaded.debuffable.GetDebuff('kept')).toMatchObject({ prefab: 'kept_buff', left: 4, persists: false });

  debuffable.RemoveDebuff('kept');
  expect(debuffable.OnSave()).toBeUndefined();
});
