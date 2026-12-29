import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatActor, type CombatInst } from '../../componets/src/combat';
import type { Follower } from '../../componets/src/follower';
import { animationFrameRates, animationLengths } from './animationTimings';
import { addComponent } from './components';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { LuaMath } from './util';
import { TheSim } from './TheSim';

export const MOONSPIDER_SPIKE_ID = 'moonspider_spike' as const;

/** Lua 1-4: the spike's ANIM asset, whose bank and build are spider_spike. */
const ART = { archive: 'spider_spike.zip', bank: 'spider_spike' } as const;

/** TUNING.SPIDER_MOON_SPIKE_DAMAGE */
const SPIDER_MOON_SPIKE_DAMAGE = 10;

/** The moon spider that casts the spike: its combat, which the spike's DoAttack hits with, and its follower. */
export type SpikeOwner = PrefabInstance &
  CombatActor & {
    readonly components: PrefabInstance['components'] & {
      combat: Combat;
      follower?: Follower<PrefabInstance>;
    };
  };

export class MoonspiderSpikeInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { combat: Combat };
  /** Lua 96-98: SetOwner's spider, its leader and whether that leader is a player. */
  spider?: SpikeOwner;
  spider_leader?: PrefabInstance;
  spider_leader_isplayer?: boolean;
  /** Lua 68: KillSpike has run. */
  killed?: boolean;
  attack_task?: EntityTask;
  lifespan_task?: EntityTask;
  /** Lua 130: `inst.KillSpike`, for other code to break the spike. */
  KillSpike?: () => void;
  /** Lua 134: `inst.SetOwner`, which spider.lua DoSpikeAttack calls as `spike:SetOwner(inst)`. */
  SetOwner?: (inst: MoonspiderSpikeInstance, spider: SpikeOwner) => void;
}

// Not ported (Lua 6-9): the prefabs list's erode_ash; nothing in this file spawns it.
// Not ported (Lua 11): NUM_VARIATIONS; nothing reads it (spider.lua shuffles its own five variations).
const ATTACK_RADIUS = 0.5;
const RETARGET_MUST_TAGS = ['_combat'];
const RETARGET_CANT_TAGS = ['flying', 'shadow', 'ghost', 'FX', 'NOCLICK', 'DECOR', 'INLIMBO', 'playerghost'];

/** TheNet:GetPVPEnabled(): false, as the world has one player. */
const GetPVPEnabled = (): boolean => false;

/** Lua 13-15 */
function KeepTargetFn(): boolean {
  return false;
}

/** follower.lua GetLeader of an entity that may have no follower. */
function leaderOf(target: PrefabInstance): PrefabInstance | undefined {
  return (target.components as { follower?: Follower<PrefabInstance> }).follower?.GetLeader();
}

/** Lua 19-37 */
function shouldhit(inst: MoonspiderSpikeInstance, target: PrefabInstance): boolean {
  // not casting spider
  if (inst.spider === target) {
    return false;
  }

  // other player's and their followers
  if (
    inst.spider_leader_isplayer &&
    !GetPVPEnabled() &&
    (target.hasTag('player') || (leaderOf(target) !== undefined && leaderOf(target)!.hasTag('player')))
  ) {
    return false;
  }

  // if the spider has a leader, check if the target is on the same team
  if (inst.spider_leader !== undefined) {
    return !(inst.spider_leader === target || leaderOf(target) === inst.spider_leader);
  }

  return !target.hasTag('spider_moon');
}

/** Lua 42-59 */
function DoAttack(inst: MoonspiderSpikeInstance): void {
  const attacker: CombatActor & { components: { combat: Combat } } =
    inst.spider !== undefined && inst.spider.isValid() ? inst.spider : inst;
  const old_damage = attacker.components.combat.defaultdamage;

  attacker.components.combat.ignorehitrange = true;
  attacker.components.combat.SetDefaultDamage(SPIDER_MOON_SPIKE_DAMAGE);
  const position = inst.getPosition();
  for (const v of TheSim.FindEntities(
    position.x,
    position.y,
    position.z,
    dstUnitsToWorld(ATTACK_RADIUS + 3),
    RETARGET_MUST_TAGS,
    RETARGET_CANT_TAGS,
  )) {
    if (
      v.isValid() &&
      !v.inlimbo &&
      !(v.components.health !== undefined && v.components.health.IsDead()) &&
      shouldhit(inst, v)
    ) {
      const range = dstUnitsToWorld(ATTACK_RADIUS) + v.getPhysicsRadius(dstUnitsToWorld(0.5));
      if (v.GetDistanceSqToPoint(position) < range * range && inst.components.combat.CanTarget(v as CombatInst)) {
        attacker.components.combat.DoAttack(v as CombatInst);
      }
    }
  }
  attacker.components.combat.ignorehitrange = false;
  attacker.components.combat.SetDefaultDamage(old_damage);
}

