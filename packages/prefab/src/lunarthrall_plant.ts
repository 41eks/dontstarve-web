import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { prefabDisplay, SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createRenderEffect, createSignal, GetTime, readonlySignal, untrack } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { PI2 } from '../../behaviours/src/simutil';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { ColourAdder } from '../../componets/src/colouradder';
import { Combat } from '../../componets/src/combat';
import { EntityTracker } from '../../componets/src/entitytracker';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import type { Growable } from '../../componets/src/growable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { PlanarDamage } from '../../componets/src/planardamage';
import { PlanarEntity } from '../../componets/src/planarentity';
import type { Propagator } from '../../componets/src/propagator';
import { Timer } from '../../componets/src/timer';
import { LunarThrallPlantStateGraph, type LunarThrallPlantGraph } from '../../stategraphs/src/SGlunarthrall_plant';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import type { Pickable } from './components/pickable';
import { LUNARTHRALL_PLANT_CONFIG as CONFIG } from './generated/lunarthrall_plant.schema';
import type * as Lua from './generated/lunarthrall_plant.schema';
import { instLootSpawner } from './groundPrefab';
import type { LunarThrallVineEndInstance } from './lunarthrall_plant_vine';
import { createArchiveDisplay, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeCollidesWithElectricField,
  MakeLargeBurnableCharacter,
  MakeMediumFreezableCharacter,
  MakeObstaclePhysics,
} from './standardcomponents';
import { GetVisualHeight } from './visualBounds';
import type { PrefabWorldContext } from './worldContext';
import { TheWorld } from './TheWorld';
import { TheSim } from './TheSim';

/**
 * prefabs/lunarthrall_plant.lua's deadly brightshade and its back. The file's vines (Lua 524-861) are in
 * lunarthrall_plant_vine.ts.
 */
export const LUNARTHRALL_PLANT_ID = CONFIG.prefab;
export const LUNARTHRALL_PLANT_BACK_ID = CONFIG.back.prefab;

/** TheWorld as lunarthrall_plant.lua and SGlunarthrall_plant.lua reach it. */
export type LunarThrallPlantWorld = Partial<PrefabWorldContext> &
  Required<Pick<PrefabWorldContext, 'spawnGroundItem' | 'spawnPrefab' | 'fire' | 'fx'>>;

/** Lua 1-26, and frozen.zip for the swap_frozen symbol SGlunarthrall_plant.lua overrides on both parts. */
export const LUNARTHRALL_PLANT_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.archive, 'frozen.zip'],
  bank: CONFIG.bank,
};
export const LUNARTHRALL_PLANT_BACK_ART = {
  animationArchive: CONFIG.back.archive,
  buildArchives: [CONFIG.back.archive, 'frozen.zip'],
  bank: CONFIG.back.bank,
};

const { clips } = CONFIG;
type TargetSize = (typeof CONFIG.sizes)[number];
const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** What an infested plant has that infest and deinfest reach. */
export type LunarThrallTarget = PrefabInstance & {
  components: PrefabInstance['components'] & { pickable?: Pickable; growable?: Growable };
};

/** The children are attached for as long as the plant exists; the display shows them while it is active itself. */
const SHOWN = readonlySignal(createSignal(true));

