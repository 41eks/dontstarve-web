import { SpriteState } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Burnable } from '../../componets/src/burnable';
import { Fueled } from '../../componets/src/fueled';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { SanityAura } from '../../componets/src/sanityaura';
import { Workable } from '../../componets/src/workable';
import { buildingPlacer, buildingPrefab, MakeBuildingPersist } from './building';
import { addComponent } from './components';
import definitions from './definitions.json' with { type: 'json' };
import {
  NIGHTLIGHT_CONFIG as CONFIG,
  type CalcSanityAura as CalcSanityAuraFn,
  type onbuilt as OnBuilt,
  type onextinguish as OnExtinguish,
  type onfuelchange as OnFuelChange,
  type onhammered as OnHammered,
  type OnHaunt as OnHauntFn,
  type onhit as OnHit,
  type onignite as OnIgnite,
  type ontakefuel as OnTakeFuel,
  type onupdatefueled as OnUpdateFueled,
} from './generated/nightlight.schema';
import { PrefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { WORLD_SCALE } from './standardcomponents';
import { spawnStructureLoot, STRUCTURE_LOOT_RECIPES } from './structureLoot';
import type { PrefabWorldContext } from './worldContext';

export const NIGHT_LIGHT_ID = CONFIG.prefab;
export type NightLightId = typeof NIGHT_LIGHT_ID;
/** tuning.lua NIGHTLIGHT_FUEL_MAX. */
export const NIGHT_LIGHT_FUEL_MAX = CONFIG.fueled.maxfuel;
const CLIPS = CONFIG.clips;

const declaration = definitions.animatedBuildings.nightlight;

/** nightlight.lua MakePlacer("nightlight_placer", "nightmare_torch", "nightmare_torch", "idle"). */
export const NIGHT_LIGHT_PLACER = buildingPlacer(declaration, CONFIG.bank);

export class NightLightInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    burnable: Burnable;
    fueled: Fueled<NightLightInstance>;
    hauntable: Hauntable;
    inspectable: Inspectable;
    lootdropper: LootDropper;
    sanityaura: SanityAura;
  };
  declare SoundEmitter: SoundEmitter;
}

const onhammered: OnHammered = inst => {
  inst.components.lootdropper.DropLoot();
  inst.worldServices?.fx?.collapse?.('small', inst.position, CONFIG.collapseMaterial);
  inst.remove();
};

const onhit: OnHit = inst => {
  inst.AnimState.PlayAnimation(CLIPS.hit.name);
  // PushAnimation("idle") without a loop argument; idle has one frame, so whether it loops cannot be seen.
  inst.AnimState.PushAnimation(CLIPS.idle.name, true);
};

const onextinguish: OnExtinguish = inst => {
  inst.components.fueled?.InitializeFuelLevel(0);
  inst.removeTag(CONFIG.burningTag);
};

const onignite: OnIgnite = inst => {
  inst.addTag(CONFIG.burningTag);
};

const CalcSanityAura: CalcSanityAuraFn = (inst, observer) => {
  const lightRadius = inst.components.burnable?.GetLargestLightRadius() ?? 0;
  return lightRadius > 0 && observer.IsNear(inst, CONFIG.sanityAura.radiusScale * lightRadius * WORLD_SCALE)
    ? CONFIG.sanityAura.aura
    : 0;
};

const ontakefuel: OnTakeFuel = inst => {
  inst.SoundEmitter.PlaySound(CONFIG.addFuelSound);
};

const onupdatefueled: OnUpdateFueled = inst => {
  const { burnable, fueled } = inst.components;
  burnable?.SetFXLevel(fueled.GetCurrentSection(), fueled.GetSectionPercent());
};

const onfuelchange: OnFuelChange = (newsection, _oldsection, inst) => {
  const { burnable, fueled } = inst.components;
  if (newsection <= 0) {
    burnable.Extinguish();
    return;
  }
  if (!burnable.IsBurning()) {
    burnable.Ignite();
  }
  burnable.SetFXLevel(newsection, fueled.GetSectionPercent());
};

const onbuilt: OnBuilt = inst => {
  inst.SoundEmitter.PlaySound(CONFIG.addFuelSound);
  inst.AnimState.PlayAnimation(CLIPS.place.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);
};

const OnHaunt: OnHauntFn = inst => {
  const { fueled, hauntable } = inst.components;
  if (fueled && !fueled.IsEmpty() && Math.random() <= CONFIG.haunt.chance) {
    fueled.MakeEmpty();
    hauntable.SetHauntValue(CONFIG.haunt.value);
    return true;
  }
  return false;
};

/** nightlight.lua fn. The world's nightlightmanager (ms_registernightlight) is not ported. */
function fn(world: PrefabWorldContext, position: ReadonlyVector3): NightLightInstance {
  const { fire, scheduler } = world;
  if (!fire || !scheduler) {
    throw new Error("A nightlight needs the world's fire effects and scheduler");
  }
  const inst = new NightLightInstance(
    NIGHT_LIGHT_ID,
    new SpriteState({ name: CLIPS[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  // It lights in fn, and its flame's sounds start where it stands.
  inst.setPosition(position.x, 0, position.z);
  inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name, false);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  MakeBuildingPersist(inst);

  // Before the burnable, which burns no longer than its fuel: removal settles the fuel first.
  const fueled = addComponent(inst, 'fueled', Fueled<NightLightInstance>, scheduler);
  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  const [x, y, z] = CONFIG.burnable.offset;
  burnable.SetFXSpawner(data => fire.spawnNightlightFlame(inst, data));
  burnable.AddBurnFX(
    CONFIG.burnable.fxPrefab,
    { x, y, z },
    CONFIG.burnable.followSymbol,
    CONFIG.burnable.followAsChild,
  );
  burnable.canlight = CONFIG.burnable.canlight;
  inst.ListenForEvent('onextinguish', () => onextinguish(inst));
  inst.ListenForEvent('onignite', () => onignite(inst));

  addComponent(inst, 'sanityaura', SanityAura).aurafn = (_inst, observer) =>
    CalcSanityAura(inst, observer as Parameters<CalcSanityAuraFn>[1]);

  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst), STRUCTURE_LOOT_RECIPES);
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(() => onhammered(inst));
  workable.SetOnWorkCallback(() => onhit(inst));

  fueled.maxfuel = CONFIG.fueled.maxfuel;
  fueled.accepting = CONFIG.fueled.accepting;
  fueled.fueltype = CONFIG.fueled.fueltype;
  fueled.SetSections(CONFIG.fueled.sections);
  fueled.SetTakeFuelFn(ontakefuel);
  fueled.SetUpdateFn(onupdatefueled);
  fueled.SetSectionCallback(onfuelchange);
  fueled.InitializeFuelLevel(CONFIG.fueled.start);

  addComponent(inst, 'hauntable', Hauntable, scheduler).SetOnHauntFn((_inst, haunter) => OnHaunt(inst, haunter));
  addComponent(inst, 'inspectable', Inspectable);
  inst.ListenForEvent('onbuilt', () => onbuilt(inst));
  return inst;
}

export function nightLightPrefabs(world: PrefabWorldContext) {
  return {
    [NIGHT_LIGHT_ID]: {
      ...buildingPrefab(declaration, CONFIG.bank, CONFIG.physicsRadius, position => fn(world, position)),
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}
