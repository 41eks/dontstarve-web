import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import type { WorldContentSignal, WorldNightmarePhase } from '@dontstarve-web/signals';
import { SavedRotation } from '../../componets/src/savedrotation';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import type { RoseInspectable } from '../../componets/src/pandoraschestSignatures';
import { MakeRoseTarget_CreateFuel_IncreasedHorror } from '../../componets/src/componentutil';
import { watchNightmarePhase } from './nightmarePhase';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeObstaclePhysics } from './standardcomponents';
import { SpawnPrefab } from './SpawnPrefab';

export const ATRIUM_STATUE_ID = 'atrium_statue' as const;
export const ATRIUM_STATUE_FACING_ID = 'atrium_statue_facing' as const;
export type AtriumStatueId = typeof ATRIUM_STATUE_ID | typeof ATRIUM_STATUE_FACING_ID;

/** TUNING.MARBLEPILLAR_MINE */
const MARBLEPILLAR_MINE = 10;

export class AtriumStatueInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    roseinspectable: RoseInspectable;
    savedrotation?: SavedRotation;
  };
  /** SetPrefabNameOverride("atrium_statue") of the facing one. */
  readonly nameoverride?: string;
  /** inst._suffix: "_night" while the nightmare phase is wild. */
  declare _suffix: string;
  /** inst._phasetask: the delayed ShowPhaseState. */
  _phasetask?: EntityTask;
  /** TheWorld.state.nightmarephase, as of the statue's last waking moment. */
  _nightmarephase?: WorldContentSignal<WorldNightmarePhase>;
  declare SoundEmitter: SoundEmitter;

  constructor(name: AtriumStatueId) {
    // SetBank / SetBuild("atrium_statue"), PlayAnimation("idle_full") without looping.
    super(name, new SpriteState({ name: 'idle_full', held: true, billboard: true }));
    if (name !== ATRIUM_STATUE_ID) {
      this.nameoverride = ATRIUM_STATUE_ID;
    }
  }
}

function OnWorked(inst: AtriumStatueInstance, workleft: number): void {
  const anim =
    workleft < MARBLEPILLAR_MINE / 3 ? 'idle_low' : workleft < (MARBLEPILLAR_MINE * 2) / 3 ? 'idle_med' : 'idle_full';
  inst.AnimState.PlayAnimation(`${anim}${inst._suffix}`, true);
}

function DoFx(inst: AtriumStatueInstance): void {
  inst.SoundEmitter.PlaySound('dontstarve/common/ghost_spawn');
  SpawnPrefab('statue_transition_2', inst.position)?.setScale(1, 2, 1);
  SpawnPrefab('statue_transition', inst.position)?.setScale(1, 1.5, 1);
}

function ShowPhaseState(inst: AtriumStatueInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask = undefined;
  if ((inst._suffix === '_night') !== (phase === 'wild')) {
    inst._suffix = phase === 'wild' ? '_night' : '';
    if (!instant) {
      DoFx(inst);
    }
  }
  // The source's workable is commented out, so it always passes MARBLEPILLAR_MINE.
  OnWorked(inst, MARBLEPILLAR_MINE);
}

function OnNightmarePhaseChanged(inst: AtriumStatueInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask?.Cancel();
  if (instant || inst.IsAsleep()) {
    ShowPhaseState(inst, phase, true);
  } else {
    inst._phasetask = inst.DoTaskInTime(Math.random() * 2, () => ShowPhaseState(inst, phase, false));
  }
}

function OnEntitySleep(inst: AtriumStatueInstance): void {
  if (inst._phasetask) {
    inst._phasetask.Cancel();
    ShowPhaseState(inst, inst._nightmarephase?.value ?? 'none', true);
  }
}

/**
 * atrium_statue.lua MakeStatue(name, rotate). Its workable and lootdropper are commented out in the source, so the
 * statue cannot be mined; it adds no tags, has no skins and only the rotated one saves anything, its rotation.
 */
function fn(name: AtriumStatueId, rotate: boolean): AtriumStatueInstance {
  const inst = new AtriumStatueInstance(name);
  inst.AddSoundEmitter();
  inst.minimap.SetIcon('atrium_statue.png');
  if (rotate) {
    inst.SetTwoFaced();
  }
  addComponent(inst, 'inspectable', Inspectable);
  if (rotate) {
    addComponent(inst, 'savedrotation', SavedRotation);
  }
  inst.OnEntitySleep = OnEntitySleep;
  inst._suffix = '';
  inst._nightmarephase = watchNightmarePhase(inst, OnNightmarePhaseChanged);
  OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true);
  MakeRoseTarget_CreateFuel_IncreasedHorror(inst);
  return inst;
}

function MakeStatue(name: AtriumStatueId, rotate: boolean): PrefabEntityDefinition<AtriumStatueInstance> {
  return {
    fn: () => fn(name, rotate),
    assets: { animationArchive: 'atrium_statue.zip', buildArchives: ['atrium_statue.zip'], bank: 'atrium_statue' },
    assetOptions: { instancedAnimations: 'all' },
    physics: { make: MakeObstaclePhysics, radius: 0.45 },
  };
}

/** The Prefabs atrium_statue.lua returns. */
export function atriumStatuePrefabs(): Readonly<Record<AtriumStatueId, PrefabEntityDefinition<AtriumStatueInstance>>> {
  return {
    [ATRIUM_STATUE_ID]: MakeStatue(ATRIUM_STATUE_ID, false),
    [ATRIUM_STATUE_FACING_ID]: MakeStatue(ATRIUM_STATUE_FACING_ID, true),
  };
}

export const atriumStatueRegistration = {
  create: atriumStatuePrefabs,
  families: {
    atriumStatues: definePrefabIds([ATRIUM_STATUE_ID], true),
    atriumStatuesFacing: definePrefabIds([ATRIUM_STATUE_FACING_ID], true),
  },
};
