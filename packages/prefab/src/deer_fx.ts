import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { DEGREES } from '../../behaviours/src/simutil';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { GetEntityTemperature, SetEntityTemperature } from '../../componets/src/componentutil';
import { Propagator } from '../../componets/src/propagator';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import type { DeerInstance } from './deer';
import { DEER_ICE_CIRCLE_CONFIG as CONFIG } from './generated/deer_ice_circle.schema';
import type * as Lua from './generated/deer_ice_circle.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEventPath } from './sound';
import { SpawnPrefab } from './SpawnPrefab';
import { TheSim } from './TheSim';
import { GetRandomMinMax, LuaMath } from './util';

/**
 * prefabs/deer_fx.lua: the ice and fire circles of Klaus's gemmed deer, the effects they spawn, and the charges the deer
 * hold while they cast.
 */
const EFFECT_CONFIGS = { ...CONFIG.effects, ...CONFIG.charges };
export type DeerFxId = keyof typeof EFFECT_CONFIGS;

// tuning.lua 698-706
const DEER_ICE_SPEED_PENALTY = 0.4;
const DEER_ICE_TEMPERATURE = -2;
const DEER_ICE_FATIGUE = 0.1;
const DEER_ICE_FREEZE_LOCK_FRAMES = 30;
const DEER_FIRE_TEMPERATURE = 72; //must be higher than OVERHEAT_TEMP
const DEER_FIRE_IGNITE_FRAMES = 30;

type OnKillFX = (inst: DeerFxInstance, anim: string | undefined) => void;

export class DeerFxInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { propagator?: Propagator };
  /** inst._fade (net_smallbyte) and its settings: up to _fadeframes it fades in, up to twice that and one more, out. */
  _fade?: number;
  _fadeframes = 0;
  _fadeintensity = 0;
  _faderadius = 0;
  _fadefalloff = 0;
  _fadeinspeed = 0;
  _fadeoutspeed = 0;
  _fadetask?: EntityTask;
  /** Light:SetColour. */
  lightcolour: readonly [number, number, number] = [1, 1, 1];
  killed?: boolean;
  fx?: DeerFxInstance[];
  fxcount = 0;
  fxprefabs: readonly DeerFxId[] = [];
  burstprefab?: DeerFxId;
  burstdelay?: number;
  angles?: number[];
  task?: EntityTask;
  /** The circle's radius, in DST units; a net_float on the ice circle. */
  _rad = 0;
  /** By target, the ticks left before it can be frozen again, or those it has stood in the fire. */
  _track1: Map<PrefabInstance, number> = new Map();
  _track2: Map<PrefabInstance, number> = new Map();
  TriggerFX?: () => void;
  KillFX!: (anim?: string) => void;
  OnKillFX?: OnKillFX;
}

// Lua 4-26
const OnUpdateFade: Lua.OnUpdateFade = inst => {
  let k: number;
  if (inst._fade! <= inst._fadeframes) {
    inst._fade = Math.min(inst._fade! + inst._fadeinspeed, inst._fadeframes);
    k = inst._fade / inst._fadeframes;
  } else {
    inst._fade = Math.min(inst._fade! + inst._fadeoutspeed, inst._fadeframes * 2 + 1);
    k = (inst._fadeframes * 2 + 1 - inst._fade) / inst._fadeframes;
  }

  // Lua 14-20
  inst.light.set(
    inst._fade > 0 && inst._fade <= inst._fadeframes * 2
      ? {
          intensity: inst._fadeintensity * k,
          radius: dstUnitsToWorld(inst._faderadius * k),
          falloff: 1 - (1 - inst._fadefalloff) * k,
          colour: inst.lightcolour,
        }
      : null,
  );

  if (inst._fade === inst._fadeframes || inst._fade > inst._fadeframes * 2) {
    inst._fadetask!.Cancel();
    inst._fadetask = undefined;
  }
};

// Not ported (Lua 28-33): OnFadeDirty, which only a client runs.

