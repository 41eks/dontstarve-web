import { SpriteState } from '@dontstarve-web/display';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { createRenderEffect, untrack } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { BernieBigBrain, BernieBrain, type BerniePlayer } from '../../brains/src/berniebrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Inspectable } from '../../componets/src/inspectable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { Timer } from '../../componets/src/timer';
import { createBernieStateGraph, type BernieStateInst } from '../../stategraphs/src/SGbernie';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { animationTiming } from './animationTimings';
import { addComponent } from './components';
import { GROUND_ITEM_DEFINITIONS, groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { MakeCharacterPhysics, WORLD_SCALE } from './standardcomponents';

export type { BerniePlayer } from '../../brains/src/berniebrain';

export const BERNIE_ITEM_ID = 'bernie_inactive';
export const BERNIE_ACTIVE_ID = 'bernie_active';
export const BERNIE_BIG_ID = 'bernie_big';
export type BernieCreatureId = typeof BERNIE_ACTIVE_ID | typeof BERNIE_BIG_ID;

/** AllPlayers and SpawnPrefab, supplied by the shared world manager. */
export interface BernieWorld {
  readonly scheduler: GameTimeScheduler;
  getPlayers(): readonly BerniePlayer[];
  spawnPrefab(prefab: BernieCreatureId, position: ReadonlyVector3, skinId?: string): PrefabInstance | undefined;
  spawnInactive(position: ReadonlyVector3, skinId?: string): ItemEntity | undefined;
}

const FORMS = {
  [BERNIE_ACTIVE_ID]: {
    bank: 'bernie',
    archive: 'bernie.zip',
    suffix: '_active',
    health: 1000,
    mass: 50,
    radius: 0.25,
    scale: 1,
    tags: ['smallcreature', 'companion', 'soulless'],
    clips: ['idle_loop', 'idle_loop_nodir', 'activate', 'deactivate'],
  },
  [BERNIE_BIG_ID]: {
    bank: 'bernie_big',
    archive: 'bernie_big.zip',
    suffix: '_big',
    health: 2000,
    mass: 500,
    radius: 0.65,
    scale: 0.7,
    tags: ['largecreature', 'companion', 'soulless', 'crazy', 'bigbernie'],
    clips: ['idle_loop', 'idle_loop_nodir', 'activate', 'deactivate', 'deactivate_pst'],
  },
} as const;

const CREATURE_IDS = [BERNIE_ACTIVE_ID, BERNIE_BIG_ID] as const;
const REANIMATE_RANGE_SQ = (16 * WORLD_SCALE) ** 2;
const TRANSFORM_COOLDOWN = 'transform_cd';

/** bernie_common.lua isleadercrazy, for characters without Willow's Bernie skill modifiers. */
function isleadercrazy(leader: BerniePlayer): boolean {
  return leader.components.sanity?.IsCrazy() === true;
}

function formSkin(skinId: string | undefined, from: string, to: string): string | undefined {
  if (skinId === undefined) {
    return undefined;
  }
  const base = skinId.replace('_shadow_build', '').replace('_lunar_build', '');
  return (from && base.endsWith(from) ? base.slice(0, -from.length) : base) + to;
}

/** All three Lua transformations carry the old heading to the replacement. */
function replaceBernie(inst: PrefabInstance, replacement: PrefabInstance): void {
  replacement.setRotation(inst.transform.rotation);
  inst.remove();
}

class BernieItem extends ItemEntity {
  bernieWorld?: BernieWorld;
  _activatetask?: EntityTask;
}
registerItemEntityClass(BERNIE_ITEM_ID, (...args) => new BernieItem(...args));

/** bernie_inactive.lua tryreanimate: only a nearby, visible crazy player can wake a ground item. */
function tryreanimate(inst: BernieItem): void {
  const world = inst.bernieWorld;
  const canReanimate = world
    ?.getPlayers()
    .some(
      player =>
        isleadercrazy(player) &&
        player.IsVisible() &&
        player.position.distanceToSquared(inst.position) < REANIMATE_RANGE_SQ,
    );
  if (!world || !canReanimate) {
    return;
  }
  const active = world.spawnPrefab(
    BERNIE_ACTIVE_ID,
    inst.position,
    formSkin(inst.skinId, '', FORMS.bernie_active.suffix),
  );
  if (active) {
    replaceBernie(inst, active);
  }
}

function activate(inst: BernieItem): void {
  if (!inst.IsAsleep() && !inst.inlimbo) {
    inst._activatetask ??= inst.DoPeriodicTask(1, tryreanimate);
  }
}

function deactivate(inst: BernieItem): void {
  inst._activatetask?.Cancel();
  inst._activatetask = undefined;
}

/** bernie_inactive.lua topocket, toground, OnEntitySleep and OnEntityWake. */
export function bernieItemPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  const bernieWorld = world.bernieWorld;
  return {
    [BERNIE_ITEM_ID]: groundItemPrefab(BERNIE_ITEM_ID, world, {
      configure: inst => {
        if (!(inst instanceof BernieItem) || !bernieWorld) {
          return;
        }
        inst.bernieWorld = bernieWorld;
        if (!inst.worldServices?.scheduler) {
          inst.BindScheduler(bernieWorld.scheduler);
        }
        inst.OnEntitySleep = deactivate;
        inst.OnEntityWake = activate;
        inst.ListenForEvent('onputininventory', deactivate);
        inst.ListenForEvent('ondropped', activate);
      },
    }),
  };
}

