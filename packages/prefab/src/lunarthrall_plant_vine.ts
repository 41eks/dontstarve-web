import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { SpriteResources } from '../../display/src/spriteResources';
import { DEGREES } from '../../behaviours/src/simutil';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { ColourAdder } from '../../componets/src/colouradder';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { luaFunction } from '../../componets/src/luaTrace';
import { PlanarDamage } from '../../componets/src/planardamage';
import { PlanarEntity } from '../../componets/src/planarentity';
import type { Propagator } from '../../componets/src/propagator';
import { Timer } from '../../componets/src/timer';
import { LunarThrallVineStateGraph, type LunarThrallVineGraph } from '../../stategraphs/src/SGlunarthrall_plant_vine';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { LUNARTHRALL_PLANT_VINE_END_CONFIG as CONFIG } from './generated/lunarthrall_plant_vine_end.schema';
import type * as Lua from './generated/lunarthrall_plant_vine_end.schema';
import type { LunarThrallPlantInstance } from './lunarthrall_plant';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { MakeMediumBurnableCharacter, MakeMediumFreezableCharacter } from './standardcomponents';
import type { PrefabWorldContext } from './worldContext';

/**
 * prefabs/lunarthrall_plant.lua's vines: the end a deadly brightshade fights with (vineendfn) and the nubs it leaves on
 * its way (vinefn).
 */
export const LUNARTHRALL_PLANT_VINE_END_ID = CONFIG.prefab;
export const LUNARTHRALL_PLANT_VINE_ID = CONFIG.nub.prefab;

/** TheWorld as the vines and SGlunarthrall_plant_vine.lua reach it. */
export type LunarThrallVineWorld = Partial<PrefabWorldContext> &
  Required<Pick<PrefabWorldContext, 'spawnPrefab' | 'groundMap' | 'fire' | 'fx'>>;

/** Lua 10-14, and frozen.zip for the swap_frozen symbol the stategraph overrides. */
export const LUNARTHRALL_PLANT_VINE_ART = {
  animationArchive: CONFIG.archive,
  extraAnimationArchives: [CONFIG.weak.archive],
  buildArchives: [CONFIG.archive, 'frozen.zip'],
  bank: CONFIG.bank,
};

/** Each bank's clip lengths, and the frame rates which are its frames over its seconds: the banks time them differently. */
const timings = ({
  clips,
  clipSeconds,
}: {
  clips: Readonly<Record<string, { readonly name: string; readonly frames: number }>>;
  clipSeconds: Readonly<Record<string, number>>;
}) => ({
  lengths: new Map(Object.entries(clipSeconds)),
  frameRates: new Map(Object.values(clips).map(clip => [clip.name, clip.frames / clipSeconds[clip.name]])),
});
const THIN = timings(CONFIG);
const WEAK = timings(CONFIG.weak);

/** vinefn's inst, and what vineendfn's shares with it. */
export class LunarThrallVineInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    colouradder: ColourAdder;
    freezable: Freezable;
    burnable: Burnable;
    propagator: Propagator;
    health?: Health;
    combat?: Combat;
    planarentity?: PlanarEntity;
  };
  declare sg: LunarThrallVineGraph;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** health.lua's fade of what is dead, and the ErodeAway of removetail. */
  erosion!: ErodeAway;
  errodetask?: EntityTask;
  tintcolor?: number;
  override_combat_fx_height?: string;
  /** SetPrefabNameOverride. */
  nameoverride?: string;
  /** The vine end a nub belongs to. */
  headplant?: LunarThrallVineEndInstance;
  /** Only a vine end has these, which the shared stategraph asks either for. */
  tails?: LunarThrallVineInstance[];
  parentplant?: LunarThrallPlantInstance;
  /** inst.GUID of the weak nub a blow came through: the nub itself. */
  indirectdamage?: LunarThrallVineInstance;
  ChooseAction?(): void;
  setweakstate?(weak: boolean): void;

  // conventions-allow instance-method: Transform:SetRotation draws the heading with the six facings of SetSixFaced.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }

  // conventions-allow instance-method: inst.makeweak (Lua 620), which the stategraph calls on a nub.
  makeweak(headplant?: LunarThrallVineEndInstance): void {
    makeweak(this, headplant);
  }

  // conventions-allow instance-method: GetTime(), which the common states read on inst.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), which the common states call on inst.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; neither vine has a lootdropper.
  DropDeathLoot(): void {}

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }
}