/** Lua 61-81 */
function KillSpike(inst: MoonspiderSpikeInstance): void {
  if (!inst.killed) {
    if (inst.attack_task !== undefined) {
      inst.attack_task.Cancel();
      inst.attack_task = undefined;
      inst.remove();
    } else {
      inst.killed = true;

      if (inst.lifespan_task !== undefined) {
        inst.lifespan_task.Cancel();
        inst.lifespan_task = undefined;
      }

      inst.AnimState.PlayAnimation('spike_pst');
      DoAttack(inst);
      inst.SoundEmitter!.PlaySound('turnoftides/creatures/together/spider_moon/break');
      inst.DoTaskInTime(inst.AnimState.GetCurrentAnimationLength() + 2 * FRAMES, spike => spike.remove());
    }
  }
}

/** Lua 83-93 */
function StartAttack(inst: MoonspiderSpikeInstance): void {
  inst.attack_task = undefined;

  inst.AnimState.PlayAnimation('spike_pre');
  inst.SoundEmitter!.PlaySoundWithParams('turnoftides/creatures/together/spider_moon/spike', {
    intensity: LuaMath.random(),
  });
  inst.AnimState.PushAnimation('spike_loop');

  inst.lifespan_task = inst.DoTaskInTime(2 + LuaMath.random() * 0.5, KillSpike);

  DoAttack(inst);
}

/** Lua 95-99 */
function SetOwner(inst: MoonspiderSpikeInstance, spider: SpikeOwner): void {
  inst.spider = spider;
  inst.spider_leader = spider.components.follower && spider.components.follower.GetLeader();
  inst.spider_leader_isplayer = inst.spider_leader !== undefined && inst.spider_leader.hasTag('player');
}

/** Lua 101-137 */
function fn(sprites: SpriteResources): MoonspiderSpikeInstance {
  // Lua 102: CreateEntity(), as the spike's own instance class.
  const inst = new MoonspiderSpikeInstance(
    MOONSPIDER_SPIKE_ID,
    new SpriteState({ name: '', none: true, billboard: true }),
  );
  // Lua 104: AddTransform is part of PrefabInstance construction. Lua 105: AddAnimState, on the logical clock of the
  // spike's anim.bin.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  const playback = new AnimPlayback(
    animationLengths(ART.archive),
    event => inst.PushEvent(event),
    animationFrameRates(ART.archive),
  );
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  inst.AddSoundEmitter();
  // Not ported (Lua 107): single simulation. inst.entity:AddNetwork()

  // Lua 109-110: SetBank / SetBuild("spider_spike") are the definition's assets.
  inst.AnimState.PlayAnimation('empty');
  // Lua 112: SetFinalOffset(1)
  inst.sprite.setDepthOffset(true);

  inst.addTag('NOCLICK');
  inst.addTag('notarget');
  inst.addTag('groundspike');

  // Not ported (Lua 118-122): SetPristine and the client return; there is one simulation.

  addComponent(inst, 'combat', Combat);
  inst.components.combat.SetDefaultDamage(SPIDER_MOON_SPIKE_DAMAGE);
  inst.components.combat.SetKeepTargetFunction(KeepTargetFn);

  inst.persists = false;

  inst.KillSpike = () => KillSpike(inst);

  inst.attack_task = inst.DoTaskInTime(LuaMath.random() * 0.25, StartAttack);

  inst.SetOwner = SetOwner;

  return inst;
}

/** Lua 139: the moon spider's ground spike, spawned only by spider.lua DoSpikeAttack. */
export function moonspiderSpikePrefabs(): Readonly<
  Record<typeof MOONSPIDER_SPIKE_ID, PrefabEntityDefinition<MoonspiderSpikeInstance>>
> {
  return {
    [MOONSPIDER_SPIKE_ID]: {
      fn: (_position, sprites) => fn(sprites),
      assets: { animationArchive: ART.archive, buildArchives: [ART.archive], bank: ART.bank },
      // NOCLICK: never a mouse target.
      targetable: false,
    },
  };
}

export const moonspiderSpikeRegistration = {
  create: moonspiderSpikePrefabs,
  families: { moonspiderSpikes: definePrefabIds([]) },
};
