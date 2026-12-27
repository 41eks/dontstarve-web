import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { ShadowThrallHandsBrain } from '../../brains/src/shadowthrall_hands_brain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { EntityTracker } from '../../componets/src/entitytracker';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { PlanarDamage } from '../../componets/src/planardamage';
import { PlanarEntity } from '../../componets/src/planarentity';
import { SanityAura } from '../../componets/src/sanityaura';
import { STRINGS } from '../../componets/src/stringutil';
import {
  ShadowThrallHandsStateGraph,
  type ShadowThrallHandsStateGraph as HandsGraph,
} from '../../stategraphs/src/SGshadowthrall_hands';
import { addComponent } from './components';
import { SHADOWTHRALL_HANDS_CONFIG as CONFIG } from './generated/shadowthrall_hands.schema';
import type * as Lua from './generated/shadowthrall_hands.schema';
import { definePrefabIds } from './prefabRegistration';
import { prefabInstance, PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import { CreateWingFx } from './shadowthrall_fx';
import type { ShadowThrallTeammate } from './shadowthrall_horns';
import { FindClosestPlayerInRange } from './simutil';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/**
 * prefabs/shadowthrall_hands.lua. Not ported: drownable and the void fall it drives (Lua 258), colouradder,
 * colouraddersync and OnColourChanged (Lua 183-187, 220, 238, 286; no component is ported), the scrapbook fields (Lua 217-218) and the lootdropper's winter feast ornaments (GetWintersFeastOrnaments, Lua
 * 127-132, 281; lootdropper.lua 437-455 is not ported).
 */
export const SHADOWTHRALL_HANDS_ID = CONFIG.prefab;

/** TheWorld and SpawnPrefab as shadowthrall_hands.lua, its stategraph and its brain reach them. */
export type ShadowThrallHandsWorld = Pick<PrefabWorldContext, 'pathfinder'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player'>> & {
    /** TheWorld.Map:IsPassableAtPoint, for the brain's Wander. */
    isWalkable(position: Vector3): boolean;
    spawnLoot: LootSpawn;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 1-11: the hands' bank and build, and the wings' for the FX children. */
export const SHADOWTHRALL_HANDS_ART = {
  animationArchive: CONFIG.archives[0],
  buildArchives: [CONFIG.archives[0]],
  bank: CONFIG.bank,
};

// Lua 17-28
SetSharedLootTable(SHADOWTHRALL_HANDS_ID, CONFIG.lootTable);

/** shadowthrall_hands.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class ShadowThrallHandsInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    sanityaura: SanityAura;
    locomotor: LocoMotor;
    health: Health;
    combat: Combat;
    planarentity: PlanarEntity;
    planardamage: PlanarDamage;
    lootdropper: LootDropper;
    knownlocations: KnownLocations;
    entitytracker: EntityTracker<ShadowThrallTeammate>;
  };
  declare sg: HandsGraph;
  declare brain: ShadowThrallHandsBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: import('./dynamicShadow').DynamicShadow;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** The angle around the target the team keeps this one at (SGshadowthrall_hands SetTeamAttackCooldown). */
  formation?: number;
  displaynamefn?: Lua.DisplayNameFn;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot, which CommonStatesInst declares; the hands' death state drops its own.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading four-faced (Transform:SetFourFaced).
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

// Lua 30-55
export const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst: ShadowThrallHandsInstance) => {
  if (inst.sg.hasStateTag('appearing') || inst.sg.hasStateTag('invisible')) {
    return;
  }

  const position = inst.getPosition();
  const target = inst.components.combat.target as PrefabInstance | undefined;
  if (target !== undefined) {
    const range = dstUnitsToWorld(CONFIG.combat.range) + target.getPhysicsRadius(0);
    if (target.hasTag('player') && target.GetDistanceSqToPoint(position) < range * range) {
      //Keep target
      return;
    }
  }

  const horns = inst.components.entitytracker.GetEntity('horns');
  if (
    horns !== undefined &&
    horns.sg !== undefined &&
    inst.components.combat.IsRecentTarget(horns.sg.statemem.devoured)
  ) {
    //Wait for target being devoured
    return;
  }

  //V2C: WARNING: FindClosestPlayerInRange returns 2 values, which
  //              we don't want to return as our 2nd return value.
  const player /*, rangesq*/ = FindClosestPlayerInRange(
    position,
    dstUnitsToWorld(CONFIG.aggroRange),
    true,
    inst.worldServices,
  );
  return player as CombatInst | undefined;
});