/** fn's inst. */
export class LunarThrallPlantInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    health: Health;
    combat: Combat;
    planarentity: PlanarEntity;
    planardamage: PlanarDamage;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    entitytracker: EntityTracker<LunarThrallTarget>;
    colouradder: ColourAdder;
    timer: Timer;
    freezable: Freezable;
    burnable: Burnable;
    propagator: Propagator;
  };
  declare sg: LunarThrallPlantGraph;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** health.lua's ErodeAway, which starts two seconds after a death the plant is still there from. */
  erosion!: ErodeAway;
  override highlightchildren: PrefabInstance[] = [];
  targetsize: TargetSize = CONFIG.targetsize;
  flame?: PrefabInstance;
  back?: PrefabInstance;
  override_combat_fx_size?: string;
  override_combat_fx_height?: string;
  tintcolor?: number;
  vines: LunarThrallVineEndInstance[] = [];
  vinelimit: number = CONFIG.vine.limit;
  tired?: boolean;
  wake?: boolean;
  waketask?: EntityTask;
  resttask?: EntityTask;
  /** Lua 316: set by nothing but debug commands. */
  no_targeting?: boolean;

  // conventions-allow instance-method: GetTime(), read by the common states.
  getTime(): number {
    return GetTime();
  }
  // conventions-allow instance-method: math.random(), read by the common states.
  random(): number {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript:DropDeathLoot; its own OnDeath drops the loot, not a common state.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }
  // conventions-allow instance-method: inst.customPlayAnimation (Lua 445), called as inst:customPlayAnimation(anim).
  customPlayAnimation(anim: string, loop?: boolean): void {
    customPlayAnimation(this, anim, loop);
  }
  // conventions-allow instance-method: inst.customSetRandomFrame (Lua 447).
  customSetRandomFrame(): void {
    customSetRandomFrame(this);
  }
  // conventions-allow instance-method: inst.vinekilled (Lua 499), which a vine calls on its plant.
  vinekilled(vine: LunarThrallVineEndInstance): void {
    vinekilled(this, vine);
  }
  // conventions-allow instance-method: inst.vineremoved (Lua 500), which a vine calls on its plant.
  vineremoved(vine: LunarThrallVineEndInstance, killed?: boolean): void {
    vineremoved(this, vine, killed);
  }
  // conventions-allow instance-method: inst.killvines (Lua 501).
  killvines(): void {
    killvines(this);
  }
  // conventions-allow instance-method: inst.infest (Lua 504), which lunarthrall_plantspawner also calls.
  infest(target: LunarThrallTarget | undefined): void {
    infest(this, target);
  }
  // conventions-allow instance-method: inst.deinfest (Lua 505).
  deinfest(): void {
    deinfest(this);
  }
  // conventions-allow instance-method: inst.playSpawnAnimation (Lua 506), which lunarthrall_plantspawner calls.
  playSpawnAnimation(): void {
    playSpawnAnimation(this);
  }
}

const sized = (inst: LunarThrallPlantInstance, prefix: 'idle' | 'death'): string =>
  clips[`${prefix}_${inst.targetsize}`].name;

/** Lua 32-37. */
export const customPlayAnimation: Lua.customPlayAnimation = luaFunction('customPlayAnimation', (inst, anim, loop) => {
  inst.AnimState.PlayAnimation(anim, loop);
  if (inst.back) {
    inst.back.AnimState.PlayAnimation(anim, loop);
  }
});

// Not ported (Lua 39-44): customPushAnimation, which nothing calls.
// export const customPushAnimation: Lua.customPushAnimation = luaFunction('customPushAnimation', (inst, anim, loop) => {
//   inst.AnimState.PushAnimation(anim, loop);
//   if (inst.back) {
//     inst.back.AnimState.PushAnimation(anim, loop);
//   }
// });

/** Lua 46-53. */
export const customSetRandomFrame: Lua.customSetRandomFrame = luaFunction('customSetRandomFrame', inst => {
  const frame = Math.floor(Math.random() * inst.AnimState.GetCurrentAnimationNumFrames());
  inst.AnimState.SetFrame(frame);
  // Not ported (Lua 50-52): the back's frame. fn calls this before spawnback, and nothing else calls it.
  //   if inst.back then
  //     inst.back.AnimState:SetFrame(frame)
  //   end
});

// Not ported (Lua 55-60): back_onentityreplicated, the client's part of spawnback's highlightchildren.

/** Lua 62-67. */
export const back_onremoveentity: Lua.back_onremoveentity = luaFunction('back_onremoveentity', inst => {
  const parent = inst.entityParent as LunarThrallPlantInstance | undefined;
  const at = parent?.highlightchildren.indexOf(inst) ?? -1;
  if (at >= 0) {
    parent!.highlightchildren.splice(at, 1);
  }
});