// Lua 35-40
const FadeOut: Lua.FadeOut = inst => {
  inst._fade = inst._fadeframes + 1;
  if (inst._fadetask === undefined) {
    inst._fadetask = inst.DoPeriodicTask(FRAMES, OnUpdateFade);
  }
};

// Lua 42-48
const OnFXKilled: Lua.OnFXKilled = inst => {
  if (inst.fxcount > 0) {
    inst.fxcount = inst.fxcount - 1;
  } else {
    inst.remove();
  }
};

// Lua 50-66
const TriggerFX: Lua.TriggerFX = inst => {
  if (!inst.killed && inst.fx !== undefined) {
    return;
  }
  inst.fx = [];
  inst.fxcount = 0;
  const onremovefx = () => {
    OnFXKilled(inst);
  };
  for (const v of inst.fxprefabs) {
    const fx = SpawnPrefab(v, inst.getPosition()) as DeerFxInstance;
    fx.entityParent = inst;
    inst.fxcount = inst.fxcount + 1;
    inst.ListenForEvent('onremove', onremovefx, fx);
    inst.fx.push(fx);
  }
};

// Lua 68-89
const KillFX: Lua.KillFX = (inst, anim) => {
  if (!inst.killed) {
    if (inst.OnKillFX !== undefined) {
      inst.OnKillFX(inst, anim);
    }
    inst.killed = true;
    inst.AnimState.PlayAnimation(anim ?? 'pst');
    inst.DoTaskInTime(
      inst.AnimState.GetCurrentAnimationLength() + 0.25,
      inst.fx !== undefined ? OnFXKilled : inst => inst.remove(),
    );
    if (inst.task !== undefined) {
      inst.task.Cancel();
      inst.task = undefined;
    }
    if (inst._fade !== undefined) {
      FadeOut(inst);
    }
    if (inst.fx !== undefined) {
      for (const v of inst.fx) {
        v.KillFX();
      }
    }
  }
};

// Lua 93-95
const RANDOM_SEGS = 8;
const SEG_ANGLE = 360 / RANDOM_SEGS;
const ANGLE_VARIANCE = (SEG_ANGLE * 2) / 3;
// Lua 96-109
const GetRandomAngle: Lua.GetRandomAngle = inst => {
  if (inst.angles === undefined) {
    inst.angles = [];
    const offset = Math.random() * 360;
    for (let i = 0; i <= RANDOM_SEGS - 1; i++) {
      inst.angles.push(offset + i * SEG_ANGLE);
    }
  }
  let rnd = Math.random();
  rnd = rnd * rnd;
  const [angle] = inst.angles.splice(Math.max(1, Math.ceil(rnd * rnd * RANDOM_SEGS)) - 1, 1);
  inst.angles.push(angle);
  return (angle + Math.random() * ANGLE_VARIANCE) * DEGREES;
};

// Lua 111-118. x and z are in world units, the radii in DST units.
const DoBurst: Lua.DoBurst = (inst, x, z, minr, maxr) => {
  if (inst.burstprefab !== undefined) {
    const theta = GetRandomAngle(inst);
    const rad = dstUnitsToWorld(GetRandomMinMax(minr, maxr));
    const at = inst.getPosition().clone();
    SpawnPrefab(inst.burstprefab, at.set(x + rad * Math.cos(theta), 0, z + rad * Math.sin(theta)));
  }
};

// Lua 122-126
const ICE_CIRCLE_RADIUS = 3;
/** constants.lua FUELTYPE. */
const FUELTYPES = [
  'BURNABLE',
  'USAGE',
  'MAGIC',
  'CAVE',
  'NIGHTMARE',
  'ONEMANBAND',
  'PIGTORCH',
  'CHEMICAL',
  'WORMLIGHT',
  'LIGHTER',
];
const NOTAGS = ['playerghost', 'INLIMBO', 'flight', 'invisible', ...FUELTYPES.map(v => `${v}_fueled`)];