export class BernieInstance extends PrefabInstance implements BernieStateInst {
  declare readonly prefab: BernieCreatureId;
  declare readonly components: PrefabInstance['components'] & {
    health: Health;
    timer: Timer;
    inspectable: Inspectable;
  };
  declare sg: ReturnType<typeof createBernieStateGraph>;
  declare animstate: AnimPlayback;
  declare GoInactive: () => ItemEntity | undefined;

  bernieleader?: BerniePlayer;
  should_shrink?: boolean;
  brainTask?: EntityTask;
  readonly bernieWorld: BernieWorld;

  constructor(prefab: BernieCreatureId, world: BernieWorld) {
    super(prefab, new SpriteState({ name: 'idle_loop', billboard: true }));
    this.bernieWorld = world;
  }

  // The stategraph reads game-time playback; the sprite independently presents the declared clip.
  playAnimation(name: string, loop = false): void {
    this.animstate.PlayAnimation(name, loop);
  }
  pushAnimation(name: string, loop = false): void {
    this.animstate.PushAnimation(name, loop);
  }
  isCurrentAnimation(name: string): boolean {
    return this.animstate.animation.value.name === name;
  }
  getCurrentAnimationLength(): number {
    return this.animstate.length;
  }
  setAnimationTime(seconds: number): void {
    const clip = animationTiming(FORMS[this.prefab].archive, this.animstate.animation.value.name);
    this.animstate.SetTime(seconds);
    this.sprite.setFrame(Math.floor(seconds * clip.frameRate) % clip.frames);
  }
  setInvincible(invincible: boolean): void {
    this.components.health.SetInvincible(invincible);
  }

  getTime(): number {
    return this.bernieWorld.scheduler.now;
  }
  random(): number {
    return Math.random();
  }
  getPlayers(): readonly BerniePlayer[] {
    return this.bernieWorld.getPlayers();
  }
  isleadercrazy(leader: BerniePlayer): boolean {
    return isleadercrazy(leader);
  }
}

class ActiveBernie extends BernieInstance {
  declare GoBig: (leader: BerniePlayer) => BernieInstance | undefined;
}

class BigBernie extends BernieInstance {
  declare onLeaderChanged: (leader: BerniePlayer) => void;
}

function bindAnimation(inst: BernieInstance): void {
  const { archive, clips } = FORMS[inst.prefab];
  const lengths = new Map(
    clips.map(name => {
      const { frames, frameRate } = animationTiming(archive, name);
      return [name, frames / frameRate];
    }),
  );
  const animstate = new AnimPlayback(inst.bernieWorld.scheduler, lengths, event => inst.sg?.pushEvent(event));
  inst.animstate = animstate;
  let presented = animstate.animation.value;
  const stop = createRenderEffect(() => {
    const animation = animstate.animation.get();
    if (animation !== presented) {
      presented = animation;
      untrack(() => inst.AnimState.PlayAnimation(animation.name, animation.loop));
    }
  });
  inst.onRemove(() => {
    stop();
    animstate.dispose();
  });
}

function tickBrain(inst: BernieInstance): void {
  inst.brainTask = undefined;
  const brain = inst.brain;
  if (!brain || inst.isRemoved || inst.IsAsleep()) {
    return;
  }
  brain.tick(inst.bernieWorld.scheduler.now);
  if (!inst.isRemoved && !inst.IsAsleep() && inst.brain === brain) {
    inst.brainTask = inst.DoTaskInTime(Math.max(brain.GetSleepTime() ?? 1, FRAMES), tickBrain);
  }
}

function onCreatureWake(inst: BernieInstance): void {
  // EntityWake enables the brain after the prefab callback.
  inst.brainTask ??= inst.DoTaskInTime(0, tickBrain);
}

function onCreatureSleep(inst: BernieInstance): void {
  inst.brainTask?.Cancel();
  inst.brainTask = undefined;
  releaseLeader(inst);
}

function goinactive(inst: BernieInstance): ItemEntity | undefined {
  const skin = formSkin(inst.skinId, FORMS[inst.prefab].suffix, '');
  const inactive = inst.bernieWorld.spawnInactive(inst.position, skin);
  if (inactive) {
    replaceBernie(inst, inactive);
  }
  return inactive;
}