/**
 * Lua 69-97. It is constructed as the plant's child, as entity:SetParent makes it one: it takes the parent, which the
 * Lua backfn() does not, so that it sleeps and wakes with the plant.
 */
export const backfn = luaFunction(
  'backfn',
  (parent: LunarThrallPlantInstance, sprites: SpriteResources): PrefabInstance => {
    const { back } = CONFIG;
    const clip = { name: clips.idle_med.name, billboard: true };
    const inst = new PrefabInstance(LUNARTHRALL_PLANT_BACK_ID, new SpriteState(clip), undefined, parent.status);
    // Lua 78-80: the bank and build are the archive's.
    inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
    inst.AnimState.PlayAnimation(clips.idle_med.name, true);
    // Lua 82
    for (const tag of back.tags) {
      inst.addTag(tag);
    }
    // Lua 84
    inst.onRemove(() => back_onremoveentity(inst));
    // Lua 94
    inst.persists = false;
    createArchiveDisplay(
      inst,
      sprites.archive(LUNARTHRALL_PLANT_BACK_ART, { dynamicParent: true, pickable: false, colour: [1, 1, 1] }),
      LUNARTHRALL_PLANT_BACK_ID,
    );
    return inst;
  },
);

/** Lua 99-123. */
export const spawnback = luaFunction('spawnback', (inst: LunarThrallPlantInstance, sprites: SpriteResources): void => {
  // Lua 100-103. SetFinalOffset(-1) is the sort layer its display is attached with below.
  const back = backfn(inst, sprites);
  inst.back = back;
  inst.highlightchildren.push(back);

  // Lua 105-110
  back.ListenForEvent(
    'death',
    () => {
      const self = inst.components.burnable;
      if (self !== undefined && self.IsBurning() && !self.nocharring) {
        back.AnimState.SetMultColour(...CONFIG.burntColour);
      }
    },
    inst,
  );

  // Lua 112-115
  if (Math.random() < 0.5) {
    inst.AnimState.SetScale(-1, 1);
    back.AnimState.SetScale(-1, 1);
  }
  // Lua 116-119
  const color = CONFIG.tint.min + Math.random() * CONFIG.tint.variance;
  inst.tintcolor = color;
  inst.AnimState.SetMultColour(color, color, color, 1);
  back.AnimState.SetMultColour(color, color, color, 1);

  // Lua 121
  inst.AddChild(back);
  inst.sprite.attachFx(LUNARTHRALL_PLANT_BACK_ID, {
    sprite: back.sprite,
    display: prefabDisplay(back.transform.model)!,
    active: SHOWN,
    sortLayer: 0,
  });
  inst.onRemove(() => inst.sprite.detachFx(LUNARTHRALL_PLANT_BACK_ID));
  // Lua 122
  inst.components.colouradder.AttachChild(back);
});

/** Lua 125-154. */
export const infest: Lua.infest = luaFunction('infest', (inst, target) => {
  if (target) {
    // Lua 128-134
    if (target.components.pickable) {
      target.components.pickable.caninteractwith = false;
    }
    if (target.components.growable) {
      target.components.growable.Pause('lunarthrall_plant');
    }

    // Lua 136-140
    target.addTag('NOCLICK');
    inst.components.entitytracker.TrackEntity('targetplant', target);
    target.lunarthrall_plant = inst;
    const { x, z } = target.getPosition();
    inst.setPosition(x, 0, z);
    // Lua 141-149: TheWorld's anim.bin gives the box's height, without waiting for the plant's art.
    const bby = GetVisualHeight(target);
    if (bby < 2) {
      inst.targetsize = 'short';
    } else if (bby < 4) {
      inst.targetsize = 'med';
    } else {
      inst.targetsize = 'tall';
    }
    // Lua 150-151
    inst.customPlayAnimation(sized(inst, 'idle'));
    inst.AnimState.SetFrame(Math.floor(Math.random() * inst.AnimState.GetCurrentAnimationNumFrames()));
    // Lua 152
    inst.worldServices?.worldEvents?.emit('lunarthrallplant_infested', target);
  }
});