// Lua 128
const FREEZETARGET_ONEOF_TAGS = ['locomotor', 'freezable', 'fire', 'smolder', 'inventoryitemtemperature'];
// Lua 129-192
const OnUpdateIceCircle: Lua.OnUpdateIceCircle = (inst, x, z) => {
  inst._rad = inst._rad * 0.98 + ICE_CIRCLE_RADIUS * 0.02;

  if (inst.fx !== undefined) {
    inst.burstdelay = (inst.burstdelay ?? 6) - 1;
    if (inst.burstdelay < 0) {
      inst.burstdelay = LuaMath.random(5, 6);
      DoBurst(inst, x, z, inst._rad - 0.7, inst._rad - 0.2);
    }
  }

  inst._track1 = inst._track2;
  inst._track2 = new Map();

  for (const v of TheSim.FindEntities(
    x,
    0,
    z,
    dstUnitsToWorld(inst._rad),
    undefined,
    NOTAGS,
    FREEZETARGET_ONEOF_TAGS,
  )) {
    if (v.isValid() && !(v.components.health !== undefined && v.components.health.IsDead())) {
      let gemresist = false;
      if (v.components.locomotor !== undefined) {
        if (v.hasTag('deergemresistance')) {
          gemresist = true;
        } else {
          v.components.locomotor.PushTempGroundSpeedMultiplier(DEER_ICE_SPEED_PENALTY);
        }
      }
      if (v.components.burnable !== undefined && v.components.fueled === undefined) {
        v.components.burnable.Extinguish();
      }
      const { freezable } = v.components;
      if (freezable !== undefined) {
        if (gemresist) {
          if (v.hasTag('deer')) {
            (v as DeerInstance).shouldavoidmagic = true;
          }
        } else if (inst.fx !== undefined) {
          if (freezable.IsFrozen()) {
            inst._track2.set(v, DEER_ICE_FREEZE_LOCK_FRAMES);
            freezable.AddColdness(0.1, 1);
          } else {
            const track = inst._track1.get(v) ?? 0;
            if (track > 0) {
              inst._track2.set(v, track - 1);
            }
            if (!inst._track2.has(v)) {
              freezable.AddColdness(Math.max(1, freezable.ResolveResistance() - freezable.coldness.value + 1), 1);
            } else if (freezable.coldness.value < freezable.ResolveResistance() * 0.7) {
              freezable.AddColdness(0.1, 1, true);
            }
          }
        } else if (!freezable.IsFrozen() && freezable.coldness.value < freezable.ResolveResistance() * 0.7) {
          freezable.AddColdness(0.1, 1, true);
        }
      }

      const ent_temp = GetEntityTemperature(v);
      if (ent_temp !== undefined && DEER_ICE_TEMPERATURE < ent_temp) {
        SetEntityTemperature(v, DEER_ICE_TEMPERATURE);
      }

      const { grogginess } = v.components;
      if (grogginess !== undefined && !grogginess.IsKnockedOut()) {
        const curgrog = grogginess.grog_amount;
        if (curgrog < DEER_ICE_FATIGUE) {
          grogginess.AddGrogginess(DEER_ICE_FATIGUE);
        }
      }
    }
  }
};

// Not ported (Lua 194-211): OnUpdateIceCircleClient and OnInitIceCircleClient, which only a client runs.

// Lua 213-218
const OnInitIceCircle: Lua.OnInitIceCircle = inst => {
  const { x, z } = inst.getPosition();
  inst._rad = 0.25;
  inst.task = inst.DoPeriodicTask(0, inst => OnUpdateIceCircle(inst, x, z));
  OnUpdateIceCircle(inst, x, z);
};

// Lua 220-222
const OnAnimOverIceCircle: Lua.OnAnimOverIceCircle = inst => {
  inst.SoundEmitter!.KillSound('loop');
};

// Lua 224-232
const deer_ice_circle_common_postinit: Lua.deer_ice_circle_common_postinit = inst => {
  inst.addTag('deer_ice_circle');
  // Not ported (Lua 229-231): OnInitIceCircleClient of a client.
};

