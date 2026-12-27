import { expect, it, vi } from 'vitest';
import { ShadowSubmissive, type ShadowDominanceHolder, type ShadowSubmissiveInst } from '../src/shadowsubmissive';

type Listener = (inst: unknown, data: { attacker: object }) => void;

function creature() {
  const tags = new Set<string>();
  const listeners: Listener[] = [];
  const stop = vi.fn();
  const inst = {
    addTag: (tag: string) => tags.add(tag),
    removeTag: (tag: string) => tags.delete(tag),
    ListenForEvent: vi.fn((_event: string, fn: Listener) => {
      listeners.push(fn);
      return stop;
    }),
  } as unknown as ShadowSubmissiveInst;
  return { inst, tags, stop, attacked: (attacker: object) => listeners.forEach(fn => fn(inst, { attacker })) };
}

function player(equipped: boolean, inherent = false) {
  const tags = new Set<string>(inherent ? ['inherentshadowdominance'] : []);
  const tasks: { fn: () => void; time: number; Cancel: ReturnType<typeof vi.fn> }[] = [];
  const holder: ShadowDominanceHolder = {
    isValid: () => true,
    hasTag: tag => tags.has(tag),
    addTag: tag => void tags.add(tag),
    removeTag: tag => void tags.delete(tag),
    DoTaskInTime: (time, fn) => {
      const task = { fn, time, Cancel: vi.fn() };
      tasks.push(task);
      return task;
    },
    components: { inventory: { EquipHasTag: (tag: string) => equipped && tag === 'shadowdominance' } },
  };
  return { holder, tags, tasks };
}

it('submits to dominance, forgets it for a while when hit, and restores it from equipment or nature', () => {
  const horror = creature();
  const beak = creature();
  const submissive = new ShadowSubmissive(horror.inst);
  new ShadowSubmissive(beak.inst);
  expect(horror.tags.has('shadowsubmissive')).toBe(true);

  // The shadowdominance component tags the wearer; TargetHasDominance reads the equipment itself.
  const wearer = player(true);
  wearer.holder.addTag('shadowdominance');
  expect(submissive.ShouldSubmitToTarget(wearer.holder)).toBe(true);
  expect(submissive.TargetHasDominance(wearer.holder)).toBe(true);
  expect(submissive.TargetHasDominance(player(false, true).holder)).toBe(true);
  expect(submissive.TargetHasDominance(player(false).holder)).toBe(false);

  // Hitting takes the tag for forgetattackertime; a second hit on any submissive creature restarts the shared task.
  horror.attacked(wearer.holder);
  expect(submissive.ShouldSubmitToTarget(wearer.holder)).toBe(false);
  expect(wearer.tasks[0]!.time).toBe(12);
  beak.attacked(wearer.holder);
  expect(wearer.tasks[0]!.Cancel).toHaveBeenCalled();
  expect(wearer.tasks).toHaveLength(2);
  wearer.tasks[1]!.fn();
  expect(submissive.ShouldSubmitToTarget(wearer.holder)).toBe(true);

  // Without equipment or nature the tag does not come back; the next hit starts a fresh task.
  const unequipped = player(false);
  unequipped.holder.addTag('shadowdominance');
  horror.attacked(unequipped.holder);
  unequipped.tasks[0]!.fn();
  expect(unequipped.tags.has('shadowdominance')).toBe(false);
  horror.attacked(unequipped.holder);
  expect(unequipped.tasks[0]!.Cancel).not.toHaveBeenCalled();
  expect(unequipped.tasks).toHaveLength(2);

  submissive.OnRemoveFromEntity();
  expect(horror.tags.has('shadowsubmissive')).toBe(false);
  expect(horror.stop).toHaveBeenCalled();
});
