import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Repairable } from '../../componets/src/repairable';
import { Workable } from '../../componets/src/workable';
import type { ClockworkInstance } from './clockwork_common';
import { addComponent } from './components';
import {
  CHESSJUNK1_CONFIG,
  type BasePile as BasePileSignature,
  type Junk as JunkSignature,
  type OnHammered as OnHammeredSignature,
  type OnHit as OnHitSignature,
  type OnLoad as OnLoadSignature,
  type OnPlayerRepaired as OnPlayerRepairedSignature,
  type OnRepaired as OnRepairedSignature,
  type OnSave as OnSaveSignature,
  type SpawnScionAtXZ as SpawnScionAtXZSignature,
} from './generated/chessjunk1.schema';
import { CHESSJUNK2_CONFIG } from './generated/chessjunk2.schema';
import { CHESSJUNK3_CONFIG } from './generated/chessjunk3.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { FindPlayersInRangeSortedByDistance } from './simutil';
import { SpawnPrefab } from './SpawnPrefab';
import { MakeHauntableWork, MakeObstaclePhysics } from './standardcomponents';
import { TheWorld } from './TheWorld';

/** The recorded configuration of each Junk(style): only the style, its clips and the unported YOTH pouch differ. */
const CONFIGS = { 1: CHESSJUNK1_CONFIG, 2: CHESSJUNK2_CONFIG, 3: CHESSJUNK3_CONFIG } as const;
type ChessJunkStyle = keyof typeof CONFIGS;
/** What the styles share. */
const CONFIG = CHESSJUNK1_CONFIG;

export const CHESSJUNK_IDS = [CHESSJUNK1_CONFIG.prefab, CHESSJUNK2_CONFIG.prefab, CHESSJUNK3_CONFIG.prefab] as const;
export type ChessJunkId = (typeof CHESSJUNK_IDS)[number];
/** chessjunk.lua OnSave: repaired, repairerid and repairerchar. */
export interface ChessJunkSaveState {
  repaired: true;
  repairerid?: string;
  repairerchar?: string;
}

// Lua 28-40
SetSharedLootTable(CONFIG.lootTable.name, CONFIG.lootTable.loot);

// Lua 42
const MAXHITS = CONFIG.workable.maxWork;

/** BasePile's inst.style, inst.repaired, inst.repairerid and inst.repairerchar. */
export class ChessJunkInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    hauntable: Hauntable;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    repairable: Repairable;
    workable: Workable<ChessJunkInstance>;
  };
  readonly style: ChessJunkStyle;
  repaired?: boolean;
  repairerid?: string;
  repairerchar?: string;
  constructor(style: ChessJunkStyle) {
    super(CONFIGS[style].prefab, new SpriteState({ name: CONFIGS[style].initialClip, billboard: true }));
    this.style = style;
  }
}

/**
 * Lua 46-78. bishop_nightmare (bishop.lua 312-329), knight_nightmare (knight.lua 191-208) and rook_nightmare (rook.lua
 * 265-283) are not ported: SpawnPrefab finds none of them, and the source's own nil check leaves the smoke alone.
 */
const SpawnScionAtXZ: SpawnScionAtXZSignature = (x, z, friendly, style, player, repairerid, repairerchar) => {
  const pos = new Vector3(x, 0, z);
  // Lua 47
  SpawnPrefab(CONFIG.scion.smoke, pos);
  // Lua 49-53, 56
  const scion = SpawnPrefab(
    style === 1
      ? Math.random() < 0.5
        ? 'bishop_nightmare'
        : 'knight_nightmare'
      : style === 2
        ? Math.random() < 0.3
          ? 'rook_nightmare'
          : 'knight_nightmare'
        : Math.random() < 0.3
          ? 'rook_nightmare'
          : 'bishop_nightmare',
    pos,
  ) as ClockworkInstance | undefined;
  // Lua 55
  if (scion) {
    // Lua 61
    if (friendly) {
      // Lua 62
      if (scion.TryBefriendChess && !scion.TryBefriendChess(scion, player)) {
        // Lua 63-67
        for (const v of FindPlayersInRangeSortedByDistance(pos, dstUnitsToWorld(20), true)) {
          if (scion.TryBefriendChess(scion, v)) {
            break;
          }
        }
      }
      // Lua 69-73
      if (!scion.components.follower?.GetLeader() && repairerid && scion.components.followermemory) {
        scion.components.followermemory.RememberLeaderDetails(repairerid, repairerchar);
      }
      // Lua 74-75. The source's CanTarget refuses nil itself.
    } else if (player && scion.components.combat.CanTarget(player)) {
      scion.components.combat.SetTarget(player);
    }
  }
};

