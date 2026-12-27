import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import type { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { ShadowThrallHornsBrain } from '../../brains/src/shadowthrall_horns_brain';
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
  ShadowThrallHornsStateGraph,
  type ShadowThrallHornsStateGraph as HornsGraph,
} from '../../stategraphs/src/SGshadowthrall_horns';
import { addComponent } from './components';
import { SHADOWTHRALL_HORNS_CONFIG as CONFIG } from './generated/shadowthrall_horns.schema';
import type * as Lua from './generated/shadowthrall_horns.schema';
import { definePrefabIds } from './prefabRegistration';
import { prefabInstance, PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { CreateBrainWorld } from './shadowcreature';
import { CreateWingFx } from './shadowthrall_fx';
import { FindClosestPlayerInRange } from './simutil';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

/**
 * prefabs/shadowthrall_horns.lua. Not ported: drownable and the void fall it drives (Lua 260), colouradder,
 * colouraddersync and OnColourChanged (Lua 175-180, 215, 241, 288; no component is ported), the scrapbook fields (Lua 212-213) and the lootdropper's winter feast ornaments (GetWintersFeastOrnaments, Lua
 * 120-126, 283; lootdropper.lua 437-455 is not ported).
 */
export const SHADOWTHRALL_HORNS_ID = CONFIG.prefab;

/** TheWorld and SpawnPrefab as shadowthrall_horns.lua, its stategraph and its brain reach them. */
export type ShadowThrallHornsWorld = Pick<PrefabWorldContext, 'pathfinder'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player'>> & {
    /** TheWorld.Map:IsPassableAtPoint, for the jump's landing and the brain's Wander. */
    isWalkable(position: Vector3): boolean;
    /** ShakeAllCameras, for the faceplant; without it nothing shakes. */
    shakeCamera?(position: ReadonlyVector3, duration: number, speed: number, scale: number, maxDist: number): void;
    spawnLoot: LootSpawn;
  };

/** A member of the thrall team (hands, horns or wings), as the others read it. The wings is not ported. */
export type ShadowThrallTeammate = PrefabInstance & {
  /** The angle around the target the brain keeps it at, set by SGshadowthrall_horns SetTeamAttackCooldown. */
  formation?: number;
  /** Its stategraph's mem.lastattack, which the team's turns compare, and the target a horns has devoured. */
  readonly sg?: { readonly mem: { lastattack?: number }; readonly statemem: { readonly devoured?: CombatInst } };
};

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 1-11: the horns' bank and build, and the wings' for the FX children. */
export const SHADOWTHRALL_HORNS_ART = {
  animationArchive: CONFIG.archives[0],
  buildArchives: [CONFIG.archives[0]],
  bank: CONFIG.bank,
};

// Lua 17-27
SetSharedLootTable(SHADOWTHRALL_HORNS_ID, CONFIG.lootTable);

/** shadowthrall_horns.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class ShadowThrallHornsInstance extends PrefabInstance {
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
  declare sg: HornsGraph;
  declare brain: ShadowThrallHornsBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: import('./dynamicShadow').DynamicShadow;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** TheWorld.Map:IsPassableAtPoint. */
  isPassableAtPoint!: (position: Vector3) => boolean;
  shakeCamera?: ShadowThrallHornsWorld['shakeCamera'];
  /** The angle around the target the team keeps this one at (SGshadowthrall_horns SetTeamAttackCooldown). */
  formation?: number;
  displaynamefn?: Lua.DisplayNameFn;
  private facings: 4 | '8-travel' = CONFIG.facings;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot, which CommonStatesInst declares; the horns' death state drops its own.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with the current facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, this.facings);
  }

  // conventions-allow instance-method: Transform:SetFourFaced.
  SetFourFaced(): void {
    this.facings = 4;
    this.sprite.setFacingRotation(this.rotation, 4);
  }

  // conventions-allow instance-method: Transform:SetEightFaced.
  SetEightFaced(): void {
    this.facings = '8-travel';
    this.sprite.setFacingRotation(this.rotation, this.facings);
  }
}