// Lua 57-75
export const KeepTargetFn: Lua.KeepTargetFn = luaFunction(
  'KeepTargetFn',
  (inst: ShadowThrallHandsInstance, combatTarget: CombatInst) => {
    const target = combatTarget as PrefabInstance;
    if (!inst.components.combat.CanTarget(combatTarget)) {
      return false;
    }
    const position = inst.getPosition();
    const range = dstUnitsToWorld(CONFIG.deaggroRange);
    const rangesq = range * range;
    if (target.GetDistanceSqToPoint(position) < rangesq) {
      return true;
    }
    const horns = inst.components.entitytracker.GetEntity('horns');
    if (horns !== undefined && horns.GetDistanceSqToPoint(position) < rangesq) {
      return true;
    }
    const wings = inst.components.entitytracker.GetEntity('wings');
    if (wings !== undefined && wings.GetDistanceSqToPoint(position) < rangesq) {
      return true;
    }
    return false;
  },
);

// Lua 77-87
export const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: ShadowThrallHandsInstance, data) => {
  if (data.attacker !== undefined) {
    const target = inst.components.combat.target as PrefabInstance | undefined;
    if (
      !(
        target !== undefined &&
        target.hasTag('player') &&
        inst.IsNear(target, dstUnitsToWorld(CONFIG.combat.range) + target.getPhysicsRadius(0))
      )
    ) {
      inst.components.combat.SetTarget(data.attacker as CombatInst);
    }
  }
});

// Lua 89-100
export const OnNewCombatTarget: Lua.OnNewCombatTarget = luaFunction(
  'OnNewCombatTarget',
  (inst: ShadowThrallHandsInstance, data) => {
    if (data !== undefined && data.oldtarget === undefined) {
      const horns = inst.components.entitytracker.GetEntity('horns');
      if (horns !== undefined && horns.components.combat !== undefined) {
        horns.components.combat.SuggestTarget(data.target);
      }
      const wings = inst.components.entitytracker.GetEntity('wings');
      if (wings !== undefined && wings.components.combat !== undefined) {
        wings.components.combat.SuggestTarget(data.target);
      }
    }
  },
);

// Lua 102-119
export const OnLoadPostPass: Lua.OnLoadPostPass = luaFunction('OnLoadPostPass', (inst: ShadowThrallHandsInstance) => {
  if (inst.sg.mem.lastattack === undefined) {
    const team: { readonly sg?: { readonly mem: { lastattack?: number } } }[] = [inst];
    const horns = inst.components.entitytracker.GetEntity('horns');
    if (horns !== undefined && horns.sg !== undefined) {
      team.push(horns);
    }
    const wings = inst.components.entitytracker.GetEntity('wings');
    if (wings !== undefined && wings.sg !== undefined) {
      team.push(wings);
    }
    const t = GetTime();
    for (let i = 1, n = team.length; i <= n; i++) {
      const v = team.splice(Math.floor(inst.random() * team.length), 1)[0];
      v.sg!.mem.lastattack = t - i;
    }
  }
});

// Lua 121-123
export const DisplayNameFn: Lua.DisplayNameFn = luaFunction('DisplayNameFn', (inst: ShadowThrallHandsInstance) => {
  const ThePlayer = prefabInstance<PrefabInstance>(inst.worldServices?.player);
  return ThePlayer !== undefined && ThePlayer.hasTag('player_shadow_aligned')
    ? STRINGS.NAMES.SHADOWTHRALL_HANDS_ALLEGIANCE
    : undefined;
});

// Not ported (Lua 127-132): GetWintersFeastOrnaments; the lootdropper's winter feast ornaments (lootdropper.lua 437-455)
// are not ported, so nothing would call it.
// export const GetWintersFeastOrnaments: Lua.GetWintersFeastOrnaments = inst => {
//   // Lua 128: local horns = inst.components.entitytracker:GetEntity("horns")
//   // Lua 129: local wings = inst.components.entitytracker:GetEntity("wings")
//   // Lua 131: return horns == nil and wings == nil and { basic = 1, special = "winter_ornament_shadowthralls" } or nil
// };

// Lua 137-159
export const CreateFlameFx = luaFunction(
  'CreateFlameFx',
  (owner: ShadowThrallHandsInstance, sprites: SpriteResources): PrefabInstance =>
    CreateWingFx(owner, sprites, CONFIG.archives[1], CONFIG.fx, CONFIG.fx.children[0]),
);

// Lua 161-181: the two fabric children share their clip and have no light override.
export const CreateFabricFx = luaFunction(
  'CreateFabricFx',
  (owner: ShadowThrallHandsInstance, sprites: SpriteResources): PrefabInstance =>
    CreateWingFx(owner, sprites, CONFIG.archives[1], CONFIG.fx, CONFIG.fx.children[1]),
);

