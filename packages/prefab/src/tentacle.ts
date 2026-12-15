import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { GetWatchWorldContent } from '@dontstarve-web/signals';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { EventData } from '../../componets/src/entityEvents';
import type { Freezable } from '../../componets/src/freezable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { SanityAura } from '../../componets/src/sanityaura';
import { TentacleStateGraph } from '../../stategraphs/src/SGtentacle';
import { addComponent } from './components';
import { TENTACLE_CONFIG as CONFIG } from './generated/tentacle.schema';
import { groundLootSpawner, type SpawnGroundItem } from './groundPrefab';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeLargeFreezableCharacter, type FreezableWorld } from './standardcomponents';

export const TENTACLE_ID = CONFIG.prefab;
export const TENTACLE_ANIMATION_ARCHIVE = CONFIG.archive;
/** SGtentacle's logical animation timing: the clip lengths the generator read from the bank's anim.bin. */
const TENTACLE_ANIMATION_LENGTHS: ReadonlyMap<string, number> = new Map(Object.entries(CONFIG.clipSeconds));

// tentacle.lua SetSharedLootTable("tentacle", ...).
SetSharedLootTable(CONFIG.loot.table, CONFIG.loot.shared);

const RETARGET_MUST_TAGS = ['_combat', '_health'];
const RETARGET_CANT_TAGS = ['prey'];

export interface TentacleWorld extends FreezableWorld {
  scheduler: GameTimeScheduler;
  getWatchWorldContent?: GetWatchWorldContent;
  /** SpawnPrefab of the loot items; absent draws no loot, as tentacle_pillar's port. */
  spawnGroundItem?: SpawnGroundItem;
  /** Per-frame updates: drives SGtentacle like update.lua's SGManager:Update. */
  componentUpdates: ComponentUpdates;
}

/** tentacle.lua fn: a hostile marsh creature whose SGtentacle is its own. */
export class TentacleInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    health: Health;
    combat: Combat;
    freezable: Freezable;
    sanityaura: SanityAura;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    acidinfusible: AcidInfusible;
  };
  declare readonly SoundEmitter: SoundEmitter;
  /** inst.sg: the SGtentacle the prefab sets. */
  declare sg?: ReturnType<typeof TentacleStateGraph>;
  /** inst.AnimState's playback: a clip ends after its source length in game time, whether or not its art is drawn. */
  declare animstate: AnimPlayback;
  /** inst.scrapbook_anim: the clip the scrapbook shows. */
  scrapbook_anim?: string;
  /** tentacle.lua OnAttacked's last attacker and its time. */
  _last_attacker?: CombatInst;
  _last_attacked_time?: number;
  /** EntityScript:DropDeathLoot, which SGtentacle's death state calls. */
  DropDeathLoot!: (inst: TentacleInstance) => void;
  // conventions-allow instance-method: math.random, which SGtentacle's states call on inst.
  random(): number {
    return Math.random();
  }
}

/**
 * tentacle.lua retargetfn: the nearest combatable creature that is not another tentacle, is visible, is alive and
 * either targets this tentacle or is a character, monster or animal.
 */
function retargetfn(inst: TentacleInstance): PrefabInstance | undefined {
  // TUNING.TENTACLE_ATTACK_DIST is a DST length; FindEntities searches world units.
  return inst.TheSim.FindEntities(
    inst.position,
    dstUnitsToWorld(CONFIG.combat.range),
    RETARGET_MUST_TAGS,
    RETARGET_CANT_TAGS,
  ).find(
    guy =>
      guy.prefab !== inst.prefab &&
      guy.IsVisible() &&
      !(guy.components.health?.IsDead() ?? true) &&
      (guy.components.combat?.target === inst ||
        guy.hasTag('character') ||
        guy.hasTag('monster') ||
        guy.hasTag('animal')),
  );
}

/** tentacle.lua shouldKeepTarget: alive, visible, with health, still near enough to keep attacking. */
function shouldKeepTarget(inst: TentacleInstance, target: CombatInst | undefined): boolean {
  return (
    target !== undefined &&
    target.isValid?.() !== false &&
    target.IsVisible?.() !== false &&
    target.components.health !== undefined &&
    !target.components.health.IsDead() &&
    // Units: TUNING.TENTACLE_STOPATTACK_DIST is a DST length.
    (target.IsNear?.(inst, dstUnitsToWorld(CONFIG.attack.stopDistance)) ?? false)
  );
}

