import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import type { Freezable } from '../../componets/src/freezable';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Health } from '../../componets/src/health';
import { LootDropper } from '../../componets/src/lootdropper';
import { SanityAura } from '../../componets/src/sanityaura';
import {
  ShadowtentacleStateGraph,
  type ShadowtentacleStateGraph as ShadowtentacleGraph,
} from '../../stategraphs/src/SGshadowtentacle';
import { addComponent } from './components';
import { SHADOWTENTACLE_CONFIG as CONFIG } from './generated/shadowtentacle.schema';
import type * as Lua from './generated/shadowtentacle.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { MakeLargeFreezableCharacter } from './standardcomponents';

/** prefabs/shadowtentacle.lua, which ruins_bat.lua's onattack spawns. */
export const SHADOWTENTACLE_ID = CONFIG.prefab;

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));

/** Lua 1-6. */
export const SHADOWTENTACLE_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: CONFIG.buildArchives,
  bank: CONFIG.bank,
};

export class ShadowtentacleInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    health: Health;
    combat: Combat;
    freezable: Freezable;
    sanityaura: SanityAura;
    lootdropper: LootDropper;
  };
  declare sg: ShadowtentacleGraph;
  /** The logical clip clock behind inst.AnimState, whose animover and animqueueover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** What the scrapbook shows. */
  scrapbook_anim?: string;
  /** ruins_bat.lua's onattack: who holds the bat. */
  owner?: PrefabInstance;

  // conventions-allow instance-method: GetTime(), which the common states read on inst.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), which the common states call on inst.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; SGshadowtentacle's own death state does not call it.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }
}

// Lua 8-10
const shouldKeepTarget: Lua.shouldKeepTarget = () => true;

/** shadowtentacle.lua fn, in its order. The definition holds the bank, build and cylinder. */
function fn(sprites: SpriteResources): ShadowtentacleInstance {
  const clip = CONFIG.clips[CONFIG.initialClip].name;
  const inst = new ShadowtentacleInstance(SHADOWTENTACLE_ID, new SpriteState({ name: clip, billboard: true }));
  // The frozen states' swap_frozen is drawn from the AnimState.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  // Only its frozen states play on it.
  inst.AddSoundEmitter();
  inst.setScale(CONFIG.scale);
  inst.AnimState.SetMultColour(...CONFIG.multColour);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(clip, CONFIG.loop);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Not ported: scrapbook_inspectonseen and scrapbook_hidehealth, which only the scrapbook screen reads.
  inst.scrapbook_anim = CONFIG.scrapbookAnim;

  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);
  // health.lua SetVal: what leaves no corpse erodes away 2 s after its death.
  const erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
    inst,
  );
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    erosion.start(2);
  });
  inst.onRemove(() => erosion.dispose());

  const combat = addComponent(inst, 'combat', Combat);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetKeepTargetFunction(shouldKeepTarget);

  MakeLargeFreezableCharacter(inst);

  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityaura;

  // SetLoot({}): it drops nothing.
  addComponent(inst, 'lootdropper', LootDropper).SetLoot([]);

  inst.SetStateGraph(entity => ShadowtentacleStateGraph(entity));

  inst.DoTaskInTime(CONFIG.lifetime, () => inst.remove());
  inst.persists = false;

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

/** Prefab("shadowtentacle", fn, assets). */
export function shadowtentaclePrefabs(): Record<
  typeof SHADOWTENTACLE_ID,
  PrefabEntityDefinition<ShadowtentacleInstance>
> {
  return {
    [SHADOWTENTACLE_ID]: {
      fn: (_position, sprites) => fn(sprites),
      assets: SHADOWTENTACLE_ART,
      // SetMultColour's half alpha, and health.lua's erosion of a dead one.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      physics: {
        make: (inst, radius) => inst.physics.SetCylinder(radius, CONFIG.physics.height),
        radius: CONFIG.physics.radius,
        height: CONFIG.physics.height,
      },
    },
  };
}

export const shadowtentacleRegistration = {
  create: shadowtentaclePrefabs,
  // inst.persists = false: the bat and c_spawn make it, and no save holds it.
  families: { shadowtentacles: definePrefabIds([], [SHADOWTENTACLE_ID]) },
};
