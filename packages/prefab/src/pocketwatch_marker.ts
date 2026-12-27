import { SpriteState } from '@dontstarve-web/display';
import type { WarpMarker } from '../../componets/src/positionalwarp';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';

// pocketwatch.lua's marker prefabs. They are not items, so they register apart from the watches of pocketwatch.ts.

export const POCKETWATCH_WARP_MARKER_ID = 'pocketwatch_warp_marker' as const;
export const POCKETWATCH_RECALL_MARKER_ID = 'pocketwatch_recall_marker' as const;
export type PocketWatchMarkerId = typeof POCKETWATCH_WARP_MARKER_ID | typeof POCKETWATCH_RECALL_MARKER_ID;

const ART = { archive: 'pocketwatch_warp_marker.zip', bank: 'pocketwatch_warp_marker' } as const;

/** `Prefab("pocketwatch_recall_marker")`. */
export class RecallMarkerInstance extends PrefabInstance {
  ShowMarker!: (viewer: PrefabInstance) => void;
  RemoveMarker!: () => void;
}

/** `Prefab("pocketwatch_warp_marker")`. */
export class WarpMarkerInstance extends PrefabInstance implements WarpMarker {
  inuse?: boolean;
  anim_id?: number;
  SetMarkerViewer!: (viewer: PrefabInstance) => void;
  ShowMarker!: () => void;
  HideMarker!: () => void;
}

/** Lua 169-175: `local function recallmarker_ShowMarker`. The one player is ThePlayer, who sees the marker. */
function recallmarker_ShowMarker(_inst: RecallMarkerInstance, _viewer: PrefabInstance): void {
  // Not ported (Lua 170-174): there is one player, so no other's marker to hide.
  //   inst.Network:SetClassifiedTarget(viewer)
  //   if viewer ~= ThePlayer then
  //     inst.AnimState:OverrideMultColour(1, 1, 1, 0)
  //   end
}

/** Lua 177-185: `local function recallmarker_RemoveMarker`. */
function recallmarker_RemoveMarker(inst: RecallMarkerInstance): void {
  // Lua 178
  if (inst.IsAsleep()) {
    // Lua 179
    inst.remove();
  } else {
    // Lua 181-183
    inst.AnimState.PlayAnimation('idle_pst');
    inst.AnimState.PushAnimation('off', false);
    inst.DoTaskInTime(0.5, () => inst.remove());
  }
}

/** Lua 187-217: `local function recallmarkerfn`. */
function recallmarkerfn(): RecallMarkerInstance {
  // Lua 188-191. Lua 194-195: SetBuild and SetBank are the definition's assets.
  const inst = new RecallMarkerInstance(POCKETWATCH_RECALL_MARKER_ID, new SpriteState({ name: 'idle_pre' }));
  // Lua 196-197
  inst.sprite.setGround(0);
  // Lua 198-199
  inst.AnimState.PlayAnimation('idle_pre');
  inst.AnimState.PushAnimation('idle_loop', true);
  // Lua 200
  inst.AnimState.SetMultColour(1, 1, 1, 0.6);
  // Lua 202-203
  inst.addTag('NOBLOCK');
  inst.addTag('FX');
  // Lua 211
  inst.persists = false;
  // Lua 213-214
  inst.ShowMarker = viewer => recallmarker_ShowMarker(inst, viewer);
  inst.RemoveMarker = () => recallmarker_RemoveMarker(inst);
  // Lua 216
  return inst;
}

/** Lua 309-315: `local function warpmarker_SetMarkerViewer`. */
function warpmarker_SetMarkerViewer(_inst: WarpMarkerInstance, _viewer: PrefabInstance): void {
  // Not ported (Lua 310-314): there is one player, so no other's marker to hide.
  //   inst.Network:SetClassifiedTarget(viewer)
  //   if viewer ~= ThePlayer then
  //     inst.AnimState:OverrideMultColour(1, 1, 1, 0)
  //   end
}

/** Lua 317-323: `local function warpmarker_HideMarker`. */
function warpmarker_HideMarker(inst: WarpMarkerInstance): void {
  // Lua 318
  if (inst.inuse) {
    // Lua 319-321
    inst.inuse = false;
    inst.AnimState.PlayAnimation(`mark${inst.anim_id}_pst`);
    inst.AnimState.PushAnimation('off', false);
  }
}

/** Lua 325-332: `local function warpmarker_ShowMarker`. */
function warpmarker_ShowMarker(inst: WarpMarkerInstance): void {
  // Lua 326
  inst.anim_id = Math.floor(Math.random() * 4) + 1;
  // Lua 327-328
  inst.AnimState.PlayAnimation(`mark${inst.anim_id}_pre`);
  inst.AnimState.PushAnimation(`mark${inst.anim_id}_loop`, true);
  // Lua 329
  inst.inuse = true;
  // Lua 330
  inst.setRotation(Math.floor(Math.random() * 360) + 1);
  // Lua 331
  inst.Show();
}

/** Lua 334-366: `local function warpmarkerfn`. */
function warpmarkerfn(): WarpMarkerInstance {
  // Lua 335-338. Lua 341-342: SetBuild and SetBank are the definition's assets.
  const inst = new WarpMarkerInstance(POCKETWATCH_WARP_MARKER_ID, new SpriteState({ name: 'off' }));
  // Lua 343-344
  inst.sprite.setGround(0);
  // Lua 345
  inst.AnimState.PlayAnimation('off');
  // Lua 346
  inst.AnimState.SetMultColour(1, 1, 1, 0.6);
  // Lua 348
  inst.Hide();
  // Lua 350-351
  inst.addTag('NOBLOCK');
  inst.addTag('FX');
  // Lua 359
  inst.persists = false;
  // Lua 361-363
  inst.SetMarkerViewer = viewer => warpmarker_SetMarkerViewer(inst, viewer);
  inst.ShowMarker = () => warpmarker_ShowMarker(inst);
  inst.HideMarker = () => warpmarker_HideMarker(inst);
  // Lua 365
  return inst;
}

/** Lua 427, 429. */
export function pocketWatchMarkerPrefabs(): {
  readonly [POCKETWATCH_WARP_MARKER_ID]: PrefabEntityDefinition<WarpMarkerInstance>;
  readonly [POCKETWATCH_RECALL_MARKER_ID]: PrefabEntityDefinition<RecallMarkerInstance>;
} {
  const assetOptions = { colour: [1, 1, 1], opacity: 1 } as const;
  const assets = { animationArchive: ART.archive, buildArchives: [ART.archive], bank: ART.bank };
  return {
    [POCKETWATCH_WARP_MARKER_ID]: { fn: warpmarkerfn, assets, assetOptions, targetable: false },
    [POCKETWATCH_RECALL_MARKER_ID]: { fn: recallmarkerfn, assets, assetOptions, targetable: false },
  };
}

export const pocketWatchMarkerRegistration = {
  create: pocketWatchMarkerPrefabs,
  families: { pocketWatchMarkers: definePrefabIds([]) },
};