/** Lua 156-167. */
export const deinfest: Lua.deinfest = luaFunction('deinfest', inst => {
  const target = inst.components.entitytracker.GetEntity('targetplant');
  if (target) {
    if (target.components.pickable) {
      target.components.pickable.caninteractwith = true;
    }
    if (target.components.growable) {
      target.components.growable.Resume('lunarthrall_plant');
    }
    target.removeTag('NOCLICK');
  }
});

/** Lua 169-171. */
export const playSpawnAnimation: Lua.playSpawnAnimation = luaFunction('playSpawnAnimation', inst => {
  inst.sg.goToState('spawn');
});

/** Lua 173-178. */
export const OnLoadPostPass: Lua.OnLoadPostPass = luaFunction('OnLoadPostPass', inst => {
  const target = inst.components.entitytracker.GetEntity('targetplant');
  if (target) {
    inst.infest(target);
  }
});

const cancelTasks = (inst: LunarThrallPlantInstance): void => {
  inst.waketask?.Cancel();
  inst.waketask = undefined;
  inst.resttask?.Cancel();
  inst.resttask = undefined;
};

/** Lua 180-194. */
export const OnFreeze: Lua.OnFreeze = luaFunction('OnFreeze', inst => {
  cancelTasks(inst);
  if (inst.tired || inst.wake) {
    inst.wake = undefined;
    inst.tired = undefined;
    inst.vinelimit = CONFIG.vine.limit;
  }
});

/** Lua 196-217. */
export const OnDeath: Lua.OnDeath = luaFunction('OnDeath', inst => {
  inst.killvines();
  const target = inst.components.entitytracker.GetEntity('targetplant');
  if (target) {
    target.lunarthrall_plant = undefined;
  }
  cancelTasks(inst);
  inst.components.lootdropper.DropLoot(inst.getPosition());
  inst.customPlayAnimation(sized(inst, 'death'));
  inst.ListenForEvent('animover', () => {
    if (inst.AnimState.IsCurrentAnimation(sized(inst, 'death'))) {
      inst.remove();
    }
  });
});

/** Lua 219-222. */
export const OnRemove: Lua.OnRemove = luaFunction('OnRemove', inst => {
  inst.deinfest();
  inst.killvines();
});

/** Lua 224-234. */
export const vineremoved: Lua.vineremoved = luaFunction('vineremoved', (inst, vine, killed) => {
  const i = inst.vines.indexOf(vine);
  if (i >= 0) {
    inst.vines.splice(i, 1);
    if (!killed) {
      inst.vinelimit = inst.vinelimit + 1;
    }
  }
});

/** Lua 236-242. */
export const OnWakeTask: Lua.OnWakeTask = luaFunction('OnWakeTask', inst => {
  inst.waketask = undefined;
  inst.wake = undefined;
  inst.tired = undefined;
  inst.vinelimit = CONFIG.vine.limit;
  inst.sg.goToState('attack');
});

/** Lua 244-255. */
export const OnRestTask: Lua.OnRestTask = luaFunction('OnRestTask', inst => {
  inst.resttask = undefined;

  if (!inst.components.health.IsDead()) {
    inst.sg.goToState('tired_wake');

    inst.waketask?.Cancel();
    inst.waketask = inst.DoTaskInTime(CONFIG.vine.wakeTime, () => OnWakeTask(inst));
  }
});

/** Lua 257-276. */
export const vinekilled: Lua.vinekilled = luaFunction('vinekilled', (inst, vine) => {
  if (inst.vines.includes(vine)) {
    vineremoved(inst, vine, true);
    if (inst.vinelimit <= 0 && inst.vines.length <= 0) {
      if (!inst.components.health.IsDead()) {
        inst.sg.goToState('tired_pre');
      }
      inst.waketask?.Cancel();
      inst.waketask = undefined;
      inst.resttask?.Cancel();
      const { base, variance } = CONFIG.vine.restTime;
      inst.resttask = inst.DoTaskInTime(base + Math.random() * variance, () => OnRestTask(inst));
    }
  }
});

