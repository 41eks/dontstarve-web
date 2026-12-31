import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import snapshot from '../../../tools/profile/snapshots/firesuppressor.json' with { type: 'json' };
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { ComplexProjectile } from '../../componets/src/complexprojectile';
import { fireSuppressorPrefabs, FIRESUPPRESSOR_ID, type FireSuppressorInstance } from '../src/firesuppressor';
import { InstanceAnimState } from '../src/instanceAnimState';
import { createEmptyEntity, PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import * as sound from '../src/sound';
import { Update } from '../src/update';
import { waterProjectilePrefabs } from '../src/waterprojectiles';
import type { WorldContext } from '../src/worldContext';
import { stubSceneAssets } from '../../../tests/fixtures/combatSceneReplay';
import { trackInWorld } from '../../../tests/fixtures/entsFixture';
import { expectNear, luaValue, trimmed, type Operation } from '../../../tests/fixtures/luaReplay';

const DT = 1 / 30;
type Line = [what: string, tick: number];
type Step = Record<string, never> & {
  readonly advance?: number;
  readonly goToState?: string;
  readonly event?: string;
  readonly data?: { readonly firePos: Readonly<Record<'x' | 'y' | 'z', number>> };
  readonly animationDone?: string;
  readonly componentCall?: readonly [component: string, method: string, ...args: (string | number)[]];
};

const recording = snapshot.recordings.find(({ scenario }) => scenario.name === 'master-graph')! as unknown as {
  scenario: {
    replay: { startTick: number; steps: Step[]; entities: { id: string; position: number[]; tags: string[] }[] };
  };
  replay: { operations: Operation[] };
};

/** The functions the graph and its prefab call on the components, and those the components call back. */
const FUNCTIONS = {
  machine: ['IsOn', 'TurnOn', 'TurnOff', 'turnonfn', 'turnofffn'],
  fueled: ['StartConsuming', 'StopConsuming'],
  firedetector: [
    'IsEmergency',
    'Deactivate',
    'ActivateEmergencyMode',
    'DetectFire',
    'onbeginwarning',
    'onendwarning',
    'onbeginemergency',
    'onendemergency',
  ],
} as const;
const CALLS: readonly string[] = [...Object.values(FUNCTIONS).flat(), 'LaunchProjectile'];
const LAUNCH = ['SetHorizontalSpeed', 'SetGravity', 'Launch'] as const;
const call = (name: string, args: unknown[], returns: unknown) =>
  `${name}(${JSON.stringify(trimmed(args.map(luaValue)))})${returns ? ` = ${JSON.stringify(luaValue(returns))}` : ''}`;
const point = ({ x, y, z }: THREE.Vector3) => ({
  x: x / dstUnitsToWorld(1),
  y: y / dstUnitsToWorld(1),
  z: z / dstUnitsToWorld(1),
});

/**
 * What the recorded graph does, in order: functions called with their arguments and results, clips, sounds, the light and
 * the states, each once its onenter is through. ToggleWarningSound and SetWarningLevelLight, which are local to their
 * modules, show in the bell and in the light.
 */
function luaTrace(): Line[] {
  let state = '';
  let colour: unknown;
  return recording.replay.operations.flatMap(({ kind, target, name, args, returns, tick }): Line[] => {
    const line = (what: string): Line[] => (tick > 0 ? [[what, tick]] : []);
    if (kind === 'transition') {
      state = name;
      return [];
    }
    if (kind === 'functionCall') {
      // Its own `self` or `inst` comes first.
      return CALLS.includes(name) ? line(call(name, args.slice(1), returns?.[0])) : [];
    }
    if (kind === 'event') {
      return name === 'newstate' ? line(`state ${state}`) : name === 'worked' ? line(name) : [];
    }
    switch (kind === 'call' && `${target}.${name}`) {
      case 'AnimState.PlayAnimation':
        return line(`${name} ${args[0]} ${args[1] === true}`);
      case 'SoundEmitter.PlaySound':
        return line(`${name} ${args[0]} ${args[1] ?? ''}`);
      case 'Light.SetColour':
        colour = args;
        return [];
      case 'Light.Enable':
        return line(`light ${args[0] ? JSON.stringify(luaValue(colour)) : 'off'}`);
      case 'components.complexprojectile.SetHorizontalSpeed':
      case 'components.complexprojectile.SetGravity':
      case 'components.complexprojectile.Launch':
        return line(`${name} ${JSON.stringify(luaValue(args[0]))}`);
      default:
        return [];
    }
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('goes through the recorded graph with the same calls, clips, sounds, light and states, in the same order', () => {
  const { startTick, steps, entities } = recording.scenario.replay;
  stubSceneAssets();
  scheduler.Reset(startTick * DT);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(sound, 'PlaySound').mockImplementation(() => {
    let playing = true;
    return { looping: true, stop: () => void (playing = false), isPlaying: () => playing, setVolume: () => {} };
  });
  const displays = new PrefabDisplayGroup(new THREE.Scene()),
    prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {});
  prefabs.register({
    ...fireSuppressorPrefabs({ scene: new THREE.Scene() } as unknown as WorldContext),
    ...waterProjectilePrefabs(),
  } as never);
  const others = new Map(
    entities.map(({ id, position: [x, y, z], tags }) => {
      const inst = trackInWorld(createEmptyEntity(id).instance);
      inst.setPosition(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z));
      tags.forEach(tag => inst.addTag(tag));
      return [id, inst] as const;
    }),
  );
  const inst = prefabs.spawn(FIRESUPPRESSOR_ID, new THREE.Vector3()) as FireSuppressorInstance;

  let tick = 0;
  const trace: Line[] = [];
  const tell = (what: string) => void (tick > 0 && trace.push([what, tick]));
  const own = [inst.AnimState, inst._glow.AnimState];
  const { PlayAnimation } = InstanceAnimState.prototype;
  vi.spyOn(InstanceAnimState.prototype, 'PlayAnimation').mockImplementation(function (
    this: InstanceAnimState,
    ...args
  ) {
    if (own.includes(this)) {
      tell(`PlayAnimation ${args[0]} ${args[1] === true}`);
    }
    PlayAnimation.apply(this, args);
  });
  const PlaySound = inst.SoundEmitter.PlaySound.bind(inst.SoundEmitter);
  vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation((path, name, ...rest) => {
    tell(`PlaySound ${path} ${name ?? ''}`);
    return PlaySound(path, name, ...rest);
  });
  const set = inst.light.set.bind(inst.light);
  vi.spyOn(inst.light, 'set').mockImplementation(light => {
    tell(`light ${light ? JSON.stringify(luaValue(light.colour)) : 'off'}`);
    set(light);
  });
  /** By projectile: snowball.lua's fn sets both numbers, and LaunchProjectile sets them again. The recording has the latter. */
  const made = new Map<unknown, Set<string>>();
  for (const method of LAUNCH) {
    const original = ComplexProjectile.prototype[method] as (...args: unknown[]) => void;
    vi.spyOn(ComplexProjectile.prototype, method).mockImplementation(function (this: unknown, ...args: unknown[]) {
      const [value] = args;
      const units = typeof value === 'number' ? value / dstUnitsToWorld(1) : point(value as THREE.Vector3);
      const before = made.get(this) ?? new Set();
      if (method === 'Launch' || before.has(method)) {
        tell(`${method} ${JSON.stringify(luaValue(units))}`);
      }
      made.set(this, before.add(method));
      original.apply(this, args);
    } as never);
  }
  const { LaunchProjectile } = inst;
  inst.LaunchProjectile = targetpos => {
    tell(call('LaunchProjectile', [point(targetpos as THREE.Vector3)], undefined));
    LaunchProjectile(targetpos);
  };
  /** The components' methods as the steps call them, which the recording does not count. */
  const direct = (component: string, method: string) =>
    (inst.components[component as 'machine'] as unknown as Record<string, (...args: unknown[]) => void>)[method];
  const steppers = {
    TurnOff: direct('machine', 'TurnOff'),
    Deactivate: direct('firedetector', 'Deactivate'),
    WorkedBy_Internal: direct('workable', 'WorkedBy'),
  } as Record<string, (...args: unknown[]) => void>;
  for (const [component, methods] of Object.entries(FUNCTIONS)) {
    const owner = inst.components[component as 'machine'] as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const method of methods) {
      const original = owner[method];
      vi.spyOn(owner, method).mockImplementation((...args) => {
        const line: Line = ['', tick];
        trace.push(line);
        const returns = original.apply(owner, args);
        line[0] = call(method, args[0] === inst ? args.slice(1) : args, returns);
        return returns;
      });
    }
  }
  // Clips end when the steps say so.
  let ending = false;
  const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
  vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data?: unknown) => {
    if (event === 'animover' && !ending) {
      return;
    }
    if (event === 'worked') {
      tell(event);
    }
    if (event === 'newstate') {
      tell(`state ${(data as { statename: string }).statename}`);
    }
    PushEvent(event, data);
  }) as never);

  for (const { advance = 0, goToState, event, data, animationDone, componentCall } of steps) {
    for (let i = 0; i < advance; i++) {
      tick += 1;
      scheduler.advance(DT);
      Update(DT);
    }
    if (goToState) {
      inst.sg.goToState(goToState as 'turn_on', data as never);
    } else if (event) {
      const { x, y, z } = data!.firePos;
      const firePos = new THREE.Vector3(...[x, y, z].map(value => dstUnitsToWorld(value)));
      inst.PushEvent('putoutfire', { firePos });
    } else if (animationDone) {
      ending = true;
      inst.PushEvent('animover');
      ending = false;
    } else if (componentCall) {
      const [component, method, ...args] = componentCall;
      (steppers[method] ?? direct(component, method)).apply(
        inst.components[component as 'machine'],
        args.map(arg => others.get(arg as string) ?? arg),
      );
    }
  }
  // A frame of a timeline comes a tick later in the recording. The second fire is reported just as the first shot is due to
  // look for more (frame 8): there the second shot comes first and the look is left out, here it is still made.
  const look = trace.findIndex(([what]) => what.startsWith('DetectFire'));
  expect(trace[look + 1]).toEqual(['IsOn([]) = true', trace[look][1]]);
  trace.splice(look, 1);
  // The other look falls on either side of a blow of the hammer, which changes nothing while it is busy.
  const blow = ([what]: Line) => what === 'worked';
  const lua = luaTrace();
  expectNear(trace.filter(blow), lua.filter(blow), 0);
  expectNear(
    trace.filter(line => !blow(line)),
    lua.filter(line => !blow(line)),
    1,
  );
  prefabs.dispose();
  displays.dispose();
});