/** vineendfn's inst. */
export class LunarThrallVineEndInstance extends LunarThrallVineInstance {
  declare readonly components: LunarThrallVineInstance['components'] & {
    health: Health;
    combat: Combat;
    planarentity: PlanarEntity;
    planardamage: PlanarDamage;
    timer: Timer;
    inspectable: Inspectable;
  };
  // Lua 816-817
  override tails: LunarThrallVineInstance[] = [];
  mode: 'attack' | 'avoid' | 'return' | 'retreat' = 'attack';
  target?: CombatInst;

  // conventions-allow instance-method: inst.ChooseAction (Lua 818), which its plant and the stategraph call.
  override ChooseAction(): void {
    ChooseAction(this);
  }

  // conventions-allow instance-method: inst.setweakstate (Lua 820), which the stategraph calls.
  override setweakstate(weak: boolean): void {
    setweakstate(this, weak);
  }
}

/** Lua 524-531. */
export const OnWeakVineAttacked: Lua.OnWeakVineAttacked = luaFunction('OnWeakVineAttacked', inst => {
  if (inst.headplant !== undefined && inst.headplant.isValid()) {
    const parent = inst.headplant.parentplant;
    if (parent !== undefined && parent.isValid() && parent.components.freezable.IsFrozen()) {
      parent.components.freezable.Unfreeze();
    }
  }
});

/** Lua 533-573. */
export const makeweak: Lua.makeweak = luaFunction('makeweak', (inst, headplant) => {
  // Lua 534-545: its blows are the head's to take.
  const health = addComponent(inst, 'health', Health);
  health.SetMaxHealth(CONFIG.health);
  health.redirect = (_target, amount, overtime, cause, ignore_invincible, afflicter, ignore_absorb) => {
    if (inst.headplant && inst.headplant.isValid()) {
      inst.headplant.indirectdamage = inst;
      const result = inst.headplant.components.health.DoDelta(
        amount,
        overtime,
        cause,
        ignore_invincible,
        afflicter,
        ignore_absorb,
      );
      if (!inst.headplant.components.health.IsDead()) {
        inst.headplant.indirectdamage = undefined;
      }
      return result;
    }
    return undefined;
  };
  // Lua 546-547
  const combat = addComponent(inst, 'combat', Combat);
  addComponent(inst, 'planarentity', PlanarEntity);

  // Lua 549
  inst.ListenForEvent('attacked', () => OnWeakVineAttacked(inst));

  // Lua 551-562
  if (headplant !== undefined) {
    const target = headplant.components.combat.target;
    if (target !== undefined) {
      combat.SetTarget(target);
    }
    inst.ListenForEvent('newcombattarget', (_, data) => combat.SetTarget(data.target), headplant);
    inst.ListenForEvent('droppedtarget', () => combat.DropTarget(), headplant);
  }

  // Lua 564-566
  inst.addTag('weakvine');
  inst.AnimState.SetBank(CONFIG.weak.bank);
  inst.AnimState.SetBuild(CONFIG.weak.archive);

  // Lua 568-572
  inst.removeTag('fx');
  inst.removeTag('NOCLICK');
  inst.addTag('hostile');
  inst.addTag('lunarthrall_plant_segment');
  inst.addTag('lunar_aligned');
});

/** Lua 575-579. */
export const vine_onremoveentity: Lua.vine_onremoveentity = luaFunction('vine_onremoveentity', inst => {
  if (inst.headplant !== undefined) {
    const i = inst.headplant.tails.indexOf(inst);
    if (i >= 0) {
      inst.headplant.tails.splice(i, 1);
    }
  }
});