// Lua 234-237
const deer_ice_circle_master_postinit: Lua.deer_ice_circle_master_postinit = inst => {
  inst.task = inst.DoTaskInTime(0, OnInitIceCircle);
  inst.ListenForEvent('animover', OnAnimOverIceCircle);
};

// Lua 239-242
const deer_ice_circle_onkillfx: Lua.deer_ice_circle_onkillfx = inst => {
  inst.removeTag('deer_ice_circle');
  inst._rad = 0;
};

// Lua 246-248
const deer_ice_fx_onkillfx: Lua.deer_ice_fx_onkillfx = inst => {
  inst.SoundEmitter!.KillSound('loop');
};

// Lua 252-254
const FIRE_CIRCLE_RADIUS = 3.6;
const FIRE_TARGET_ONEOF_TAGS = ['_health', 'canlight', 'freezable', 'inventoryitemtemperature'];
const FIND_DEER_ICE_CIRCLE_TAG = ['deer_ice_circle'];
// Lua 255-315
const OnUpdateFireCircle: Lua.OnUpdateFireCircle = (inst, x, z) => {
  inst._rad = inst._rad * 0.9 + FIRE_CIRCLE_RADIUS * 0.1;
  inst.components.propagator!.propagaterange = inst._rad;
  inst.components.propagator!.damagerange = inst._rad;

  if (inst._rad > 1) {
    inst.burstdelay = (inst.burstdelay ?? 2) - 1;
    if (inst.burstdelay < 0) {
      inst.burstdelay = LuaMath.random(1, 2);
      DoBurst(inst, x, z, Math.max(1, inst._rad - 1.5), inst._rad - 0.25);
    }
  }

  inst._track1 = inst._track2;
  inst._track2 = new Map();

  for (const v of TheSim.FindEntities(x, 0, z, dstUnitsToWorld(inst._rad), undefined, NOTAGS, FIRE_TARGET_ONEOF_TAGS)) {
    if (v.isValid() && !(v.components.health !== undefined && v.components.health.IsDead())) {
      const at = v.getPosition();
      let iced = false;
      for (const ice of TheSim.FindEntities<DeerFxInstance>(
        at.x,
        0,
        at.z,
        dstUnitsToWorld(ICE_CIRCLE_RADIUS),
        FIND_DEER_ICE_CIRCLE_TAG,
      )) {
        if (!ice.killed) {
          iced = true;
          break;
        }
      }
      if (!iced) {
        const { freezable, burnable } = v.components;
        if (freezable !== undefined) {
          if (freezable.IsFrozen()) {
            freezable.Unfreeze();
          } else if (freezable.coldness.value > 0) {
            freezable.AddColdness(-0.1);
          }
        }
        if (burnable !== undefined && v.components.fueled === undefined && v.components.health !== undefined) {
          if (v.hasTag('deergemresistance')) {
            if (v.hasTag('deer')) {
              (v as DeerInstance).shouldavoidmagic = true;
            }
          } else if (!burnable.IsBurning()) {
            const track = (inst._track1.get(v) ?? 0) + 1;
            inst._track2.set(v, track);
            if (track > DEER_FIRE_IGNITE_FRAMES) {
              burnable.Ignite(true, inst);
            }
          } else {
            inst._track2.set(v, DEER_FIRE_IGNITE_FRAMES);
            burnable.ExtendBurning();
          }
        }

        const ent_temp = GetEntityTemperature(v);
        if (ent_temp !== undefined && DEER_FIRE_TEMPERATURE > ent_temp) {
          SetEntityTemperature(v, DEER_FIRE_TEMPERATURE);
        }
      }
    }
  }
};

// Lua 317-322
const OnInitFireCircle: Lua.OnInitFireCircle = inst => {
  const { x, z } = inst.getPosition();
  inst._rad = 0.25;
  inst.task = inst.DoPeriodicTask(0, inst => OnUpdateFireCircle(inst, x, z));
  OnUpdateFireCircle(inst, x, z);
};