/** Lua 80-87. */
const OnPlayerRepaired: OnPlayerRepairedSignature = (inst, player) => {
  // Lua 81-82
  inst.components.lootdropper.AddChanceLoot(CONFIG.repaired.loot.prefab, CONFIG.repaired.loot.chance);
  inst.components.lootdropper.DropLoot();
  // Lua 84-86
  const { x, z } = inst.getPosition();
  inst.remove();
  SpawnScionAtXZ(x, z, true, inst.style, player, inst.repairerid, inst.repairerchar);
};

/** Lua 89-104. */
const OnRepaired: OnRepairedSignature = (inst, doer) => {
  const { hit, idle } = CONFIGS[inst.style];
  // Lua 90
  if (inst.components.workable.GetWorkLeft() < MAXHITS) {
    // Lua 91-93
    inst.SoundEmitter!.PlaySound(CONFIG.sounds.repair);
    inst.AnimState.PlayAnimation(hit);
    inst.AnimState.PushAnimation(idle, false);
  } else {
    // Lua 95-98
    inst.AnimState.PlayAnimation(hit, true);
    inst.SoundEmitter!.PlaySound(CONFIG.sounds.resurrect);
    inst.DoTaskInTime(CONFIG.repaired.delay, () => OnPlayerRepaired(inst, doer));
    inst.repaired = true;
    // Lua 99-102
    const userid = (doer as { readonly userid?: string } | undefined)?.userid;
    if (doer && userid) {
      inst.repairerid = userid;
      inst.repairerchar = doer.prefab;
    }
  }
};

/** Lua 106-120. */
const OnHammered: OnHammeredSignature = (inst, worker) => {
  // Lua 107
  inst.components.lootdropper.DropLoot();
  // Lua 109-110
  const { x, y, z } = inst.getPosition();
  inst.remove();
  // Lua 112: TryLuckRoll is the plain chance, as there is no luck stat.
  if (Math.random() <= CONFIG.scion.chance) {
    // Lua 113-114
    TheWorld.PushEvent(CONFIG.scion.strike, new Vector3(x, 0, z));
    SpawnScionAtXZ(x, z, false, inst.style, worker as PrefabInstance | undefined, undefined, undefined);
  } else {
    // Lua 116-118
    SpawnPrefab(CONFIG.collapse.prefab, new Vector3(x, y, z))?.SetMaterial(CONFIG.collapse.material);
  }
};

/** Lua 122-126. */
const OnHit: OnHitSignature = inst => {
  const { hit, idle } = CONFIGS[inst.style];
  inst.AnimState.PlayAnimation(hit);
  inst.AnimState.PushAnimation(idle, false);
  inst.SoundEmitter!.PlaySound(CONFIG.sounds.hit);
};

/** Lua 128-134. */
const OnSave: OnSaveSignature = (inst, data) => {
  if (inst.repaired) {
    data.chessJunk = {
      repaired: true,
      ...(inst.repairerid === undefined ? {} : { repairerid: inst.repairerid }),
      ...(inst.repairerchar === undefined ? {} : { repairerchar: inst.repairerchar }),
    };
  }
};