/** Lua 278-284. A killed vine leaves inst.vines while the loop runs, which skips the next one as ipairs does. */
export const killvines: Lua.killvines = luaFunction('killvines', inst => {
  for (const localvine of inst.vines) {
    if (localvine.isValid()) {
      localvine.components.health.Kill();
    }
  }
});

/** Lua 286-300. */
export const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst, data) => {
  const attacker = data.attacker as PrefabInstance | undefined;
  if (attacker) {
    const { combat, timer } = inst.components;
    const components = attacker.components as { complexprojectile?: object; projectile?: object };
    if (
      (!combat.target || (combat.target !== attacker && !timer.TimerExists('targetswitched'))) &&
      !components.complexprojectile &&
      !components.projectile
    ) {
      timer.StopTimer('targetswitched');
      timer.StartTimer('targetswitched', CONFIG.combat.targetSwitchTime);
      combat.SetTarget(attacker);
    }
  }
});

/** Lua 302-309: freezable:SetRedirectFn's, which hands a vine's coldness to its plant. */
export const vine_addcoldness = luaFunction(
  'vine_addcoldness',
  (vine: LunarThrallVineEndInstance, ...args: Parameters<Freezable['AddColdness']>): boolean => {
    const inst = vine.parentplant;
    if (inst !== undefined && inst.isValid()) {
      inst.components.freezable.AddColdness(...args);
      return true;
    }
    return false;
  },
) satisfies (
  vine: LunarThrallVineEndInstance,
  ...args: Parameters<Freezable['AddColdness']>
) => ReturnType<Lua.vine_addcoldness>;

/** Lua 314-378. */
export const Retarget: Lua.Retarget = luaFunction('Retarget', inst => {
  const { range, retargetTags, crowd } = CONFIG.combat;
  // Lua 316
  if (!inst.no_targeting) {
    // Lua 317-344: FindEntity passes over what is hidden.
    const { x, y, z } = inst.getPosition();
    const target = TheSim.FindEntities(x, y, z, dstUnitsToWorld(range), retargetTags.must, retargetTags.cant).find(
      guy => {
        if (guy === inst || !guy.IsVisible() || inst.tired) {
          return false;
        }
        let total = 0;
        const { x, y, z } = inst.getPosition();
        for (const plant of TheSim.FindEntities(x, y, z, dstUnitsToWorld(crowd.radius), crowd.must)) {
          if (plant !== inst && plant.components.combat?.target === guy) {
            total = total + 1;
          }
        }
        return total < crowd.count && inst.components.combat.CanTarget(guy);
      },
    );

    // Lua 346-347
    if (inst.vinelimit > 0) {
      if (target && !inst.components.freezable.IsFrozen()) {
        // Lua 349-354
        const theta = Math.random() * PI2;
        const radius = dstUnitsToWorld(CONFIG.vine.moveDist);
        const offset = new Vector3(radius * Math.cos(theta), 0, -radius * Math.sin(theta));
        const pos = offset.add(inst.getPosition());

        // Lua 356
        if (TheWorld.Map.IsVisualGroundAtPoint(pos.x, pos.y, pos.z)) {
          // Lua 358-359
          const vine = inst.worldServices!.spawnPrefab!(CONFIG.vine.prefab, pos) as LunarThrallVineEndInstance;
          // Lua 360-362
          vine.setRotation(inst.GetAngleToPoint(pos));
          vine.components.freezable.SetRedirectFn((_, ...args) => vine_addcoldness(vine, ...args));
          vine.sg.removeStateTag('nub');
          // Lua 363-366
          if (inst.tintcolor) {
            vine.AnimState.SetMultColour(inst.tintcolor, inst.tintcolor, inst.tintcolor, 1);
            vine.tintcolor = inst.tintcolor;
          }

          // Lua 368
          inst.components.colouradder.AttachChild(vine);

          // Lua 370-373
          vine.parentplant = inst;
          inst.vines.push(vine);
          inst.vinelimit = inst.vinelimit - 1;
          inst.DoTaskInTime(0, () => vine.ChooseAction());

          return target;
        }
      }
    }
  }
  return undefined;
});

