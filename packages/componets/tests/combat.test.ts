import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { Combat, type CombatActor, type CombatInst } from '../src/combat';
import { GetCreatureImpactSound } from '../src/componentutil';
import type { Weapon } from '../src/weapon';

type Fixture = CombatInst &
  CombatActor & {
    PushEvent: ReturnType<typeof vi.fn>;
    SoundEmitter: { PlaySound: ReturnType<typeof vi.fn> };
    components: { combat: Combat };
  };

function creature(tags: string[] = [], components: Partial<CombatInst['components']> = {}): Fixture {
  const tagSet = new Set(tags);
  const inst = {
    getPosition: () => new THREE.Vector3(),
    getPhysicsRadius: () => 0.5,
    hasTag: (tag: string) => tagSet.has(tag),
    PushEvent: vi.fn(),
    SoundEmitter: { PlaySound: vi.fn() },
    components: {
      health: { IsDead: () => false, DoDelta: vi.fn() } as unknown as CombatInst['components']['health'],
      ...components,
    },
  } as unknown as Fixture;
  inst.components.combat = new Combat(inst, () => 0);
  return inst;
}

it('engages through SetTarget only on targets it should aggro on, and drops with droppedtarget', () => {
  const pig = creature();
  const combat = pig.components.combat;
  const spider = creature(['monster']);
  const rabbit = creature();
  const ghost = creature(['stealth']);

  combat.SetCanSuggestTargetFn((_inst, target) => target !== rabbit);
  expect(combat.SuggestTarget(rabbit)).toBe(false);
  expect(combat.SuggestTarget(spider)).toBe(true);
  expect(pig.PushEvent).toHaveBeenLastCalledWith('newcombattarget', { target: spider, oldtarget: undefined });
  // Only fills an empty target.
  expect(combat.SuggestTarget(creature())).toBe(false);

  // Switching engages the next target without droppedtarget.
  combat.SetTarget(ghost);
  expect(combat.target).toBe(spider);
  combat.AddNoAggroTag('monster');
  combat.SetTarget(undefined);
  expect(pig.PushEvent).toHaveBeenLastCalledWith('droppedtarget', { target: spider });
  combat.SetTarget(spider);
  expect(combat.target).toBeUndefined();
  expect(combat.ShouldAggro(spider, true)).toBe(true);
  combat.RemoveNoAggroTag('monster');

  // The avoid list is counted.
  combat.SetShouldAvoidAggro(spider);
  combat.SetShouldAvoidAggro(spider);
  combat.RemoveShouldAvoidAggro(spider);
  expect(combat.ShouldAggro(spider)).toBe(false);
  combat.RemoveShouldAvoidAggro(spider);
  expect(combat.ShouldAggro(spider)).toBe(true);

  // A hiding player and an unkillable npc are left alone; an unkillable player's follower is not.
  const player = creature(['player'], {});
  (player as { sg?: unknown }).sg = { hasStateTag: (tag: string) => tag === 'hiding' };
  combat.SetTarget(player);
  expect(combat.target).toBeUndefined();
  const health = { IsDead: () => false, DoDelta: vi.fn(), minhealth: 1 };
  const glommer = creature([], { health } as never);
  expect(combat.ShouldAggro(glommer)).toBe(false);
  const follower = creature([], { health, follower: { GetLeader: () => creature(['player']) } } as never);
  expect(combat.ShouldAggro(follower)).toBe(true);
});

it('stops retargeting while in deep sleep', () => {
  let deep = true;
  const pig = creature([], { sleeper: { IsInDeepSleep: () => deep } });
  const spider = creature();
  pig.components.combat.SetRetargetFunction(1, () => spider);
  pig.components.combat.TryRetarget();
  expect(pig.components.combat.target).toBeUndefined();
  deep = false;
  pig.components.combat.TryRetarget();
  expect(pig.components.combat.target).toBe(spider);
});

it('plays the impact sound for the struck armor or creature before the hurt sound', () => {
  const sharp = { hasTag: (tag: string) => tag === 'sharp' } as unknown as Weapon;
  const attacker = creature(['player']);
  const armored = creature([], {
    inventory: {
      ApplyDamage: (damage: number) => damage * 0.2,
      IsWearingArmor: () => true,
      ArmorHasTag: (tag: string) => tag === 'wood' || tag === 'grass',
    },
  });
  armored.components.combat.hurtsound = 'dontstarve/wilson/hit';
  armored.components.combat.GetAttacked(attacker, 10, sharp);
  expect(armored.SoundEmitter.PlaySound.mock.calls).toEqual([
    ['dontstarve/impacts/impact_wood_armour_sharp'],
    ['dontstarve/wilson/hit'],
  ]);

  const spider = creature(['spider', 'small']);
  spider.components.combat.GetAttacked(attacker, 10);
  expect(spider.SoundEmitter.PlaySound).toHaveBeenCalledExactlyOnceWith('dontstarve/impacts/impact_insect_sml_dull');
  expect(spider.PushEvent).toHaveBeenLastCalledWith('attacked', expect.objectContaining({ noimpactsound: false }));

  // An event the sound project lacks plays nothing, and noimpactsound silences the impact.
  const deerclops = creature(['epic', 'veggie']);
  deerclops.components.combat.GetAttacked(attacker, 10);
  expect(deerclops.SoundEmitter.PlaySound).not.toHaveBeenCalled();
  spider.components.combat.noimpactsound = true;
  spider.SoundEmitter.PlaySound.mockClear();
  spider.components.combat.GetAttacked(attacker, 10);
  expect(spider.SoundEmitter.PlaySound).not.toHaveBeenCalled();

  expect(GetCreatureImpactSound(creature(['wet']))).toBe('dontstarve/impacts/impact_flesh_wet_dull');
  expect(GetCreatureImpactSound(creature(['wet', 'rocky']))).toBe('dontstarve/impacts/impact_stone_med_dull');
});