// Lua 324-326
const deer_fire_circle_common_postinit: Lua.deer_fire_circle_common_postinit = inst => {
  inst.addTag('deer_fire_circle');
};

// Lua 328-336
const deer_fire_circle_master_postinit: Lua.deer_fire_circle_master_postinit = inst => {
  inst.task = inst.DoTaskInTime(0, OnInitFireCircle);

  const propagator = addComponent(inst, 'propagator', Propagator, 'default');
  propagator.damages = true;
  propagator.propagaterange = 0.25;
  propagator.damagerange = 0.25;
  propagator.StartSpreading();
};

// Lua 338-340
const OnKillFireCircle: Lua.OnKillFireCircle = inst => {
  inst.SoundEmitter!.KillSound('loop');
};

// Lua 342-346
const deer_fire_circle_onkillfx: Lua.deer_fire_circle_onkillfx = inst => {
  inst.components.propagator!.StopSpreading();
  inst.removeTag('deer_fire_circle');
  inst.ListenForEvent('animover', OnKillFireCircle);
};

// Lua 350-352
const deer_charge_common_postinit: Lua.deer_charge_common_postinit = inst => {
  inst.SoundEmitter!.SetParameter('loop', 'intensity', 1);
};

// Lua 354-361
const deer_charge_master_postinit: Lua.deer_charge_master_postinit = (inst, init) => {
  if (!init) {
    inst.DoTaskInTime(0, inst => deer_charge_master_postinit(inst, true));
  } else if (!inst.killed) {
    inst.SoundEmitter!.PlaySound('dontstarve/wilson/use_gemstaff');
    inst.SoundEmitter!.PlaySound('dontstarve/common/together/moonbase/beam_stop_fail');
  }
};

// Lua 363-368
const deer_charge_onkillfx: Lua.deer_charge_onkillfx = (inst, anim) => {
  inst.SoundEmitter!.KillSound('loop');
  if (anim !== undefined) {
    inst.SoundEmitter!.PlaySound('dontstarve/common/together/moonbase/beam_stop');
  }
};

/** What MakeFX is given beside what the schema has recorded of each effect. */
interface DeerFxData {
  readonly oneshot?: boolean;
  readonly fxprefabs?: readonly DeerFxId[];
  readonly burstprefab?: DeerFxId;
  readonly common_postinit?: (inst: DeerFxInstance) => void;
  readonly master_postinit?: (inst: DeerFxInstance, init: boolean | undefined) => void;
  readonly onkillfx?: OnKillFX;
}

const CHARGE: DeerFxData = {
  common_postinit: deer_charge_common_postinit,
  master_postinit: deer_charge_master_postinit,
  onkillfx: deer_charge_onkillfx,
};

// Lua 499-552
const EFFECTS: Readonly<Record<DeerFxId, DeerFxData>> = {
  deer_ice_circle: {
    fxprefabs: ['deer_ice_fx', 'deer_ice_flakes'],
    burstprefab: 'deer_ice_burst',
    common_postinit: deer_ice_circle_common_postinit,
    master_postinit: deer_ice_circle_master_postinit,
    onkillfx: deer_ice_circle_onkillfx,
  },
  deer_ice_fx: { onkillfx: deer_ice_fx_onkillfx },
  deer_ice_burst: { oneshot: true },
  deer_ice_flakes: {},
  deer_ice_charge: CHARGE,
  deer_fire_circle: {
    fxprefabs: ['deer_fire_flakes'],
    burstprefab: 'deer_fire_burst',
    common_postinit: deer_fire_circle_common_postinit,
    master_postinit: deer_fire_circle_master_postinit,
    onkillfx: deer_fire_circle_onkillfx,
  },
  deer_fire_burst: { oneshot: true },
  deer_fire_flakes: {},
  deer_fire_charge: CHARGE,
};

