import * as THREE from 'three';
import { LootDropper } from '../../componets/src/lootdropper';
import { addComponent } from './components';
import { Workable } from '../../componets/src/workable';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import { SpriteState } from '@dontstarve-web/display';
import { PrefabInstance, type EntityTask } from './prefabInstance';
import { animationTiming } from './animationTimings';
import definitions from './definitions.json' with { type: 'json' };
import { buildingPlacer, buildingPrefab, SaveBuilding, type BuildingDeclaration } from './building';
import { Prototyper, type PrototyperDoer } from '../../componets/src/prototyper';
import { CreateTechTree, type TechTree } from '../../componets/src/techtree';
import { DefaultBurntStructureFn, onloadBurnt, onsaveBurnt, WORLD_SCALE } from './standardcomponents';
import type { EntityPersistData } from './saveRecord';
import { PlaySound } from './sound';
import { BurnableBinding } from './treeFire';
import type { PrefabWorldContext } from './worldContext';

const FRAMES = 1 / 30;

export type MagicPrototyperId = 'researchlab3' | 'researchlab4';

/** TUNING.MAGIC_PROTOTYPER_SPAWN_RABBIT_CHANCE and MAGIC_PROTOTYPER_MAXWELL_SPAWN_RABBIT_CHANCE. */
const MAGIC_PROTOTYPER_SPAWN_RABBIT_CHANCE = 0.1;
const MAGIC_PROTOTYPER_MAXWELL_SPAWN_RABBIT_CHANCE = 0.25;

/** A station with createmachine's activation state. */
export class MagicPrototyperInstance extends PrefabInstance {
  /** inst._activecount: activations whose doonact has not run yet. */
  _activecount = 0;
  /** inst._activetask: doneact after the use animation. */
  _activetask?: EntityTask;
}

type OnAct = (inst: MagicPrototyperInstance, doer: PrototyperDoer) => void;

function onhammered(inst: PrefabInstance): void {
  if (inst.components.burnable?.IsBurning()) {
    inst.components.burnable.Extinguish();
  }
  inst.components.lootdropper!.DropLoot();
  inst.worldServices?.fx?.collapse?.('small', inst.position, 'wood');
  inst.remove();
}

function onhit(inst: PrefabInstance): void {
  if (inst.hasTag('burnt')) {
    return;
  }
  const on = inst.components.prototyper?.on === true;
  inst.sprite.playOnce('hit');
  inst.sprite.pushAnimation(on ? 'proximity_loop' : 'idle', on);
}

/**
 * magicprototyper.lua spawnrabbits. TryLuckRoll(doer, chance, LuckFormulas.LootDropperChance) is the plain chance: this
 * project has no luck stat.
 */
function spawnrabbits(inst: MagicPrototyperInstance, doer: PrototyperDoer): void {
  const rabbitChance = doer.hasTag('magician')
    ? MAGIC_PROTOTYPER_MAXWELL_SPAWN_RABBIT_CHANCE
    : MAGIC_PROTOTYPER_SPAWN_RABBIT_CHANCE;
  if (!inst.hasTag('burnt') && Math.random() <= rabbitChance) {
    const spawnPrefab = inst.worldServices?.spawnPrefab;
    if (!spawnPrefab) {
      throw new Error(`${inst.prefab} has no world to spawn a rabbit in`);
    }
    const { x, y, z } = inst.position;
    spawnPrefab('rabbit', new THREE.Vector3(x, y, z));
  }
}

/** magicprototyper.lua doonact. */
function doonact(
  inst: MagicPrototyperInstance,
  soundprefix: 'lvl3' | 'lvl4',
  onact: OnAct | undefined,
  doer: PrototyperDoer,
) {
  onact?.(inst, doer);
  if (inst._activecount > 1) {
    inst._activecount -= 1;
  } else {
    inst._activecount = 0;
    inst.SoundEmitter!.KillSound('sound');
  }
  inst.SoundEmitter!.PlaySound(`dontstarve/common/researchmachine_${soundprefix}_ding`);
}

/** onsave/onload, with the skin the building save shape keeps beside data.burnt. */
function onsave(inst: PrefabInstance, data: EntityPersistData): void {
  SaveBuilding(inst, data);
  onsaveBurnt(inst, data);
}

function onload(inst: PrefabInstance, data: EntityPersistData): void {
  onloadBurnt(inst, data);
}

/**
 * magicprototyper.lua createmachine(level, name, soundprefix, sounddelay, techtree, mergeanims, onact). The delayed place
 * sound is not ported.
 */