// Lua 29-49
export const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst: ShadowThrallHornsInstance) => {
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

// Lua 51-69
export const KeepTargetFn: Lua.KeepTargetFn = luaFunction(
  'KeepTargetFn',
  (inst: ShadowThrallHornsInstance, combatTarget: CombatInst) => {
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
    const hands = inst.components.entitytracker.GetEntity('hands');
    if (hands !== undefined && hands.GetDistanceSqToPoint(position) < rangesq) {
      return true;
    }
    const wings = inst.components.entitytracker.GetEntity('wings');
    if (wings !== undefined && wings.GetDistanceSqToPoint(position) < rangesq) {
      return true;
    }
    return false;
  },
);

// Lua 71-81
export const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: ShadowThrallHornsInstance, data) => {
  if (data.attacker !== undefined) {
    const target = inst.components.combat.target as PrefabInstance | undefined;
    if (
      !(
        target !== undefined &&
        target.hasTag('player') &&
        target.IsNear(inst, dstUnitsToWorld(CONFIG.combat.range) + target.getPhysicsRadius(0))
      )
    ) {
      inst.components.combat.SetTarget(data.attacker as CombatInst);
    }
  }
});

// Lua 83-94
export const OnNewCombatTarget: Lua.OnNewCombatTarget = luaFunction(
  'OnNewCombatTarget',
  (inst: ShadowThrallHornsInstance, data) => {
    if (data !== undefined && data.oldtarget === undefined) {
      const hands = inst.components.entitytracker.GetEntity('hands');
      if (hands !== undefined && hands.components.combat !== undefined) {
        hands.components.combat.SuggestTarget(data.target);
      }
      const wings = inst.components.entitytracker.GetEntity('wings');
      if (wings !== undefined && wings.components.combat !== undefined) {
        wings.components.combat.SuggestTarget(data.target);
      }
    }
  },
);

