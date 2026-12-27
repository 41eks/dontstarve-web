import { SpriteState } from '@dontstarve-web/display';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';

export const POCKETWATCH_CAST_FX_ID = 'pocketwatch_cast_fx' as const;
export const POCKETWATCH_WARPBACK_FX_ID = 'pocketwatch_warpback_fx' as const;
export const POCKETWATCH_WARPBACKOUT_FX_ID = 'pocketwatch_warpbackout_fx' as const;
export type StaffCastFxId =
  | typeof POCKETWATCH_CAST_FX_ID
  | typeof POCKETWATCH_WARPBACK_FX_ID
  | typeof POCKETWATCH_WARPBACKOUT_FX_ID;

export class StaffCastFxInstance extends PrefabInstance {
  /** Lua 54: `inst.SetUp`. */
  SetUp!: (colour: readonly [number, number, number]) => void;

  /** Lua 40: Transform:SetFourFaced(). */
  // conventions-allow instance-method: the engine's four-faced Transform turns the art with the entity.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, 4);
  }
}

/** Lua 23-25: `local function SetUp`. */
function SetUp(inst: StaffCastFxInstance, colour: readonly [number, number, number]): void {
  // Lua 24
  inst.AnimState.SetMultColour(colour[0], colour[1], colour[2], 1);
}

/** Lua 27-63: `local function MakeStaffFX`. */
function MakeStaffFX(
  prefab: StaffCastFxId,
  anim: string,
  build: string,
  bank: string,
): PrefabEntityDefinition<StaffCastFxInstance> {
  const archive = `${build}.zip`;
  return {
    // Lua 28-62
    fn: () => {
      // Lua 29-32. Lua 43-44: SetBank and SetBuild are the definition's assets.
      const inst = new StaffCastFxInstance(prefab, new SpriteState({ name: anim, billboard: true }));
      // Lua 35
      inst.addTag('FX');
      // Not ported (Lua 37-38): ismount. No rider is ported, so the mounted effects are not made.
      //   inst.Transform:SetSixFaced()
      // Lua 40
      inst.setRotation(0);
      // Lua 46
      inst.sprite.setDepthOffset(true);
      // Lua 54
      inst.SetUp = colour => SetUp(inst, colour);
      // Lua 56
      inst.persists = false;
      // Lua 45, 59: PlayAnimation(anim), and inst.Remove on its animover.
      inst.sprite.playOnce(anim, () => inst.remove());
      // Lua 61
      return inst;
    },
    assets: { animationArchive: archive, buildArchives: [archive], bank },
    assetOptions: { colour: [1, 1, 1] },
    targetable: false,
    alwaysActive: true,
    loadsWithDependents: true,
  };
}

// Not ported (Lua 65-72): staffcastfx, cointosscastfx and their mounted forms, which no ported state spawns, and
// pocketwatch_cast_fx_mount, as no rider is ported.
//   Prefab("staffcastfx", MakeStaffFX("staff"), assets),
//   Prefab("staffcastfx_mount", MakeStaffFX("staff_mount", nil, nil, true), assets),
//   Prefab("cointosscastfx", MakeStaffFX("cointoss", "cointosscast_fx", "cointosscast_fx"), assets_cointoss),
//   Prefab("cointosscastfx_mount", MakeStaffFX("cointoss", "cointosscast_fx", "mount_cointosscast_fx", true), assets_cointoss),
//   Prefab("pocketwatch_cast_fx_mount", MakeStaffFX("pocketwatch_cast", "pocketwatch_casting_fx_mount", "pocketwatch_casting_fx_mount", true), assets_pocketwatch),
export function staffCastFxPrefabs(): Readonly<Record<StaffCastFxId, PrefabEntityDefinition<StaffCastFxInstance>>> {
  return {
    [POCKETWATCH_CAST_FX_ID]: MakeStaffFX(
      POCKETWATCH_CAST_FX_ID,
      'pocketwatch_cast',
      'pocketwatch_casting_fx',
      'pocketwatch_cast_fx',
    ),
    [POCKETWATCH_WARPBACK_FX_ID]: MakeStaffFX(
      POCKETWATCH_WARPBACK_FX_ID,
      'warpfx',
      'pocketwatch_warp_casting_fx',
      'pocketwatch_warp_casting_fx',
    ),
    [POCKETWATCH_WARPBACKOUT_FX_ID]: MakeStaffFX(
      POCKETWATCH_WARPBACKOUT_FX_ID,
      'warpfx_pst',
      'pocketwatch_warp_casting_fx',
      'pocketwatch_warp_casting_fx',
    ),
  };
}

export const staffCastFxRegistration = {
  create: staffCastFxPrefabs,
  families: { staffCastFx: definePrefabIds([]) },
};