/** tentacle.lua OnAttacked: only switches an existing target, staying on whichever attacked recently. */
function OnAttacked(inst: TentacleInstance, data: EventData<'attacked'>): void {
  if (data.attacker === undefined) {
    return;
  }
  const current_target = inst.components.combat.target;
  if (current_target === undefined) {
    // Don't want to handle initiating attacks here; we only want to handle switching targets.
    return;
  } else if (current_target === data.attacker) {
    // Already targeting our attacker, just update the time.
    inst._last_attacker = current_target;
    inst._last_attacked_time = inst.GetTime();
    return;
  }
  const time = inst.GetTime();
  if (
    inst._last_attacker === current_target &&
    inst._last_attacked_time !== undefined &&
    inst._last_attacked_time + CONFIG.attack.aggroTimeout >= time
  ) {
    // Our target attacked us recently, stay on it.
    return;
  }
  inst.components.combat.SetTarget(data.attacker);
  inst._last_attacker = data.attacker;
  inst._last_attacked_time = time;
}

/** EntityScript:DropDeathLoot: the corpse-storing branch needs the unported deathloothandler. */
function DropDeathLoot(inst: TentacleInstance): void {
  inst.components.lootdropper.DropLoot(inst.position.clone());
}

/**
 * tentacle.lua fn. The SoundEmitter is added (SGtentacle's rumble loop plays on it); the scrapbook animation is a
 * field. The attacked listener runs OnAttacked, and the stategraph is SGtentacle.
 */
function fn(world: TentacleWorld): TentacleInstance {
  const inst = new TentacleInstance(
    TENTACLE_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.BindWorld({ scheduler: world.scheduler, fx: world.fx });
  inst.AddSoundEmitter();
  // Physics:SetCylinder(0.25, 2) is the prefab's `physics` declaration.
  inst.scrapbook_anim = CONFIG.scrapbookAnim;

  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  inst.animstate = new AnimPlayback(world.scheduler, TENTACLE_ANIMATION_LENGTHS, event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name);
  inst._last_attacker = undefined;
  inst._last_attacked_time = undefined;

  const health = addComponent(inst, 'health', Health, undefined, world.scheduler);
  health.SetMaxHealth(CONFIG.health);

  const combat = addComponent(inst, 'combat', Combat);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  const { base, variance } = CONFIG.combat.retarget;
  combat.SetRetargetFunction(base + (Math.random() * 2 - 1) * variance, () => retargetfn(inst));
  combat.SetKeepTargetFunction(shouldKeepTarget);

  MakeLargeFreezableCharacter(inst);

  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityaura;

  addComponent(inst, 'inspectable', Inspectable);

  addComponent(
    inst,
    'lootdropper',
    LootDropper,
    world.spawnGroundItem ? groundLootSpawner({ spawnGroundItem: world.spawnGroundItem }) : () => undefined,
  ).SetChanceLootTable(CONFIG.loot.table);

  const acidinfusible = addComponent(inst, 'acidinfusible', AcidInfusible, world.scheduler);
  acidinfusible.SetFXLevel(CONFIG.acidinfusible.fxLevel);
  acidinfusible.SetMultipliers(CONFIG.acidinfusible.multipliers);

  inst.DropDeathLoot = DropDeathLoot;
  inst.SetStateGraph(entity => TentacleStateGraph(entity, world.scheduler));

  inst.ListenForEvent('attacked', OnAttacked);

  return inst;
}

/** The tentacle Prefab tentacle.lua returns. */
export function tentaclePrefabs(
  world: TentacleWorld,
): Readonly<Record<typeof TENTACLE_ID, PrefabEntityDefinition<TentacleInstance>>> {
  return {
    [TENTACLE_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: CONFIG.buildArchives,
        bank: CONFIG.bank,
      },
      physics: {
        make: (inst, radius) => inst.physics.SetCylinder(radius, CONFIG.physics.height),
        radius: CONFIG.physics.radius,
        height: CONFIG.physics.height,
      },
      onSpawned: inst => {
        // update.lua: SGManager:Update each frame.
        inst.onRemove(world.componentUpdates.register({ OnUpdate: dt => inst.sg?.update(dt) }));
      },
    },
  };
}

export const tentacleRegistration = {
  create: tentaclePrefabs,
  families: { tentacles: definePrefabIds([TENTACLE_ID], true) },
};