/** What Lua 582-595 and 769-789 do alike: the engine components, the look, and the clip clock with its fade. */
function MakeVine<Inst extends LunarThrallVineInstance>(
  inst: Inst,
  world: LunarThrallVineWorld,
  sprites: SpriteResources,
): Inst {
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  const bankTimings = (bank: string) => (bank === CONFIG.weak.bank ? WEAK : THIN);
  inst.animstate = new AnimPlayback(THIN.lengths, name => inst.PushEvent(name), THIN.frameRates);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate, bankTimings);
  inst.AnimState.DeclareAnimationAssets([CONFIG.archive, CONFIG.weak.archive], sprites.archives);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.archive);
  inst.AnimState.PlayAnimation(CONFIG.initialClip, CONFIG.loop);
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);
  inst.AnimState.SetScale(CONFIG.scale, CONFIG.scale, CONFIG.scale);
  inst.override_combat_fx_height = CONFIG.combatFxHeight;

  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
  );
  inst.onRemove(() => inst.erosion.dispose());

  // The engine pauses the AnimState of a sleeping entity.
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

/** Lua 613-616 and 851-854. */
function MakeCharacter(inst: LunarThrallVineInstance): void {
  MakeMediumFreezableCharacter(inst);
  inst.components.freezable.SetResistance(CONFIG.freezable.resistance);
  MakeMediumBurnableCharacter(inst);
  inst.components.burnable.SetBurnTime(CONFIG.burnable.burnTime);
}

/** Lua 581-628. */
export const vinefn = luaFunction(
  'vinefn',
  (world: LunarThrallVineWorld, sprites: SpriteResources): LunarThrallVineInstance => {
    const inst = MakeVine(
      new LunarThrallVineInstance(
        LUNARTHRALL_PLANT_VINE_ID,
        new SpriteState({ name: CONFIG.initialClip, billboard: true }),
      ),
      world,
      sprites,
    );

    // Lua 597-599
    inst.addTag('fx');
    inst.addTag('NOCLICK');
    inst.addTag('soulless');
    inst.addTag('plantcreature');

    // Lua 601
    inst.nameoverride = CONFIG.nub.nameOverride;

    // Lua 611
    addComponent(inst, 'colouradder', ColourAdder);

    // Lua 613-616
    MakeCharacter(inst);

    // Lua 619-620: makeweak is the class's.
    inst.persists = false;

    // Lua 622-623
    inst.SetStateGraph(entity => LunarThrallVineStateGraph(entity));
    inst.sg.mem.burn_on_electrocute = CONFIG.burnOnElectrocute;

    // Lua 625
    inst.onRemove(() => vine_onremoveentity(inst));

    return inst;
  },
);

/** Lua 675-684 and 707-716: whether a nub is nearer to `newpos` than the vine, which then goes back to it. */
const nubIsNearer = (inst: LunarThrallVineEndInstance, newpos: Vector3): boolean => {
  const dist = inst.GetDistanceSqToPoint(newpos);
  return inst.tails.some(nub => nub.GetDistanceSqToPoint(newpos) < dist);
};