function createmachine(
  level: 3 | 4,
  name: MagicPrototyperId,
  soundprefix: 'lvl3' | 'lvl4',
  techtree: Readonly<TechTree>,
  mergeanims: boolean,
  onact?: OnAct,
) {
  const declaration: BuildingDeclaration = definitions.animatedBuildings[name];

  function onturnon(inst: MagicPrototyperInstance): void {
    if (inst._activetask !== undefined || inst.hasTag('burnt')) {
      return;
    }
    const anim = inst.sprite;
    if (mergeanims) {
      // In case other animations were still in queue.
      if (anim.currentAnimation === 'proximity_loop') {
        anim.start('proximity_loop');
      } else {
        if (anim.currentAnimation === 'place') {
          anim.pushAnimation('proximity_pre');
        } else {
          anim.playOnce('proximity_pre');
        }
        anim.pushAnimation('proximity_loop', true);
      }
    } else if (anim.currentAnimation === 'proximity_loop' || anim.currentAnimation === 'place') {
      // Push again even if already playing, in case an idle was also pushed.
      anim.pushAnimation('proximity_loop', true);
    } else {
      anim.start('proximity_loop');
    }
    if (!inst.SoundEmitter!.PlayingSound('idlesound')) {
      inst.SoundEmitter!.PlaySound(`dontstarve/common/researchmachine_${soundprefix}_idle_LP`, 'idlesound');
    }
  }

  function onturnoff(inst: MagicPrototyperInstance): void {
    if (inst._activetask !== undefined || inst.hasTag('burnt')) {
      return;
    }
    if (mergeanims) {
      inst.sprite.pushAnimation('proximity_pst', false);
    }
    inst.sprite.pushAnimation('idle', false);
    inst.SoundEmitter!.KillSound('idlesound');
  }

  function doneact(inst: MagicPrototyperInstance): void {
    inst._activetask = undefined;
    if (!inst.hasTag('burnt')) {
      if (inst.components.prototyper!.on) {
        onturnon(inst);
      } else {
        onturnoff(inst);
      }
    }
  }

  function onactivate(inst: MagicPrototyperInstance, doer: PrototyperDoer): void {
    if (inst.hasTag('burnt')) {
      return;
    }
    inst.sprite.playOnce('use');
    inst.sprite.pushAnimation('idle', false);
    if (!inst.SoundEmitter!.PlayingSound('sound')) {
      inst.SoundEmitter!.PlaySound(`dontstarve/common/researchmachine_${soundprefix}_run`, 'sound');
    }
    inst._activecount += 1;
    inst.DoTaskInTime(1.5, () => doonact(inst, soundprefix, onact, doer));
    inst._activetask?.Cancel();
    // GetCurrentAnimationLength of the use clip just played, from the source anim.bin.
    const use = animationTiming(declaration.archive, 'use');
    inst._activetask = inst.DoTaskInTime(use.frames / use.frameRate + 2 * FRAMES, doneact);
  }

  function onbuilt(inst: PrefabInstance): void {
    inst.sprite.playOnce('place');
    inst.sprite.pushAnimation('idle', false);
  }

  function fn(world: PrefabWorldContext): PrefabInstance {
    const { fire, scheduler } = world;
    if (!fire || !scheduler) {
      throw new Error(`A ${name} needs the world's fire effects and scheduler`);
    }
    const inst = new MagicPrototyperInstance(name, new SpriteState({ name: 'idle', billboard: true }));
    inst.BindWorld(world);
    inst.AddSoundEmitter();
    inst.minimap.SetPriority(5);
    inst.addTag('structure');
    inst.addTag(`level${level}`);

    const prototyper = addComponent(inst, 'prototyper', Prototyper, 4 * WORLD_SCALE);
    prototyper.onturnon = onturnon;
    prototyper.onturnoff = onturnoff;
    prototyper.trees = CreateTechTree(techtree);
    prototyper.onactivate = onactivate;

    inst.ListenForEvent('onbuilt', () => onbuilt(inst));

    addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst), STRUCTURE_LOOT_RECIPES);
    const workable = addComponent(inst, 'workable', Workable);
    workable.SetWorkAction('HAMMER');
    workable.SetWorkLeft(4);
    workable.SetOnFinishCallback(onhammered);
    workable.SetOnWorkCallback(onhit);

    // MakeLargeBurnable(inst, nil, nil, true) and MakeLargePropagator.
    const burn = new BurnableBinding(
      inst,
      {
        burnTime: 30,
        fxLevel: 4,
        propagator: 'large',
        onExtinguish: () => {
          PlaySound('dontstarve/common/fireOut', inst.position);
        },
        onBurnt: () => {
          DefaultBurntStructureFn(inst);
          burn.dispose();
        },
      },
      { fire, scheduler },
    );
    inst.onRemove(() => burn.dispose());

    inst.OnSave = onsave;
    inst.OnLoad = onload;
    return inst;
  }

  return {
    placer: buildingPlacer(declaration, name),
    prefab: (world: PrefabWorldContext) => ({
      ...buildingPrefab(declaration, name, 0.4, () => fn(world)),
      minimapIcon: `${name}.png`,
    }),
  };
}

/** TUNING.PROTOTYPER_TREES.SHADOWMANIPULATOR / PRESTIHATITATOR. */
export const MAGIC_PROTOTYPERS = {
  researchlab3: createmachine(3, 'researchlab3', 'lvl3', { MAGIC: 3 }, true),
  researchlab4: createmachine(4, 'researchlab4', 'lvl4', { MAGIC: 2 }, false, spawnrabbits),
} as const;