/** A newly grown Bernie reserves its slot before the big brain's first leader search. */
function gobig(inst: BernieInstance, leader: BerniePlayer): BernieInstance | undefined {
  if (leader.bigbernies) {
    return undefined;
  }
  const skin = formSkin(inst.skinId, FORMS.bernie_active.suffix, FORMS.bernie_big.suffix);
  const big = inst.bernieWorld.spawnPrefab(BERNIE_BIG_ID, inst.position, skin);
  if (!(big instanceof BigBernie)) {
    return undefined;
  }
  (leader.bigbernies ??= new Set()).add(big);
  big.components.health.SetPercent(inst.components.health.GetPercent());
  big.onLeaderChanged(leader);
  replaceBernie(inst, big);
  return big;
}

function releaseLeader(inst: BernieInstance): void {
  const leader = inst.bernieleader;
  if (leader?.bigbernies?.delete(inst) && leader.bigbernies.size === 0) {
    leader.bigbernies = undefined;
  }
  inst.bernieleader = undefined;
}

function onLeaderChanged(inst: BernieInstance, leader: BerniePlayer): void {
  if (inst.bernieleader !== leader) {
    releaseLeader(inst);
    inst.bernieleader = leader;
  }
}

/** Keep the project's existing health record. Health.OnLoad restores it before the prefab load callback. */
function onsave(inst: BernieInstance, data: EntityPersistData): void {
  const { currenthealth, maxhealth } = inst.components.health;
  data.health = { current: currenthealth, maximum: maxhealth };
}

function onloadBig(inst: BernieInstance): void {
  inst.sg.goToState('idle');
}

function configureCreature(inst: BernieInstance): void {
  const form = FORMS[inst.prefab];
  const world = inst.bernieWorld;
  inst.BindScheduler(world.scheduler);
  for (const tag of form.tags) {
    inst.addTag(tag);
  }
  inst.setScale(form.scale);
  addComponent(inst, 'health', Health, form.health).nofadeout = true;
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'timer', Timer, world.scheduler, [TRANSFORM_COOLDOWN]);
  bindAnimation(inst);
  inst.GoInactive = goinactive.bind(undefined, inst);
  inst.OnSave = onsave;
  inst.OnEntitySleep = onCreatureSleep;
  inst.OnEntityWake = onCreatureWake;
  inst.onRemove(() => inst.brain?.Stop());
}

function activefn(world: BernieWorld): BernieInstance {
  const inst = new ActiveBernie(BERNIE_ACTIVE_ID, world);
  configureCreature(inst);
  inst.GoBig = gobig.bind(undefined, inst);
  inst.SetStateGraph(entity => createBernieStateGraph(entity, false, world.scheduler));
  inst.SetBrain(entity => new BernieBrain(entity, WORLD_SCALE));
  return inst;
}

function bigfn(world: BernieWorld): BernieInstance {
  const inst = new BigBernie(BERNIE_BIG_ID, world);
  configureCreature(inst);
  inst.onLeaderChanged = onLeaderChanged.bind(undefined, inst);
  inst.OnLoad = onloadBig;
  inst.OnRemoveEntity = releaseLeader;
  inst.SetStateGraph(entity => createBernieStateGraph(entity, true, world.scheduler));
  inst.SetBrain(entity => new BernieBigBrain(entity, WORLD_SCALE));
  return inst;
}

function formSkins(prefab: BernieCreatureId): Record<string, string> {
  return Object.fromEntries(
    Object.entries(GROUND_ITEM_DEFINITIONS[BERNIE_ITEM_ID].skinArchives).map(([skin, archive]) => [
      skin + FORMS[prefab].suffix,
      archive,
    ]),
  );
}

export function bernieFormSkins(prefab: BernieCreatureId): readonly string[] {
  return Object.keys(formSkins(prefab));
}

function creatureDefinition(
  prefab: BernieCreatureId,
  fn: () => BernieInstance,
): PrefabEntityDefinition<BernieInstance> {
  const { archive, bank, mass, radius } = FORMS[prefab];
  return {
    fn,
    assets: { animationArchive: archive, buildArchives: ['bernie_build.zip'], bank },
    skins: formSkins(prefab),
    physics: { make: (inst, radius) => MakeCharacterPhysics(inst, mass, radius), radius },
    minimapIcon: 'bernie.png',
  };
}

export function berniePrefabs(
  world: BernieWorld,
): Readonly<Record<BernieCreatureId, PrefabEntityDefinition<BernieInstance>>> {
  return {
    [BERNIE_ACTIVE_ID]: creatureDefinition(BERNIE_ACTIVE_ID, () => activefn(world)),
    [BERNIE_BIG_ID]: creatureDefinition(BERNIE_BIG_ID, () => bigfn(world)),
  };
}

export const bernieRegistration = {
  create: berniePrefabs,
  families: { bernies: definePrefabIds(CREATURE_IDS, true) },
};
