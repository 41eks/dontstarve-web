import { TheSim } from '../../prefab/src/TheSim';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { Combat, type CombatInst, type CombatOwner, type CombatWeapon } from '../src/combat';
import { GetCreatureImpactSound } from '../src/componentutil';
import { scheduler } from '../src/gameTimeScheduler';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';

type Fixture = CombatInst &
  CombatOwner & {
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
      health: {
        IsDead: () => false,
        IsInvincible: () => false,
        DoDelta: vi.fn(() => 0),
      } as unknown as CombatInst['components']['health'],
      ...components,
    },
  } as unknown as Fixture;
  inst.components.combat = new Combat(inst);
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
  const sharp: CombatWeapon = { hasTag: (tag: string) => tag === 'sharp', components: {} };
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
  expect(spider.PushEvent).toHaveBeenLastCalledWith('attacked', expect.objectContaining({ noimpactsound: undefined }));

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

it('records the last target, the time the target last hit, and shares a target with allies in a spring-grown range', () => {
  scheduler.advanceTo(10);
  const pig = creature();
  const combat = pig.components.combat;
  const spider = creature(['monster']);
  const rabbit = creature();

  expect(combat.HasTarget()).toBe(false);
  combat.SetTarget(spider);
  expect(combat.TargetIs(spider)).toBe(true);
  expect(combat.TargetIs(undefined)).toBe(false);
  // A hit from the target stamps the time; one from anyone else does not while there is a target.
  scheduler.advanceTo(12);
  combat.GetAttacked(rabbit, 1);
  expect(combat.lastwasattackedbytargettime).toBe(0);
  combat.GetAttacked(spider, 1);
  expect(combat.lastwasattackedbytargettime).toBe(12);
  expect(combat.lastwasattackedtime).toBe(12);
  combat.DropTarget();
  expect(combat.lastwasattackedbytargettime).toBe(0);
  expect(combat.IsRecentTarget(spider)).toBe(true);
  expect(combat.IsRecentTarget(rabbit)).toBe(false);
  // A retarget suggestion that takes counts as being hit by it now.
  scheduler.advanceTo(15);
  combat.SetRetargetFunction(undefined, () => rabbit);
  combat.TryRetarget();
  expect(combat.target).toBe(rabbit);
  expect(combat.lastwasattackedbytargettime).toBe(15);

  // ShareTarget: living allies that pass fn and have no target take it, up to maxnum.
  const allies = [creature(['shadow']), creature(['shadow']), creature(['shadow']), creature()];
  const busy = allies[1]!;
  busy.components.combat.SetTarget(rabbit);
  const dead = creature(['shadow'], {
    health: {
      IsDead: () => true,
      IsInvincible: () => false,
      DoDelta: vi.fn(() => 0),
    } as unknown as CombatInst['components']['health'],
  });
  const FindEntities = vi.fn(() => [pig, dead, ...allies]);
  TheSim.BindEnts({ FindEntities: FindEntities as never, FindFirstEntityWithTag: () => undefined });
  const { x, y, z } = pig.getPosition();
  const world = bindTestWorld();
  try {
    combat.ShareTarget(spider, 30, helper => helper.hasTag('shadow'), 1);
    expect(FindEntities).toHaveBeenLastCalledWith(x, y, z, 30, ['_combat'], undefined, undefined);
    expect(allies.map(ally => ally.components.combat.target)).toEqual([spider, rabbit, undefined, undefined]);
    world.season.set({ season: 'spring', progress: 0 });
    combat.ShareTarget(spider, 30, helper => helper.hasTag('shadow'), 5);
    expect(FindEntities).toHaveBeenLastCalledWith(x, y, z, 30 * 1.33, ['_combat'], undefined, undefined);
    expect(allies.map(ally => ally.components.combat.target)).toEqual([spider, rabbit, spider, undefined]);
    expect(dead.components.combat.target).toBeUndefined();
  } finally {
    world.unbind();
  }
});

it('battle cries on a cooldown and calls onkilledbyother for a killing blow', () => {
  const goToStateIfPresent = vi.fn();
  const horror = creature();
  const sg = { hasStateTag: vi.fn(() => false), hasState: (name: string) => name === 'taunt', goToStateIfPresent };
  (horror as { sg?: unknown }).sg = sg;
  const combat = horror.components.combat;
  vi.spyOn(Math, 'random').mockReturnValue(0);
  try {
    combat.BattleCry();
    expect(goToStateIfPresent).toHaveBeenCalledWith('taunt');
    expect(combat.nextbattlecrytime).toBe(5);
    scheduler.advanceTo(5);
    combat.BattleCry();
    expect(goToStateIfPresent).toHaveBeenCalledTimes(1);
    scheduler.advanceTo(5.1);
    sg.hasStateTag.mockReturnValue(true);
    combat.BattleCry();
    expect(goToStateIfPresent).toHaveBeenCalledTimes(1);
    expect(combat.nextbattlecrytime).toBeCloseTo(10.1);
  } finally {
    vi.restoreAllMocks();
  }

  let dead = false;
  const victim = creature([], {
    health: {
      IsDead: () => dead,
      IsInvincible: () => false,
      DoDelta: vi.fn(() => {
        dead = true;
        return -50;
      }),
    } as unknown as CombatInst['components']['health'],
  });
  const player = creature(['player']);
  const onkilledbyother = vi.fn();
  victim.components.combat.onkilledbyother = onkilledbyother;
  victim.components.combat.GetAttacked(player, 50);
  expect(player.PushEvent).toHaveBeenCalledWith('killed', { victim, attacker: player });
  expect(onkilledbyother).toHaveBeenCalledWith(victim, player);
  // Already dead: no second call.
  victim.components.combat.GetAttacked(player, 50);
  expect(onkilledbyother).toHaveBeenCalledTimes(1);
});