/** Lua 630-734. */
export const ChooseAction: Lua.ChooseAction = luaFunction('ChooseAction', inst => {
  inst.target = inst.parentplant?.components.combat.target;
  if (inst.target) {
    inst.components.combat.SetTarget(inst.target);
  }

  if (inst.mode === 'retreat') {
    // just keep going
  } else if (
    !inst.target ||
    !(inst.target as PrefabInstance).isValid() ||
    !inst.target.components.health ||
    inst.target.components.health.IsDead()
  ) {
    inst.target = undefined;
    inst.mode = 'return';
  } else if (inst.mode !== 'avoid') {
    inst.mode = 'attack';
  }

  if (inst.target && inst.mode === 'attack') {
    const target = inst.target as PrefabInstance;
    const dist = inst.GetDistanceSqToInst(target);
    const initiate = dstUnitsToWorld(CONFIG.combat.initiateRange);
    if (dist < initiate * initiate) {
      if (!inst.components.timer.TimerExists('attack_cooldown')) {
        inst.PushEvent('doattack', {});
      }
    } else {
      const theta = inst.GetAngleToPoint(target.getPosition()) * DEGREES;
      const radius = Math.sqrt(dist) - dstUnitsToWorld(CONFIG.combat.closeDist);
      const ITERATIONS = 5;
      const offset = new Vector3(radius * Math.cos(theta), 0, -radius * Math.sin(theta));

      const at = inst.getPosition().clone();
      let onwater = false;
      for (let i = 1; i <= ITERATIONS; i++) {
        const testpos = at.clone().addScaledVector(offset, i / ITERATIONS);
        if (!inst.worldServices!.groundMap!.isVisualGroundAtPoint(testpos)) {
          onwater = true;
          break;
        }
      }

      const newpos = at.add(offset);
      if (nubIsNearer(inst, newpos) && !onwater) {
        inst.PushEvent('moveback');
      } else if (inst.tails.length < CONFIG.nub.limit && !onwater) {
        inst.PushEvent('moveforward', { newpos });
      } else {
        inst.PushEvent('emerge');
      }
    }
  } else if (inst.mode === 'avoid') {
    // move away from target and wait.
    const pos = inst.getPosition().clone();
    const theta = inst.GetAngleToPoint(pos) * DEGREES - Math.PI;
    const radius = 4 * dstUnitsToWorld(CONFIG.moveDist);
    const newpos = pos.add(new Vector3(radius * Math.cos(theta), 0, -radius * Math.sin(theta)));
    if (nubIsNearer(inst, newpos)) {
      inst.PushEvent('moveback');
    } else if (inst.tails.length < CONFIG.nub.limit) {
      inst.PushEvent('moveforward', { newpos });
    } else {
      inst.PushEvent('emerge');
    }
  } else if (inst.mode === 'return' || inst.mode === 'retreat') {
    inst.PushEvent('moveback');
  }
});

/** Lua 736-754. */
export const removetail: Lua.removetail = luaFunction('removetail', inst => {
  let time = 0;
  for (let i = inst.tails.length - 1; i >= 0; i--) {
    time = time + 0.1;
    const tail = inst.tails[i];
    if (!tail.errodetask) {
      if (tail.hasTag('weakvine') && inst.indirectdamage === tail) {
        tail.sg.goToState('death');
      }
      if (tail.components.combat !== undefined) {
        tail.addTag('NOCLICK');
        tail.addTag('notarget');
      }
      tail.errodetask = tail.DoTaskInTime(time, () => tail.erosion.start());
    }
  }
});

/** Lua 756-766. */
export const setweakstate: Lua.setweakstate = luaFunction('setweakstate', (inst, weak) => {
  if (weak) {
    inst.addTag('weakvine');
    inst.AnimState.SetBank(CONFIG.weak.bank);
    inst.AnimState.SetBuild(CONFIG.weak.archive);
  } else {
    inst.removeTag('weakvine');
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.archive);
  }
});