// Lua 96-113
export const OnLoadPostPass: Lua.OnLoadPostPass = luaFunction('OnLoadPostPass', (inst: ShadowThrallHornsInstance) => {
  if (inst.sg.mem.lastattack === undefined) {
    const team: { readonly sg?: { readonly mem: { lastattack?: number } } }[] = [inst];
    const hands = inst.components.entitytracker.GetEntity('hands');
    if (hands !== undefined && hands.sg !== undefined) {
      team.push(hands);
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

// Lua 115-117
export const DisplayNameFn: Lua.DisplayNameFn = luaFunction('DisplayNameFn', (inst: ShadowThrallHornsInstance) => {
  const ThePlayer = prefabInstance<PrefabInstance>(inst.worldServices?.player);
  return ThePlayer !== undefined && ThePlayer.hasTag('player_shadow_aligned')
    ? STRINGS.NAMES.SHADOWTHRALL_HORNS_ALLEGIANCE
    : undefined;
});

// Not ported (Lua 120-126): GetWintersFeastOrnaments; the lootdropper's winter feast ornaments (lootdropper.lua 437-455)
// are not ported, so nothing would call it.
// export const GetWintersFeastOrnaments: Lua.GetWintersFeastOrnaments = inst => {
//   // Lua 122: local hands = inst.components.entitytracker:GetEntity("hands")
//   // Lua 123: local wings = inst.components.entitytracker:GetEntity("wings")
//   // Lua 125: return hands == nil and wings == nil and { basic = 1, special = "winter_ornament_shadowthralls" } or nil
// };

// Lua 130-152
export const CreateFlameFx = luaFunction(
  'CreateFlameFx',
  (owner: ShadowThrallHornsInstance, sprites: SpriteResources): PrefabInstance =>
    CreateWingFx(owner, sprites, CONFIG.archives[1], CONFIG.fx, CONFIG.fx.children[0]),
);

// Lua 154-174: the four fabric children share their clip and have no light override.
export const CreateFabricFx = luaFunction(
  'CreateFabricFx',
  (owner: ShadowThrallHornsInstance, sprites: SpriteResources): PrefabInstance =>
    CreateWingFx(owner, sprites, CONFIG.archives[1], CONFIG.fx, CONFIG.fx.children[1]),
);

/** Lua 183-298: fn on the master sim, in its order. */
function fn(
  world: ShadowThrallHornsWorld,
  position: ReadonlyVector3,
  sprites: SpriteResources,
): ShadowThrallHornsInstance {
  const inst = new ShadowThrallHornsInstance(
    SHADOWTHRALL_HORNS_ID,
    new SpriteState({ name: CONFIG.clips.idle.name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({ getWatchWorldContent: world.getWatchWorldContent, player: world.player });
  inst.isPassableAtPoint = world.isWalkable;
  inst.shakeCamera = world.shakeCamera;
  inst.world = CreateBrainWorld(inst, { isPassableAtPoint: world.isWalkable });

  // Lua 187-196. MakeCharacterPhysics (Lua 194) is the definition's physics and SetBank its assets.
  inst.AddSoundEmitter();
  // Lua 190, 195
  inst.AddDynamicShadow().SetSize(5, 2.5);
  inst.physicsRadiusOverride = CONFIG.physics.radiusOverride;
  inst.SetFourFaced();

  // Lua 198-202
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 204-210
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips.idle.name, true);
  for (const [symbol, override] of CONFIG.symbolLightOverrides) {
    inst.AnimState.SetSymbolLightOverride(symbol, override);
  }

  // Not ported (Lua 212-213): scrapbook_anim and scrapbook_overridedata. Not ported (Lua 215): colouraddersync.

  // Lua 217-242
  const [flame, ...fabrics] = CONFIG.fx.children;
  const flames = CreateFlameFx(inst, sprites);
  inst.AddChild(flames);
  flames.AddFollower().FollowSymbol(inst, flame.symbol, undefined, undefined, undefined, true);
  for (const fabric of fabrics) {
    const fx = CreateFabricFx(inst, sprites);
    inst.AddChild(fx);
    fx.AddFollower().FollowSymbol(inst, fabric.symbol, undefined, undefined, undefined, true);
  }
  // Not ported (Lua 239, 241): highlightchildren and SetColourChangedFn, which only colouraddersync reads.

  // Lua 244
  inst.displaynamefn = DisplayNameFn;

  // Lua 252
  addComponent(inst, 'inspectable', Inspectable);

  // Lua 254-255
  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  // Lua 257-258
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { pathfinder: world.pathfinder });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);

  // Not ported (Lua 260): drownable.

  // Lua 262-264
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);
  health.nofadeout = CONFIG.nofadeout;

  // Lua 266-275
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

  // Lua 277-279
  addComponent(inst, 'planarentity', PlanarEntity);
  addComponent(inst, 'planardamage', PlanarDamage).SetBaseDamage(CONFIG.planarDamage);

  // Lua 281-286. Not ported (Lua 283): GetWintersFeastOrnaments.
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetChanceLootTable(SHADOWTHRALL_HORNS_ID);
  lootdropper.y_speed = CONFIG.lootdropper.ySpeed;
  lootdropper.y_speed_variance = CONFIG.lootdropper.ySpeedVariance;
  lootdropper.spawn_loot_inside_prefab = CONFIG.lootdropper.spawnLootInsidePrefab;

  // Lua 288-290. Not ported (Lua 288): colouradder.
  addComponent(inst, 'knownlocations', KnownLocations);
  addComponent(inst, 'entitytracker', EntityTracker<ShadowThrallTeammate>);

  // Lua 292-293
  inst.SetStateGraph(entity => ShadowThrallHornsStateGraph(entity));
  inst.SetBrain(entity => new ShadowThrallHornsBrain(entity));

  // Lua 295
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

/** Prefab("shadowthrall_horns", fn, assets, prefabs), Lua 300. */
export function shadowThrallHornsPrefabs(
  world: ShadowThrallHornsWorld,
): Record<typeof SHADOWTHRALL_HORNS_ID, PrefabEntityDefinition<ShadowThrallHornsInstance>> {
  return {
    [SHADOWTHRALL_HORNS_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: SHADOWTHRALL_HORNS_ART,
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

export const shadowThrallHornsRegistration = {
  create: shadowThrallHornsPrefabs,
  families: { shadowthralls: definePrefabIds([SHADOWTHRALL_HORNS_ID], true) },
};
