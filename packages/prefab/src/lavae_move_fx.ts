import { SpriteState } from '@dontstarve-web/display';
import { luaFunction } from '../../componets/src/luaTrace';
import { LAVAE_MOVE_FX_CONFIG as CONFIG } from './generated/lavae_move_fx.schema';
import type * as Lua from './generated/lavae_move_fx.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';

/**
 * prefabs/lavae_move_fx.lua: the trail lavae_move_fx leaves behind a lavae and hutch_move_fx behind a hutch. The
 * networked proxy and the entity PlayFX draws it with are one entity here, so its DoTaskInTime(1, inst.Remove) (Lua 75),
 * which removes the proxy alone, is not ported; the drawn clip still ends the entity (Lua 30).
 */
export const LAVAE_MOVE_FX_ID = CONFIG.prefab;
export type MoveFxId = keyof typeof CONFIG.ranges;
type Variation = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Lua 1-4. */
export const MOVE_FX_ART = { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank };

/** common_fn's inst, with the fields lavae_fn and hutch_fn set. */
export class LavaeMoveFx extends PrefabInstance {
  /** net_tinybyte _rand and _scale. */
  _rand = 0;
  _scale = 0;
  _complete = false;
  _min_scale!: number;
  _max_scale!: number;
  SetVariation!: Lua.SetVariation;
}

// Lua 6-31. SetFromProxy and the FX tag are the entity's own; hutch_fn's _colour (Lua 26-28) is its sprite's colour.
const PlayFX: Lua.PlayFX = luaFunction('PlayFX', (proxy: LavaeMoveFx, variation, scale): void => {
  proxy.setScale(scale);
  const { name } = CONFIG.clips[`trail${variation as Variation}`];
  proxy.AnimState.PlayAnimation(name);
  proxy.DoTaskInTime(CONFIG.clipSeconds[name], () => proxy.remove());
});

// Lua 33-41
const OnRandDirty: Lua.OnRandDirty = luaFunction('OnRandDirty', (inst: LavaeMoveFx): void => {
  if (inst._complete || inst._rand <= 0) {
    return;
  }

  //Delay one frame in case we are about to be removed
  const variation = inst._rand;
  const scale = (inst._scale / CONFIG.scaleSteps) * (inst._max_scale - inst._min_scale) + inst._min_scale;
  inst.DoTaskInTime(0, () => PlayFX(inst, variation, scale));
  inst._complete = true;
});

// Lua 43-47. Setting _rand raises "randdirty" when it changes; _scale arrives with it.
const SetVariation: Lua.SetVariation = luaFunction('SetVariation', (inst: LavaeMoveFx, rand, scale): void => {
  const dirty = inst._rand !== rand;
  inst._rand = rand;
  //scale range from inst._min_scale -> inst._max_scale
  const step = Math.floor(((scale - inst._min_scale) / (inst._max_scale - inst._min_scale)) * CONFIG.scaleSteps + 0.5);
  inst._scale = Math.max(0, Math.min(CONFIG.scaleSteps, step));
  if (dirty) {
    OnRandDirty(inst);
  }
});

/** Lua 49-93: common_fn, with lavae_fn's or hutch_fn's scale range. It is hidden until PlayFX. */
export function MakeMoveFx(prefab: MoveFxId): LavaeMoveFx {
  const inst = new LavaeMoveFx(prefab, new SpriteState({ name: CONFIG.clips.trail1.name, none: true }));
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.SetVariation = SetVariation;
  inst.persists = false;
  inst._min_scale = CONFIG.ranges[prefab].minScale;
  inst._max_scale = CONFIG.ranges[prefab].maxScale;
  // Lua 23-24
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(CONFIG.sortOrder);
  return inst;
}

/** Prefab("lavae_move_fx", lavae_fn, assets), Lua 95. hutch.ts makes hutch_move_fx, Lua 96, itself. */
export function lavaeMoveFxPrefabs(): Record<typeof LAVAE_MOVE_FX_ID, PrefabEntityDefinition<LavaeMoveFx>> {
  return {
    [LAVAE_MOVE_FX_ID]: {
      fn: () => MakeMoveFx(LAVAE_MOVE_FX_ID),
      assets: MOVE_FX_ART,
      targetable: false,
      // Lua 11: SetCanSleep(false).
      alwaysActive: true,
    },
  };
}