/** Lua 768-861. */
export const vineendfn = luaFunction(
  'vineendfn',
  (world: LunarThrallVineWorld, sprites: SpriteResources): LunarThrallVineEndInstance => {
    const inst = MakeVine(
      new LunarThrallVineEndInstance(
        LUNARTHRALL_PLANT_VINE_END_ID,
        new SpriteState({ name: CONFIG.initialClip, billboard: true }),
      ),
      world,
      sprites,
    );

    // Lua 776-781
    inst.addTag('plant');
    inst.addTag('lunar_aligned');
    inst.addTag('lunarthrall_plant_end');
    inst.addTag('hostile');
    inst.addTag('soulless');
    inst.addTag('NPCcanaggro');
    inst.addTag('plantcreature');

    // Not ported (Lua 791-792): customPlayAnimation and customPushAnimation, which nothing calls on a vine.

    // Lua 802-803
    addComponent(inst, 'health', Health);
    inst.components.health.SetMaxHealth(CONFIG.health);
    // health.lua SetVal: what is dead erodes away after two seconds.
    inst.components.health.SetDeathFade(() => {
      inst.persists = false;
      inst.addTag('NOCLICK');
      inst.erosion.start(2);
    });

    // Lua 805-806
    addComponent(inst, 'combat', Combat);
    inst.components.combat.SetDefaultDamage(CONFIG.combat.damage);

    // Lua 808-810
    addComponent(inst, 'planarentity', PlanarEntity);
    addComponent(inst, 'planardamage', PlanarDamage);
    inst.components.planardamage.SetBaseDamage(CONFIG.planarDamage);

    // Lua 812-813
    addComponent(inst, 'colouradder', ColourAdder);
    addComponent(inst, 'timer', Timer);

    // Lua 815-820: tails, mode, ChooseAction and setweakstate are the class's.
    addComponent(inst, 'inspectable', Inspectable);
    inst.persists = false;
    // Lua 821-831
    inst.ListenForEvent('attacked', () => {
      if (inst.mode === 'attack') {
        inst.mode = 'avoid';
        inst.DoTaskInTime(Math.random() * 3 + 1, () => {
          inst.mode = 'attack';
        });
      }
      if (inst.parentplant?.isValid() && inst.parentplant.components.freezable.IsFrozen()) {
        inst.parentplant.components.freezable.Unfreeze();
      }
    });
    // Lua 832-836
    inst.ListenForEvent('timerdone', (_, data) => {
      if (data.name === 'idletimer') {
        inst.mode = 'retreat';
      }
    });
    // Lua 837-842
    inst.ListenForEvent('death', () => {
      removetail(inst);
      if (inst.parentplant && inst.parentplant.isValid()) {
        inst.parentplant.vinekilled(inst);
      }
    });
    // Lua 843-849
    inst.ListenForEvent('onremove', () => {
      removetail(inst);
      if (inst.parentplant && inst.parentplant.isValid()) {
        inst.parentplant.vineremoved(inst);
      }
    });

    // Lua 851-855
    MakeCharacter(inst);
    inst.components.health.fire_damage_scale = CONFIG.fireDamageScale;

    // Lua 857-858
    inst.SetStateGraph(entity => LunarThrallVineStateGraph(entity));
    inst.sg.mem.burn_on_electrocute = CONFIG.burnOnElectrocute;

    return inst;
  },
);

/** Prefab("lunarthrall_plant_vine", vinefn, vineassets) and Prefab("lunarthrall_plant_vine_end", vineendfn, vineassets). */
export function lunarThrallVinePrefabs(
  world: LunarThrallVineWorld,
): Record<
  typeof LUNARTHRALL_PLANT_VINE_ID | typeof LUNARTHRALL_PLANT_VINE_END_ID,
  PrefabEntityDefinition<LunarThrallVineInstance>
> {
  const look = {
    assets: LUNARTHRALL_PLANT_VINE_ART,
    // The plant's tint, SetMultColour.
    assetOptions: { colour: [1, 1, 1] as [number, number, number] },
    onSpawned: (inst: LunarThrallVineInstance) =>
      inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
  };
  return {
    [LUNARTHRALL_PLANT_VINE_ID]: { fn: (_position, sprites) => vinefn(world, sprites), ...look },
    [LUNARTHRALL_PLANT_VINE_END_ID]: { fn: (_position, sprites) => vineendfn(world, sprites), ...look },
  };
}

export const lunarThrallVineRegistration = {
  create: lunarThrallVinePrefabs,
  // inst.persists = false: the plant and c_spawn make them, and no save holds them.
  families: { lunarThrallVines: definePrefabIds([], [LUNARTHRALL_PLANT_VINE_ID, LUNARTHRALL_PLANT_VINE_END_ID]) },
};