/** Lua 380-388. */
export const keeptargetfn: Lua.keeptargetfn = luaFunction('keeptargetfn', (inst, target) => {
  const range = dstUnitsToWorld(CONFIG.combat.giveUpRange);
  return (
    target !== undefined &&
    (target as PrefabInstance).GetDistanceSqToInst(inst) < range * range &&
    target.components.combat !== undefined &&
    target.components.health !== undefined &&
    !target.components.health.IsDead()
    // Not ported (Lua 386-387): the plant has no follower.
    //   and not (inst.components.follower ~= nil and
    //     (inst.components.follower:GetLeader() == target or inst.components.follower:IsLeaderSame(target)))
  );
});

/** Lua 390-413. It takes the plant it is parented to, whose life and sleep it shares. */
export const CreateFlame = luaFunction(
  'CreateFlame',
  (parent: LunarThrallPlantInstance, sprites: SpriteResources): PrefabInstance => {
    const { flame } = CONFIG;
    const clip = { name: flame.clip, billboard: true };
    const inst = new PrefabInstance('', new SpriteState(clip), undefined, parent.status);
    // Lua 393-398
    inst.addTag('FX');
    inst.persists = false;
    // Lua 400-402
    inst.AddFollower();
    // Lua 404-406: the bank and build are the archive's.
    inst.AnimState.PlayAnimation(flame.clip, flame.loop);
    // Lua 407-409. math.random(frames) - 1; only its art has frames, as nothing waits on its clip.
    inst.AnimState.SetMultColour(...flame.colour);
    inst.sprite.setLightOverride(flame.lightOverride);
    inst.sprite.setFrameAt(Math.random());
    // Not ported (Lua 410): SetBloomEffectHandle("shaders/anim.ksh"); there is no bloom pass.
    createArchiveDisplay(
      inst,
      sprites.archive(
        { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
        { dynamicParent: true, pickable: false, colour: [1, 1, 1], opacity: 1 },
      ),
    );
    return inst;
  },
);

/** Lua 415-521: fn on the master sim, in its order. */
export const fn = luaFunction(
  'fn',
  (world: LunarThrallPlantWorld, sprites: SpriteResources): LunarThrallPlantInstance => {
    // Lua 416-422
    const inst = new LunarThrallPlantInstance(
      LUNARTHRALL_PLANT_ID,
      new SpriteState({ name: CONFIG.initialClip, billboard: true }),
    );
    inst.BindWorld(world);
    inst.AddSoundEmitter();

    // Lua 424-426: MakeObstaclePhysics(inst, .8) and MakeCollidesWithElectricField(inst)
    MakeObstaclePhysics(inst, CONFIG.physics.radius, CONFIG.physics.height);
    MakeCollidesWithElectricField(inst);
    inst.physicsRadiusOverride = CONFIG.physics.radiusOverride;

    // Lua 428-429: the icon is the definition's.
    inst.minimap.SetPriority(CONFIG.minimap.priority);

    // Lua 431-434: the bank and build are the definition's.
    inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
    inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
    inst.AnimState.BindPlayback(inst.animstate);
    inst.onRemove(() => inst.animstate.dispose());
    inst.AnimState.PlayAnimation(CONFIG.initialClip, CONFIG.loop);
    inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);
    // Not ported (Lua 435-437): the scrapbook's fields.

    // Lua 444-450
    inst.addTag('plant');
    inst.addTag('lunar_aligned');
    inst.addTag('hostile');
    inst.addTag('lunarthrall_plant');
    inst.addTag('retaliates');
    inst.addTag('NPCcanaggro');
    inst.addTag('gestaltmutant');
    inst.addTag('plantcreature');
    inst.addTag('soulless');

    // Lua 458-462
    inst.flame = CreateFlame(inst, sprites);
    inst.AddChild(inst.flame);
    const { symbol, followFrame } = CONFIG.flame;
    inst.flame.Follower!.FollowSymbol(inst, symbol, undefined, undefined, undefined, followFrame);

    // Lua 468-469
    inst.override_combat_fx_size = CONFIG.combatFx.size;
    inst.override_combat_fx_height = CONFIG.combatFx.height;

    // Lua 471
    inst.customSetRandomFrame();

    // Lua 473-474
    addComponent(inst, 'health', Health);
    inst.components.health.SetMaxHealth(CONFIG.health);

    // Lua 476-479
    addComponent(inst, 'combat', Combat);
    inst.components.combat.SetRetargetFunction(CONFIG.combat.retargetPeriod, () => Retarget(inst));
    inst.components.combat.SetKeepTargetFunction((_, target) => keeptargetfn(inst, target!));
    inst.components.combat.SetDefaultDamage(CONFIG.combat.damage);

    // Lua 481-483
    addComponent(inst, 'planarentity', PlanarEntity);
    addComponent(inst, 'planardamage', PlanarDamage);
    inst.components.planardamage.SetBaseDamage(CONFIG.planarDamage);

    // Lua 485-486
    addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst));
    inst.components.lootdropper.SetLoot([...CONFIG.loot]);

    // Lua 488-492
    addComponent(inst, 'inspectable', Inspectable);
    addComponent(inst, 'entitytracker', EntityTracker<LunarThrallTarget>);
    addComponent(inst, 'colouradder', ColourAdder);
    addComponent(inst, 'timer', Timer);

    // Lua 494-497
    inst.ListenForEvent('death', () => OnDeath(inst));
    inst.ListenForEvent('freeze', () => OnFreeze(inst));
    inst.ListenForEvent('onremove', () => OnRemove(inst));
    inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));

    // Lua 499-503: the vines' fields and methods are the class's.

    // Lua 505-508
    inst.OnLoadPostPass = OnLoadPostPass;

    // Lua 510-515
    MakeMediumFreezableCharacter(inst);
    inst.components.freezable.SetResistance(CONFIG.freezable.resistance);
    MakeLargeBurnableCharacter(inst, CONFIG.burnable.symbol);
    inst.components.burnable.SetBurnTime(CONFIG.burnable.burnTime);
    inst.components.health.fire_damage_scale = CONFIG.fireDamageScale;

    // Lua 517-518
    inst.SetStateGraph(entity => LunarThrallPlantStateGraph(entity));
    inst.sg.mem.burn_on_electrocute = CONFIG.burnOnElectrocute;

    // Lua 520
    spawnback(inst, sprites);

    BindLifecycle(inst);
    return inst;
  },
);