/** Lua 136-143. */
const OnLoad: OnLoadSignature = (inst, data) => {
  const saved = data.chessJunk;
  if (saved?.repaired) {
    inst.components.workable.SetWorkLeft(MAXHITS);
    OnRepaired(inst, undefined);
    inst.repairerid = saved.repairerid;
    inst.repairerchar = saved.repairerchar;
  }
};

// Not ported (Lua 145-159): YOTH_OnLootPrefabSpawned; it fills the pouch below, and there are no special events.
// const YOTH_OnLootPrefabSpawned: YOTH_OnLootPrefabSpawnedSignature = (inst, data) => {
//   // Lua 146-148: if data.loot is a redpouch_yoth with unwrappable then
//   // Lua 149-151: unwrappable:WrapItems({ SpawnPrefab("lucky_goldnugget") })
//   // Lua 153-155: each of the wrapped items is removed
// };

/** Lua 161-223. */
const BasePile: BasePileSignature = style => {
  const inst = new ChessJunkInstance(style);
  inst.AddSoundEmitter();
  // Lua 170: MakeObstaclePhysics(inst, 1.2), of the definition's physics, whose blocker tag comes first here.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 175
  inst.minimap.SetIcon(CONFIG.minimapIcon);
  // Lua 179-181: the bank and the build are the definition's assets.
  inst.AnimState.PlayAnimation(CONFIGS[style].initialClip);
  // Not ported (Lua 183, 191-195): scrapbook_proxy, scrapbook_deps, scrapbook_anim and scrapbook_speechname.

  // Lua 197
  addComponent(inst, 'inspectable', Inspectable);

  // Lua 199-200
  const lootdropper = addComponent(inst, 'lootdropper', LootDropper);
  lootdropper.SetChanceLootTable(CONFIG.lootTable.name);
  // Not ported (Lua 201-204): there are no special events, and redpouch_yoth is not ported.
  //   if IsSpecialEventActive(SPECIAL_EVENTS.YOTH) and (style == 1 or style == 2) then
  //       inst.components.lootdropper:AddChanceLoot("redpouch_yoth", style == 1 and 0.66 or 1.0)
  //       inst:ListenForEvent("loot_prefab_spawned", YOTH_OnLootPrefabSpawned)
  //   end

  // Lua 206-211
  const workable = addComponent(inst, 'workable', Workable<ChessJunkInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetMaxWork(MAXHITS);
  workable.SetOnFinishCallback(OnHammered);
  workable.SetOnWorkCallback(OnHit);

  // Lua 213-215
  const repairable = addComponent(inst, 'repairable', Repairable, workable, CONFIG.repairMaterial);
  repairable.onrepaired = doer => OnRepaired(inst, doer as PrefabInstance | undefined);

  // Lua 217
  MakeHauntableWork(inst);

  // Lua 219-220
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  return inst;
};

/** Lua 225-229. */
const Junk: JunkSignature = style => () => BasePile(style);

/**
 * chessjunk1, 2 and 3. Not ported (Lua 231-252): the random `chessjunk` (RandomJunkFn) and the ruins respawners
 * (onruinsrespawn, prefabs/ruinsrespawner.lua).
 */
export function chessJunkPrefabs(): Readonly<Record<ChessJunkId, PrefabEntityDefinition<ChessJunkInstance>>> {
  const definition = (style: ChessJunkStyle): PrefabEntityDefinition<ChessJunkInstance> => ({
    fn: Junk(style),
    assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
    assetOptions: { instancedAnimations: 'all' },
    physics: { make: MakeObstaclePhysics, radius: CONFIG.physicsRadius },
    minimapIcon: CONFIG.minimapIcon,
  });
  return { chessjunk1: definition(1), chessjunk2: definition(2), chessjunk3: definition(3) };
}

export const chessJunkRegistration = {
  create: chessJunkPrefabs,
  families: { chessJunk: definePrefabIds(CHESSJUNK_IDS, true) },
};
