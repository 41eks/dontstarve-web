import assert from 'node:assert/strict';
import test from 'node:test';

import { readFileSync } from 'node:fs';

import { defaultCallbackContracts, PUBLIC_FUNCTIONS } from './lua-api-types.mjs';
import { emitStickHeadScaffold } from './stickhead-scaffold.mjs';
import { emitPrefabSignatures } from './stickhead-signatures.mjs';

const callback = (name, parameters, startLine) => ({
  kind: 'callback',
  name,
  parameters,
  file: 'prefabs/x.lua',
  startLine,
  startColumn: 0,
});
const call = (name, args, entity = 1) => ({ entity, target: 'inst', kind: 'call', name, args });

test('types shared-API callbacks from the recorded registration', () => {
  const OnEvent = callback('OnEvent', ['inst', 'data'], 1);
  const OnIsDay = callback('OnIsDay', ['inst', 'isday'], 5);
  const OnStartDay = callback('OnStartDay', ['inst'], 9);
  const OnQuake = callback('OnQuake', ['_', 'data'], 13);
  const OnTask = callback('OnTask', ['inst', 'a'], 17);
  const snapshots = [
    {
      recordings: [
        {
          entity: 1,
          operations: [
            call('ListenForEvent', ['onbuilt', OnEvent]),
            call('ListenForEvent', ['death', OnEvent]),
            call('WatchWorldState', ['isday', OnIsDay]),
            call('WatchWorldState', ['startday', OnStartDay]),
            // A listener on another entity is left to the profile.
            call('ListenForEvent', ['startquake', OnQuake, 'TheWorld.net']),
            call('DoTaskInTime', [0, OnTask, 'extra']),
            call('DoTaskInTime', [1, OnTask]),
            // Another entity's registrations are its own.
            call('WatchWorldState', ['season', OnIsDay], 2),
          ],
        },
      ],
    },
  ];
  const contracts = defaultCallbackContracts(snapshots, 'XInstance', ({ startLine }) => startLine);

  assert.deepEqual(contracts.get(1), {
    parameters: ['XInstance', "EventData<'onbuilt'> | EventData<'death'>"],
    returnType: 'void',
  });
  assert.deepEqual(contracts.get(5).parameters, ['XInstance', 'boolean']);
  assert.deepEqual(contracts.get(9).parameters, ['XInstance']);
  assert.equal(contracts.has(13), false);
  // The extra argument is passed once and absent once.
  assert.deepEqual(contracts.get(17).parameters, ['XInstance', 'unknown']);
});

test('notes the API map form under a scaffold hole that registers a shared callback', () => {
  const source = [
    'local function init(inst)',
    '    inst:WatchWorldState("isnight", OnIsNight)',
    '    inst:WatchWorldState("stopday", OnStopDay)',
    '    inst:ListenForEvent("onbuilt", OnBuilt)',
    '    inst:ListenForEvent("startquake", OnQuake, TheWorld.net)',
    '    inst:WatchWorldState("lunarhaillevel", OnHail)',
    'end',
  ].join('\n');
  const output = emitStickHeadScaffold(source, 'prefabs/x.lua', 'init');

  assert.match(
    output,
    /\/\/ Lua 2: .*\n\/\/ API map: WatchWorldState\("isnight", fn\) calls fn\(inst, boolean\); port it as a createMemo on the world Cycle signal/,
  );
  assert.match(output, /\/\/ API map: WatchWorldState\("stopday", fn\) calls fn\(inst\) as isday turns false;/);
  assert.match(
    output,
    /\/\/ API map: inst\.ListenForEvent\('onbuilt', OnBuilt\) dispatches OnBuilt\.call\(inst, inst, data\) with data: EventData<'onbuilt'>/,
  );
  assert.match(
    output,
    /\/\/ API map: inst\.ListenForEvent\('startquake', OnQuake, source\) dispatches OnQuake\.call\(source, source, data\) with data: EventData<'startquake'>/,
  );
  assert.match(
    output,
    /\/\/ API map: WatchWorldState\("lunarhaillevel"\) is not in tools\/lua-extractor\/lua-api-types\.mjs/,
  );
});

test('types a MakePlacer postinit_fn as the placer entity, unless the profile says otherwise', () => {
  const postinit = {
    name: 'placer_postinit',
    file: 'prefabs/x.lua',
    parameters: ['inst'],
    startLine: 1,
    startColumn: 0,
    topLevel: true,
    returnsValue: false,
    staticUses: [{ kind: 'MakePlacer', line: 9 }],
  };
  const emit = staticContracts =>
    emitPrefabSignatures([{ localFunctions: [postinit], recordings: [] }], {
      registrations: [],
      typeImports: [],
      staticContracts,
    });

  const output = emit(new Map([['Prefab', { parameters: [], returnType: 'XInstance' }]]));
  assert.match(output, /import type \{ PrefabInstance \} from .\.\.\/prefabInstance.;/);
  assert.match(output, /export type placer_postinit = \(inst: PrefabInstance\) => void;/);
  assert.match(
    emit(new Map([['MakePlacer', { parameters: ['XPlacer'], returnType: 'void' }]])),
    /export type placer_postinit = \(inst: XPlacer\) => void;/,
  );
});

test('records every TS export of a Lua public function as same, in its module, and notes the functions ported another way or not at all', () => {
  const exportsOf = module =>
    new Set(
      [
        ...readFileSync(new URL(`../../${module}`, import.meta.url), 'utf8').matchAll(
          /^export (?:async )?(?:function|const|class) (\w+)/gm,
        ),
      ].map(([, name]) => name),
    );
  const modules = new Set([...PUBLIC_FUNCTIONS.values()].map(({ module }) => module));
  const exported = [...modules].flatMap(module =>
    [...exportsOf(module)].filter(name => PUBLIC_FUNCTIONS.has(name)).map(name => `${name} in ${module}`),
  );
  const same = [...PUBLIC_FUNCTIONS]
    .filter(([, fn]) => fn.port === 'same')
    .map(([name, { module }]) => `${name} in ${module}`);
  assert.deepEqual(exported.sort(), same.sort());
  assert.equal(PUBLIC_FUNCTIONS.get('Launch2')?.lua, 'physics.lua');

  const source = [
    'local function GetStackSize(inst) return 1 end',
    'local function fn(inst)',
    '    MakeHauntableLaunch(inst)',
    '    MakeSmallBurnableCorpse(inst)',
    '    MakeDragonflyBait(inst)',
    '    LaunchToXZ(inst, 0, 0)',
    '    GetStackSize(inst)',
    'end',
  ].join('\n');
  const output = emitStickHeadScaffold(source, 'prefabs/x.lua', 'fn');
  assert.doesNotMatch(output, /API map: MakeHauntableLaunch /);
  assert.match(
    output,
    /\/\/ API map: MakeSmallBurnableCorpse \(standardcomponents\.lua\) has no TS port; add the smallest source-faithful one to packages\/prefab\/src\/standardcomponents\.ts/,
  );
  assert.match(
    output,
    /\/\/ API map: LaunchToXZ \(physics\.lua\) has no TS port; add .* to packages\/prefab\/src\/physics\.ts/,
  );
  assert.match(output, /\/\/ API map: MakeDragonflyBait is ported as nothing: DST keeps it as an empty function/);
  // A local function of the same name is the prefab's own.
  assert.doesNotMatch(output, /API map: GetStackSize/);
});