/** Lua 191-296: fn on the master sim, in its order. */
function fn(
  world: ShadowThrallHandsWorld,
  position: ReadonlyVector3,
  sprites: SpriteResources,
): ShadowThrallHandsInstance {
  const inst = new ShadowThrallHandsInstance(
    SHADOWTHRALL_HANDS_ID,
    new SpriteState({ name: CONFIG.clips.idle.name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({ getWatchWorldContent: world.getWatchWorldContent, player: world.player });
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });

  // Lua 194-203. MakeCharacterPhysics (Lua 201) is the definition's physics and SetBank its assets.
  inst.AddSoundEmitter();
  // Lua 197, 202
  inst.AddDynamicShadow().SetSize(2, 1);
  inst.physicsRadiusOverride = CONFIG.physics.radiusOverride;
  inst.sprite.setFacingRotation(inst.rotation, CONFIG.facings);

  // Lua 205-209
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 211-216
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips.idle.name, true);
  for (const [symbol, override] of CONFIG.symbolLightOverrides) {
    inst.AnimState.SetSymbolLightOverride(symbol, override);
  }

  // Not ported (Lua 217-218): scrapbook_anim and scrapbook_overridedata. Not ported (Lua 220): colouraddersync.

  // Lua 222-239
  const [flame, ...fabrics] = CONFIG.fx.children;
  const flames = CreateFlameFx(inst, sprites);
  inst.AddChild(flames);
  flames.AddFollower().FollowSymbol(inst, flame.symbol, undefined, undefined, undefined, true);
  for (const fabric of fabrics) {
    const fx = CreateFabricFx(inst, sprites);
    inst.AddChild(fx);
    fx.AddFollower().FollowSymbol(inst, fabric.symbol, undefined, undefined, undefined, true);
  }
  // Not ported (Lua 236, 238): highlightchildren and SetColourChangedFn, which only colouraddersync reads.

  // Lua 241
  inst.displaynamefn = DisplayNameFn;

  // Lua 249
  addComponent(inst, 'inspectable', Inspectable);

  // Lua 251-252
  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  // Lua 254-256
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  locomotor.runspeed = dstUnitsToWorld(CONFIG.runspeed);

  // Not ported (Lua 258): drownable.

  // Lua 260-262
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);
  health.nofadeout = CONFIG.nofadeout;

  // Lua 264-273
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetRetargetFunction(CONFIG.combat.retargetPeriod, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => target !== undefined && KeepTargetFn(inst, target));
  combat.forcefacing = CONFIG.combat.forcefacing;
  combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
  inst.ListenForEvent('newcombattarget', (_, data) => OnNewCombatTarget(inst, data));

  // Lua 275-277
  addComponent(inst, 'planarentity', PlanarEntity);
  addComponent(inst, 'planardamage', PlanarDamage).SetBaseDamage(CONFIG.planarDamage);

  // Lua 279-284. Not ported (Lua 281): GetWintersFeastOrnaments.
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetChanceLootTable(SHADOWTHRALL_HANDS_ID);
  lootdropper.y_speed = CONFIG.lootdropper.ySpeed;
  lootdropper.y_speed_variance = CONFIG.lootdropper.ySpeedVariance;
  lootdropper.spawn_loot_inside_prefab = CONFIG.lootdropper.spawnLootInsidePrefab;

  // Lua 286-288. Not ported (Lua 286): colouradder.
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'entitytracker', EntityTracker<ShadowThrallTeammate>);

  // Lua 290-291
  inst.SetStateGraph(entity => ShadowThrallHandsStateGraph(entity));
  inst.SetBrain(entity => new ShadowThrallHandsBrain(entity));

  // Lua 293
  inst.OnLoadPostPass = OnLoadPostPass;

  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
  return inst;
}

/** Prefab("shadowthrall_hands", fn, assets, prefabs), Lua 298. */
export function shadowThrallHandsPrefabs(
  world: ShadowThrallHandsWorld,
): Record<typeof SHADOWTHRALL_HANDS_ID, PrefabEntityDefinition<ShadowThrallHandsInstance>> {
  return {
    [SHADOWTHRALL_HANDS_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: SHADOWTHRALL_HANDS_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const shadowThrallHandsRegistration = {
  create: shadowThrallHandsPrefabs,
  families: { shadowthrallhands: definePrefabIds([SHADOWTHRALL_HANDS_ID], true) },
};