/** The engine's part: health.lua's fade of what is dead, and the clip clock, which stops while the entity sleeps. */
function BindLifecycle(inst: LunarThrallPlantInstance): void {
  // health.lua SetVal (Lua 599-602): ErodeAway in two seconds. The death clip ends, and removes the plant, soon after.
  inst.erosion = new ErodeAway(
    amount => {
      inst.sprite.setErosion(amount);
    },
    () => inst.remove(),
    FRAMES,
  );
  inst.components.health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });
  inst.onRemove(() => inst.erosion.dispose());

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
}

/** Prefab("lunarthrall_plant", fn, assets, prefabs), Lua 831. */
export function lunarThrallPlantPrefabs(
  world: LunarThrallPlantWorld,
): Record<typeof LUNARTHRALL_PLANT_ID, PrefabEntityDefinition<LunarThrallPlantInstance>> {
  return {
    [LUNARTHRALL_PLANT_ID]: {
      fn: (_position, sprites) => fn(world, sprites),
      assets: LUNARTHRALL_PLANT_ART,
      // spawnback's tint.
      assetOptions: { colour: [1, 1, 1] },
      minimapIcon: CONFIG.minimap.icon,
      physics: { declared: true },
    },
  };
}

export const lunarThrallPlantRegistration = {
  create: lunarThrallPlantPrefabs,
  families: { lunarThrallPlants: definePrefabIds([LUNARTHRALL_PLANT_ID], true) },
};
