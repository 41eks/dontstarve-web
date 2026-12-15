import { EventHandler, State, StateGraphInstance } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { Vector3Like } from 'three';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type NightmareRockStateName = 'idle' | 'raise' | 'lower' | 'conceal' | 'concealed' | 'reveal';
export type NightmareRockSound =
  | 'dontstarve/sanity/shadowrock_up'
  | 'dontstarve/sanity/shadowrock_down'
  | 'dontstarve/sanity/shadowrock_conseal'
  | 'dontstarve/sanity/shadowrock_reveal';

/** The nightmarerock.lua inst fields and methods SGnightmarerock.lua reads. */
export interface NightmareRockStateInst {
  readonly active: boolean;
  readonly conceal: boolean;
  readonly conceal_queued: boolean;
  readonly AnimState: InstanceAnimState;
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound'>;
  readonly position: Vector3Like;
  /** SpawnPrefab(prefab).Transform:SetPosition(position), injected with the rock's world. */
  readonly world: { spawnPrefab(prefab: 'sanity_raise' | 'sanity_lower', position: Vector3Like): unknown };
  /** inst:OnActiveStateChanged(), a field the prefab assigns: called with the inst. */
  OnActiveStateChanged(inst: NightmareRockStateInst): void;
  OnConcealStateChanged(inst: NightmareRockStateInst): void;
  /** EntityScript:Hide() / Show() */
  Hide(): void;
  Show(): void;
}

type Graph = StateGraphInstance<NightmareRockStateInst, NightmareRockStateName>;
const concealedOrQueued = (inst: NightmareRockStateInst) => inst.conceal || inst.conceal_queued;

const states: StateDefinition<NightmareRockStateInst, NightmareRockStateName>[] = [
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'idle',
    tags: ['idle'],
    onenter: sg => sg.context.AnimState.PlayAnimation(sg.context.active ? 'idle_active' : 'idle_inactive'),
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'raise',
    tags: ['idle', 'busy'],
    onenter: sg => {
      const inst = sg.context;
      inst.OnActiveStateChanged(inst);
      inst.AnimState.PlayAnimation('raise');
      inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_up');
      inst.world.spawnPrefab('sanity_raise', inst.position);
    },
    events: [
      EventHandler('animover', sg => {
        if (concealedOrQueued(sg.context)) {
          sg.goToState('conceal', true);
        } else {
          sg.goToState('idle');
        }
      }),
    ],
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'lower',
    tags: ['idle', 'busy'],
    onenter: sg => {
      const inst = sg.context;
      inst.OnActiveStateChanged(inst);
      inst.AnimState.PlayAnimation('lower');
      inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_down');
      inst.world.spawnPrefab('sanity_lower', inst.position);
    },
    events: [EventHandler('animover', sg => sg.goToState(concealedOrQueued(sg.context) ? 'conceal' : 'idle'))],
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'conceal',
    tags: ['hidden', 'busy'],
    onenter: (sg, fromRaise) => {
      const inst = sg.context;
      inst.OnConcealStateChanged(inst);
      if (fromRaise) {
        inst.AnimState.PlayAnimation('lower_to_conceal');
        inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_down');
        inst.world.spawnPrefab('sanity_lower', inst.position);
      } else {
        inst.AnimState.PlayAnimation('conceal');
        inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_conseal');
      }
    },
    events: [EventHandler('animover', sg => sg.goToState(sg.context.conceal_queued ? 'concealed' : 'reveal'))],
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'concealed',
    tags: ['hidden', 'idle'],
    onenter: sg => sg.context.Hide(),
    onexit: sg => sg.context.Show(),
  }),
  State<NightmareRockStateInst, NightmareRockStateName>({
    name: 'reveal',
    tags: ['busy'],
    onenter: sg => {
      sg.context.OnConcealStateChanged(sg.context);
      sg.context.AnimState.PlayAnimation('reveal');
      sg.context.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_reveal');
    },
    events: [EventHandler('animover', sg => sg.goToState(sg.context.conceal_queued ? 'conceal' : 'idle'))],
  }),
];

/** stategraphs/SGnightmarerock.lua, initial state `idle`. */
export class NightmareRockStateGraph {
  readonly sg: Graph;

  constructor(inst: NightmareRockStateInst, scheduler?: GameTimeScheduler) {
    this.sg = new StateGraphInstance(inst, states, [], scheduler);
    this.sg.goToState('idle');
  }

  get stateName(): NightmareRockStateName {
    return this.sg.stateName;
  }
  hasStateTag(tag: string): boolean {
    return this.sg.hasStateTag(tag);
  }
  goToState(name: NightmareRockStateName, data?: unknown): void {
    this.sg.goToState(name, data);
  }
  pushEvent(name: string, data?: unknown): void {
    this.sg.pushEvent(name, data);
  }
  update(dt: number): void {
    this.sg.update(dt);
  }
  dispose(): void {
    this.sg.dispose();
  }
}