// Lua 388-494. SetBank / SetBuild are the definition's assets.
function fn(name: DeerFxId, data: DeerFxData): DeerFxInstance {
  const config = EFFECT_CONFIGS[name];
  const inst = new DeerFxInstance(name, new SpriteState({ name: config.clip, billboard: !config.ground }));
  const playback = new AnimPlayback(new Map(Object.entries(config.seconds)), event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 393-395
  if (config.sound !== null) {
    inst.AddSoundEmitter();
  }

  // Lua 400-402
  inst.AnimState.PlayAnimation(config.clip);
  inst.sprite.setLightOverride(config.lightOverride);

  // Lua 404-406
  if (config.bloom) {
    inst.AnimState.SetBloomEffectHandle();
    inst.sprite.setAnimState(inst.AnimState.json);
  }

  // Lua 402, 408-412: LAYER_BACKGROUND, sort order 3.
  if (config.ground) {
    inst.sprite.setGround(0);
    inst.sprite.setMeshOrder(-0.5);
  } else {
    inst.sprite.setDepthOffset(true);
  }

  // Lua 414-416
  if (config.sound !== null) {
    inst.SoundEmitter!.PlaySound(config.sound satisfies SoundEventPath, 'loop');
  }

  // Lua 418-448
  if (config.light !== null) {
    inst._fadeframes = config.light.frames;
    inst._fadeintensity = config.light.intensity;
    inst._faderadius = config.light.radius;
    inst._fadefalloff = config.light.falloff;
    inst._fadeinspeed = config.light.inspeed;
    inst._fadeoutspeed = config.light.outspeed;
    inst.lightcolour = config.light.colour;
    inst._fade = 0;
    inst._fadetask = inst.DoPeriodicTask(FRAMES, OnUpdateFade);
  }

  // Lua 450
  inst.addTag('FX');

  // Lua 452-454
  data.common_postinit?.(inst);

  // Lua 466
  inst.persists = false;

  // Lua 472-486
  if (data.oneshot) {
    inst.killed = true;
    inst.DoTaskInTime(inst.AnimState.GetCurrentAnimationLength() + 0.25, inst => inst.remove());
  } else {
    inst.burstprefab = data.burstprefab;

    if (data.fxprefabs !== undefined) {
      inst.fxprefabs = data.fxprefabs;
      inst.TriggerFX = () => TriggerFX(inst);
    }

    if (config.looping) {
      inst.AnimState.PushAnimation('loop', true);
    }
  }

  // Lua 488-489
  inst.KillFX = anim => KillFX(inst, anim);
  inst.OnKillFX = data.onkillfx;

  // Lua 491-493
  data.master_postinit?.(inst, undefined);

  return inst;
}

const DEER_FX_IDS = Object.keys(EFFECTS) as DeerFxId[];

export function deerFxPrefabs(): Record<DeerFxId, PrefabEntityDefinition<DeerFxInstance>> {
  const MakeFX = (name: DeerFxId): PrefabEntityDefinition<DeerFxInstance> => {
    const { archive } = EFFECT_CONFIGS[name];
    return {
      fn: () => fn(name, EFFECTS[name]),
      assets: { animationArchive: archive, buildArchives: [archive], bank: name },
      targetable: false,
      // A circle's flakes and bursts are drawn from the frame it spawns them.
      loadsWithDependents: true,
      // A charge follows the antler of its parent, the deer: its own position is no place in the world to sleep by.
      alwaysActive: name === 'deer_ice_charge' || name === 'deer_fire_charge',
    };
  };
  return Object.fromEntries(DEER_FX_IDS.map(name => [name, MakeFX(name)])) as ReturnType<typeof deerFxPrefabs>;
}

/** inst.persists = false: no save holds them. What the circles spawn has no use by itself. */
export const deerFxRegistration = {
  create: deerFxPrefabs,
  families: { deerFx: definePrefabIds([], ['deer_ice_circle', 'deer_fire_circle']) },
};
