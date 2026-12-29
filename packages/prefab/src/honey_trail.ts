import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { LocoMotor } from '../../componets/src/locomotor';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { luaFunction } from '../../componets/src/luaTrace';
import { backgroundMeshOrder } from './animSortOrder';
import { HONEY_TRAIL_CONFIG as CONFIG } from './generated/honey_trail.schema';
import type * as Lua from './generated/honey_trail.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { TheSim } from './TheSim';

/**
 * prefabs/honey_trail.lua. Not ported: the client's half, OnUpdateClient, OnIsFadingDirty and the _isfading net_bool
 * (Lua 18-33), as one entity is both here.
 */
export const HONEY_TRAIL_ID = CONFIG.prefab;
type Clip = keyof typeof CONFIG.clips;

export const HONEY_TRAIL_ART = {
  animationArchive: CONFIG.archives[0],
  buildArchives: [CONFIG.archives[0]],
  bank: CONFIG.bank,
};

const HONEYTRAILSLOWDOWN_MUST_TAGS = ['locomotor'];
const HONEYTRAILSLOWDOWN_CANT_TAGS = ['flying', 'playerghost', 'INLIMBO', 'honey_ammo_afflicted', 'vigorbuff'];
const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));

/** honey_trail.lua's inst: the fields SetVariation keeps on it. */
export class HoneyTrailInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  trailname?: string;
  duration = 0;
  task!: EntityTask;
  SetVariation!: Lua.SetVariation;
}

// Lua 5-17
const OnUpdateServer: Lua.OnUpdateServer = luaFunction(
  'OnUpdateServer',
  (inst: HoneyTrailInstance, _x, _y, _z, rad, server_exclude_tags): void => {
    // Not ported (Lua 7-8, 12): inst.registered_tags and inst.filterfn, which only OverrideSearchParams sets; the
    // shrouden calls it.
    const { x, y, z } = inst.getPosition();
    for (const v of TheSim.FindEntities(x, y, z, rad, HONEYTRAILSLOWDOWN_MUST_TAGS, server_exclude_tags)) {
      (v.components as { locomotor?: LocoMotor }).locomotor?.PushTempGroundSpeedMultiplier(CONFIG.speedPenalty);
    }
  },
);

// Lua 33-37
const OnStartFade: Lua.OnStartFade = luaFunction('OnStartFade', (inst: HoneyTrailInstance): void => {
  inst.AnimState.PlayAnimation(CONFIG.clips[`${inst.trailname}_pst` as Clip].name);
  inst.task.Cancel();
});

// Lua 39-46
const OnAnimOver: Lua.OnAnimOver = luaFunction('OnAnimOver', (inst: HoneyTrailInstance): void => {
  if (inst.AnimState.IsCurrentAnimation(`${inst.trailname}_pre`)) {
    inst.AnimState.PlayAnimation(CONFIG.clips[inst.trailname as Clip].name);
    inst.DoTaskInTime(inst.duration, () => OnStartFade(inst));
  } else if (inst.AnimState.IsCurrentAnimation(`${inst.trailname}_pst`)) {
    inst.remove();
  }
});

// Lua 48-57. The scale is the radius in DST units.
const OnInit: Lua.OnInit = luaFunction('OnInit', (inst: HoneyTrailInstance, _exclude_tags, scale): void => {
  const { x, y, z } = inst.getPosition();
  const rad = dstUnitsToWorld(scale);
  inst.task.Cancel();
  inst.task = inst.DoPeriodicTask(0, () => OnUpdateServer(inst, x, y, z, rad, _exclude_tags));
  OnUpdateServer(inst, x, y, z, rad, _exclude_tags);
});

// Lua 59-72
const SetVariation: Lua.SetVariation = luaFunction(
  'SetVariation',
  (inst: HoneyTrailInstance, rand, scale, duration): void => {
    if (inst.trailname === undefined) {
      inst.setScale(scale);

      inst.trailname = `trail${rand}`;
      inst.duration = duration;
      inst.SoundEmitter.PlaySound(CONFIG.sound);
      inst.AnimState.PlayAnimation(CONFIG.clips[`${inst.trailname}_pre` as Clip].name);
      inst.ListenForEvent('animover', () => OnAnimOver(inst));

      OnInit(inst, HONEYTRAILSLOWDOWN_CANT_TAGS, scale);
    }
  },
);

/** Lua 74-105: fn on the master sim, in its order. */
function fn(sprites: { readonly archives: unknown }): HoneyTrailInstance {
  // It plays nothing until SetVariation.
  const inst = new HoneyTrailInstance(HONEY_TRAIL_ID, new SpriteState({ name: CONFIG.clips.trail1.name, none: true }));
  inst.AddSoundEmitter();
  inst.addTag('FX');

  // Lua 84-87: LAYER_BACKGROUND, sort order 3. The bank is the definition's.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  const animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(animstate);
  inst.onRemove(() => animstate.dispose());
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(backgroundMeshOrder(CONFIG.sortOrder));

  inst.SetVariation = SetVariation;

  inst.persists = false;
  inst.task = inst.DoTaskInTime(0, () => inst.remove());
  return inst;
}

/** Prefab("honey_trail", fn, assets), Lua 107. */
export const honeyTrailPrefabs = (): Record<typeof HONEY_TRAIL_ID, PrefabEntityDefinition<HoneyTrailInstance>> => ({
  [HONEY_TRAIL_ID]: { fn: (_position, sprites) => fn(sprites), assets: HONEY_TRAIL_ART, targetable: false },
});
