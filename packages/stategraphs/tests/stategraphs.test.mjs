import assert from 'node:assert/strict';
import { test } from 'vitest';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab.ts';
import {
  ActionHandler,
  BufferedAction,
  FRAMES,
  StateGraphInstance,
  TimeEvent,
  WilsonStateGraph,
} from '../src/index.ts';
import { scheduler } from '../../signals/src/gameTimeScheduler.ts';

test('scheduler-backed state timers stay discrete, prioritize timeout and cancel on exit or disposal', () => {
  const events = [];
  const graph = new StateGraphInstance(
    createEntity(),
    [
      {
        name: 'active',
        onenter: inst => inst.sg.setTimeout(0.4),
        timeline: [
          TimeEvent(0.2, inst => events.push(['timeline', inst.sg.timeInState])),
          TimeEvent(0.4, () => events.push(['obsolete'])),
        ],
        ontimeout: inst => {
          events.push(['timeout', inst.sg.timeInState]);
          inst.sg.goToState('stopped');
        },
      },
      { name: 'stopped' },
    ],
    [],
  );
  graph.goToState('active');
  scheduler.advanceTo(0.39);
  assert.deepEqual(events, [['timeline', 0.2]]);
  scheduler.advanceTo(0.4);
  assert.deepEqual(events, [
    ['timeline', 0.2],
    ['timeout', 0.4],
  ]);
  assert.equal(graph.stateName, 'stopped');
  graph.goToState('active');
  scheduler.advance(0.1);
  graph.goToState('stopped');
  scheduler.advance(1);
  assert.equal(events.length, 2);
  graph.goToState('active');
  graph.schedule(0.1, () => events.push(['engine']));
  graph.dispose();
  scheduler.advance(1);
  assert.equal(events.length, 2);
});

function taggedObject(prefab, tags = []) {
  return { prefab, components: {}, hasTag: tag => tags.includes(tag) };
}
const reskinTool = taggedObject('reskin_tool', ['veryquickcast']);
const bugnet = taggedObject('bugnet', ['NET_tool']);

/**
 * A player inst for SGwilson without the prefab: its AnimState reports each clip's length through `playAnimation`, its
 * SoundEmitter and PushEvent reach the callbacks below, and the remaining fields are what the states read.
 */
function createEntity(host = {}) {
  let animationLength = 1;
  mockSpawnPrefab(() => host.castLight?.());
  return {
    SoundEmitter: {
      PlaySound: (cue, name) => {
        if (name && host.playNamedSound) {
          host.playNamedSound(name, cue);
        } else {
          host.playSound?.(cue, name);
        }
      },
      KillSound: cue => host.stopSound?.(cue),
      PlayingSound: cue => host.isPlayingNamedSound?.(cue) ?? false,
      SetVolume: (cue, volume) => host.setNamedSoundVolume?.(cue, volume),
    },
    AnimState: {
      PlayAnimation: (name, loop) => {
        animationLength = host.playAnimation?.({ key: name, name, loop }) ?? 1;
      },
      GetCurrentAnimationLength: () => animationLength,
      SetDeltaTimeMultiplier() {},
      OverrideSymbol: (...args) => host.overrideSymbol?.(...args),
      OverrideItemSkinSymbol: (...args) => host.overrideItemSkinSymbol?.(...args),
      ClearOverrideSymbol: (...args) => host.clearOverrideSymbol?.(...args),
      Show: (...args) => host.showSymbol?.(...args),
      Hide: (...args) => host.hideSymbol?.(...args),
      SetMultColour: (...args) => host.setMultColour?.(...args),
    },
    position: { clone: () => ({}) },
    TheSim: { FindEntities: () => [] },
    prefab: 'wilson',
    hasTag: () => false,
    addTag() {},
    removeTag() {},
    components: {},
    PushEvent: (name, data) => {
      if (name === 'newstate') {
        host.onStateChanged?.(data.statename);
      } else {
        host.pushPlayerEvent?.(name, data);
      }
    },
    Hide() {},
    Show() {},
    IsVisible: () => true,
    ShowHUD: show => host.showHud?.(show),
    bookFx: { spawn: (prefab, follow) => host.spawnFx?.(prefab, follow) },
    deathHost: host.deathHost,
    controllerEnabled: true,
    runSpeed: 4,
    wantsToMoveForward: false,
  };
}

function actor(pushPlayerEvent) {
  const played = [],
    sounds = [],
    casting = [],
    stopped = [];
  const frames = {
    pickaxe_pre: 9,
    pickaxe_loop: 20,
    pickaxe_pst: 5,
    bugnet_pre: 6,
    bugnet: 24,
    shovel_pre: 10,
    shovel_loop: 40,
    shovel_pst: 6,
    staff_pre: 15,
    staff: 65,
    atk_pre: 5,
    atk: 15,
  };
  const entity = createEntity({
    playAnimation: clip => {
      played.push(clip.name);
      return (frames[clip.key] ?? 30) / (clip.frameRate ?? 30);
    },
    playSound: cue => sounds.push(cue),
    stopSound: cue => stopped.push(cue),
    castLight: () => {
      casting.push(true);
      return { remove: () => casting.push(false) };
    },
    onStateChanged() {},
    pushPlayerEvent,
  });
  const graph = new WilsonStateGraph(entity);
  return { graph, entity, played, sounds, casting, stopped };
}

test('HARVEST commits at the one-second long-action timeout and cancellation preserves the product', () => {
  const { graph, played, sounds, stopped } = actor();
  let harvested = 0;
  const action = new BufferedAction('HARVEST', () => {
    harvested++;
  });
  assert.equal(graph.pushBufferedAction(action), true);
  assert.equal(graph.stateName, 'dolongaction');
  assert.equal(graph.hasStateTag('doing'), true);
  assert.equal(graph.hasStateTag('nodangle'), true);
  assert.equal(graph.hasStateTag('busy'), true);
  assert.deepEqual(sounds, ['dontstarve/wilson/make_trap']);
  scheduler.advance(4 * FRAMES);
  assert.equal(graph.hasStateTag('busy'), false);
  scheduler.advance(0.99 - 4 * FRAMES);
  assert.equal(harvested, 0);
  scheduler.advance(0.01);
  assert.equal(harvested, 1);
  assert.equal(played.at(-1), 'build_pst');
  assert.deepEqual(stopped, ['make']);
  scheduler.advance(2);
  assert.ok(graph.hasStateTag('idle'));
  assert.equal(harvested, 1);
  graph.pushBufferedAction(
    new BufferedAction('HARVEST', () => {
      harvested++;
    }),
  );
  scheduler.advance(0.5);
  graph.cancelAction('HARVEST');
  assert.deepEqual(stopped, ['make', 'make', 'make']);
  scheduler.advance(2);
  assert.equal(harvested, 1);
  assert.equal(graph.getBufferedAction(), null);
});

for (const [label, action, commitFrame, invobject] of [
  ['MINE', 'MINE', 16],
  ['CASTSPELL', 'CASTSPELL', 53],
  ['reskin CASTSPELL', 'CASTSPELL', 9, reskinTool],
]) {
  test(`${label} commits once at its source frame, including the correct pre-animation clock`, () => {
    const events = [];
    let executed = 0;
    const { graph } = actor((name, data) => {
      if (name === 'performaction') {
        events.push(data.action.action);
        assert.equal(executed, 0); // Lua's notification is before execution.
      }
    });
    assert.equal(
      graph.pushBufferedAction(
        new BufferedAction(
          action,
          () => {
            executed++;
          },
          undefined,
          { invobject },
        ),
      ),
      true,
    );
    assert.equal(graph.isPerformingAction(action), true);
    assert.equal(
      graph.pushBufferedAction(
        new BufferedAction(
          action,
          () => {
            executed++;
          },
          undefined,
          { invobject },
        ),
      ),
      false,
    );
    scheduler.advance((commitFrame - 0.5) * FRAMES);
    assert.equal(executed, 0);
    scheduler.advance(0.5 * FRAMES);
    assert.equal(executed, 1);
    scheduler.advance(10);
    assert.equal(executed, 1);
    assert.deepEqual(events, [action]);
    assert.ok(graph.hasStateTag('idle'));
    assert.equal(graph.isPerformingAction(action), false);
  });

  if (invobject === reskinTool) {
    for (const reason of ['unequip', 'cancel']) {
      test(`${label} discards uncommitted work on ${reason}`, () => {
        let executed = 0;
        const failures = [];
        const { graph } = actor((name, data) => {
          if (name === 'actionfailed') {
            failures.push(data.action.action);
          }
        });
        graph.pushBufferedAction(
          new BufferedAction(
            action,
            () => {
              executed++;
            },
            undefined,
            { invobject },
          ),
        );
        scheduler.advance(2 * FRAMES);
        if (reason === 'unequip') {
          graph.pushEvent('unequip', { item: invobject, eslot: 'HANDS' });
        }
        if (reason === 'cancel') {
          graph.cancelAction();
        }
        scheduler.advance(10);
        assert.equal(executed, 0);
        assert.deepEqual(failures, [action]);
        assert.ok(graph.hasStateTag('idle'));
      });
    }
  }
}

test('cast sound precedes commitment, committed effects keep running and early interruption removes them', () => {
  const { graph, sounds, casting } = actor();
  graph.pushBufferedAction(new BufferedAction('CASTSPELL', () => {}));
  assert.deepEqual(casting, [true]);
  scheduler.advance(12 * FRAMES);
  assert.deepEqual(sounds, []);
  scheduler.advance(FRAMES);
  assert.deepEqual(sounds, ['dontstarve/wilson/use_gemstaff']);
  scheduler.advance(100 * FRAMES);
  assert.deepEqual(casting, [true]);
  graph.pushBufferedAction(new BufferedAction('CASTSPELL', () => {}));
  scheduler.advance(12 * FRAMES);
  graph.cancelAction();
  scheduler.advance(10);
  assert.deepEqual(sounds, ['dontstarve/wilson/use_gemstaff']);
  assert.deepEqual(casting, [true, true, false]);
});

test('a performaction listener can cancel before the action runs', () => {
  let executed = 0,
    cancelling = true;
  const { graph } = actor(name => {
    if (cancelling && name === 'performaction') {
      graph.cancelAction();
    }
  });
  graph.pushBufferedAction(
    new BufferedAction('TERRAFORM', () => {
      executed++;
    }),
  );
  scheduler.advance(25 * FRAMES);
  assert.equal(executed, 0);
  assert.ok(graph.hasStateTag('idle'));
  cancelling = false;
  graph.pushBufferedAction(
    new BufferedAction('TERRAFORM', () => {
      executed++;
    }),
  );
  scheduler.advance(25 * FRAMES);
  assert.equal(executed, 1);
});

test('pending actions revalidate at execution and report failure without performing work', () => {
  let valid = true,
    executed = 0;
  const failures = [];
  const { graph } = actor((name, data) => {
    if (name === 'actionfailed') {
      failures.push(data.action.action);
    }
  });
  graph.pushBufferedAction(
    new BufferedAction(
      'NET',
      () => {
        executed++;
      },
      () => valid,
      { invobject: bugnet },
    ),
  );
  scheduler.advance(8 * FRAMES);
  valid = false;
  scheduler.advance(20 * FRAMES);
  assert.equal(executed, 0);
  assert.deepEqual(failures, ['NET']);
});

test('an action may change states at its commit frame without damaging the new state', () => {
  const { graph } = actor();
  let casts = 0;
  graph.pushBufferedAction(
    new BufferedAction('TERRAFORM', () => {
      graph.cancelAction();
      graph.pushBufferedAction(
        new BufferedAction(
          'CASTSPELL',
          () => {
            casts++;
          },
          undefined,
          { invobject: reskinTool },
        ),
      );
    }),
  );
  scheduler.advance(25 * FRAMES);
  assert.equal(graph.stateName, 'veryquickcastspell');
  assert.equal(graph.hasStateTag('busy'), true);
  scheduler.advance(9 * FRAMES);
  assert.equal(casts, 1);
  assert.equal(graph.hasStateTag('busy'), false);
});

test('movement, crafting, equipment transitions and half-speed pickup return to the requested state', () => {
  const { graph } = actor();
  graph.requestOneShot('pickup');
  graph.requestMovement('run');
  scheduler.advance(1.99);
  assert.equal(graph.stateName, 'pickup');
  scheduler.advance(0.01);
  assert.equal(graph.stateName, 'run');
  // builder:MakeRecipe: BUILD runs dolongaction and builds on its 1 s timeout, then movement resumes.
  let built = 0;
  assert.equal(graph.pushBufferedAction(new BufferedAction('BUILD', () => ++built > 0)), true);
  assert.equal(graph.stateName, 'dolongaction');
  assert.equal(graph.pushBufferedAction(new BufferedAction('MINE', () => {})), false);
  scheduler.advance(0.99);
  assert.equal(built, 0);
  scheduler.advance(0.02);
  assert.equal(built, 1);
  scheduler.advance(1);
  assert.equal(graph.stateName, 'run');
  graph.requestMovement('jump');
  assert.equal(graph.pushBufferedAction(new BufferedAction('TERRAFORM', () => {})), false);
});

test('emote queues emit each animation completion and loop only their final clip', () => {
  const { graph, played } = actor();
  const events = [];
  graph.listenForEvent('animover', () => events.push('animover'));
  graph.listenForEvent('animqueueover', () => events.push('animqueueover'));
  graph.requestEmote(['emote_pre', 'emote_loop'], true);
  scheduler.advance(3.2);
  assert.deepEqual(played.slice(1), ['emote_pre', 'emote_loop', 'emote_loop', 'emote_loop']);
  assert.deepEqual(events, ['animover', 'animover', 'animover']);
  assert.ok(Math.abs(graph.animationTime - 0.2) < 1e-8);
  graph.requestMovement('walk');
  assert.equal(graph.stateName, 'walk');
  graph.requestEmote(['wave_pre', 'wave'], false);
  scheduler.advance(2);
  assert.equal(graph.stateName, 'walk');
  assert.equal(events.at(-1), 'animqueueover');
});

test('mining keeps Lua pre-state tags and enters idle while the post-animation still plays', () => {
  const { graph, played } = actor();
  graph.pushBufferedAction(new BufferedAction('MINE', () => {}));
  assert.equal(graph.hasStateTag('premine'), true);
  assert.equal(graph.hasStateTag('working'), true);
  assert.equal(graph.hasStateTag('mining'), false);
  assert.equal(graph.hasStateTag('oneshot'), false);
  // An event before actual animation completion must not advance the state.
  graph.pushEvent('animover');
  assert.equal(graph.stateName, 'mine_start');
  scheduler.advance(9 * FRAMES);
  assert.equal(graph.stateName, 'mine');
  assert.equal(graph.hasStateTag('mining'), true);
  scheduler.advance(20 * FRAMES);
  assert.ok(graph.hasStateTag('idle'));
  assert.equal(graph.hasStateTag('mining'), false);
  assert.equal(graph.hasStateTag('canrotate'), true);
  assert.equal(graph.animationClip.name, 'pickaxe_pst');
  scheduler.advance(2 * FRAMES);
  assert.ok(Math.abs(graph.animationTime - 2 * FRAMES) < 1e-8);
  scheduler.advance(3 * FRAMES);
  assert.equal(graph.animationClip.name, 'idle_loop');
  assert.deepEqual(played.slice(1), ['pickaxe_pre', 'pickaxe_loop', 'pickaxe_pst', 'idle_loop']);
});

test('turf DEPLOY commits at frame 6 and times out at frame 10 without restarting its animation queue', () => {
  const { graph, played } = actor();
  let executed = 0;
  graph.pushBufferedAction(
    new BufferedAction('DEPLOY', () => {
      executed++;
    }),
  );
  scheduler.advance(6 * FRAMES);
  assert.equal(executed, 1);
  assert.equal(graph.stateName, 'doshortaction');
  assert.equal(graph.hasStateTag('busy'), false);
  scheduler.advance(4 * FRAMES);
  assert.ok(graph.hasStateTag('idle'));
  assert.equal(graph.animationClip.name, 'pickup');
  assert.ok(Math.abs(graph.animationTime - 10 * FRAMES) < 1e-8);
  assert.deepEqual(played.slice(1), ['pickup']);
  scheduler.advance(50 * FRAMES);
  assert.deepEqual(played.slice(1), ['pickup', 'pickup_pst', 'idle_loop']);
  assert.equal(executed, 1);
});

test('action handlers receive the incoming action, evaluate conditions, and support constant or rejected destinations', () => {
  const received = [];
  const owner = createEntity();
  owner.enabled = true;
  const graph = new StateGraphInstance(
    owner,
    [
      { name: 'idle', tags: ['idle'] },
      { name: 'work', tags: ['working'] },
    ],
    [
      ActionHandler('STATIC', 'idle'),
      ActionHandler(
        'DYNAMIC',
        (inst, action) => {
          assert.equal(inst, owner);
          received.push(action);
          return action.target?.hasTag('workable') ? 'work' : null;
        },
        inst => inst.enabled,
      ),
    ],
  );
  graph.goToState('idle');
  const target = taggedObject('rock1', ['workable']);
  const action = new BufferedAction('DYNAMIC', () => {}, undefined, { target });
  assert.equal(graph.startAction(action), true);
  assert.equal(graph.stateName, 'work');
  assert.deepEqual(received, [action]);
  scheduler.advance(0.3);
  graph.statemem.retained = 7;
  owner.enabled = false;
  assert.equal(graph.startAction(action), false);
  assert.equal(received.length, 1); // A failed condition never calls the destination function.
  owner.enabled = true;
  assert.equal(graph.startAction(new BufferedAction('DYNAMIC', () => {})), false);
  assert.equal(graph.startAction(new BufferedAction('UNKNOWN', () => {})), false);
  assert.equal(graph.stateName, 'work');
  assert.equal(graph.hasStateTag('working'), true);
  assert.equal(graph.statemem.retained, 7);
  assert.equal(graph.startAction(new BufferedAction('STATIC', () => {})), true);
  assert.deepEqual(graph.statemem, {});
});

test('mining repeats from the loop after premine clears, preserving pending work when an early repeat is rejected', () => {
  const { graph, played } = actor();
  let hits = 0;
  const first = new BufferedAction('MINE', () => {
    hits++;
  });
  graph.pushBufferedAction(first);
  scheduler.advance(9 * FRAMES);
  const repeat = new BufferedAction('MINE', () => {
    hits++;
  });
  assert.equal(graph.pushBufferedAction(repeat), false);
  assert.equal(graph.getBufferedAction(), first);
  scheduler.advance(9 * FRAMES);
  assert.equal(hits, 1);
  assert.equal(graph.hasStateTag('premine'), false);
  assert.equal(graph.pushBufferedAction(repeat), true);
  assert.equal(graph.stateName, 'mine');
  assert.equal(played.filter(name => name === 'pickaxe_pre').length, 1);
  scheduler.advance(7 * FRAMES);
  assert.equal(hits, 2);
  scheduler.advance(10);
  assert.equal(hits, 2);
});

test('NET without a NET_tool object takes the source short-action path', () => {
  const { graph } = actor();
  let picked = 0;
  graph.pushBufferedAction(
    new BufferedAction('NET', () => {
      picked++;
    }),
  );
  assert.equal(graph.stateName, 'doshortaction');
  scheduler.advance(6 * FRAMES);
  assert.equal(picked, 1);
});

test('PICK chooses dolongaction or doshortaction from the pickable quickpick field', () => {
  const { graph } = actor();
  let picked = 0;
  const slow = new BufferedAction(
    'PICK',
    () => {
      picked++;
    },
    undefined,
    { target: taggedObject('flower_cave') },
  );
  assert.equal(graph.pushBufferedAction(slow), true);
  assert.equal(graph.stateName, 'dolongaction');
  graph.cancelAction('PICK');
  const quick = new BufferedAction(
    'PICK',
    () => {
      picked++;
    },
    undefined,
    { target: { ...taggedObject('flower'), components: { pickable: { quickpick: true } } } },
  );
  assert.equal(graph.pushBufferedAction(quick), true);
  assert.equal(graph.stateName, 'doshortaction');
  scheduler.advance(6 * FRAMES);
  assert.equal(picked, 1);
});

test('leaving a committed short action preserves its replacement buffered action', () => {
  const { graph } = actor();
  let planted = 0,
    cast = 0;
  graph.pushBufferedAction(
    new BufferedAction('PLANT', () => {
      planted++;
    }),
  );
  scheduler.advance(6 * FRAMES);
  assert.equal(planted, 1);
  const replacement = new BufferedAction(
    'CASTSPELL',
    () => {
      cast++;
    },
    undefined,
    { invobject: reskinTool },
  );
  assert.equal(graph.pushBufferedAction(replacement), true);
  assert.equal(graph.getBufferedAction(), replacement);
  assert.equal(graph.stateName, 'veryquickcastspell');
  scheduler.advance(9 * FRAMES);
  assert.equal(cast, 1);
});

test('emote admission uses source tags and cancels interrupted working actions', () => {
  const { graph } = actor();
  let mined = 0;
  graph.pushBufferedAction(
    new BufferedAction('MINE', () => {
      mined++;
    }),
  );
  assert.equal(graph.canEmote(), true); // working/premine are not source emote blockers.
  graph.requestEmote(['wave'], false);
  assert.equal(graph.getBufferedAction(), null);
  assert.equal(graph.isPerformingAction('MINE'), false);
  assert.equal(graph.canEmote(), false);
  scheduler.advance(0.5);
  assert.equal(graph.canEmote(), true);
  scheduler.advance(2);
  assert.equal(mined, 0);
  graph.requestMovement('jump');
  assert.equal(graph.pushBufferedAction(new BufferedAction('CASTSPELL', () => {})), false);
  assert.equal(graph.canEmote(), false);
});

function readingActor() {
  const log = [];
  const fx = [];
  const frames = { action_uniqueitem_pre: 8, book: 81 };
  let layerPlaying = false;
  const graph = new WilsonStateGraph(
    createEntity({
      playAnimation: clip => {
        log.push(`anim:${clip.name}`);
        return (frames[clip.key] ?? 30) * FRAMES;
      },
      playSound: (cue, event) => log.push(`sound:${event ?? cue}`),
      playNamedSound: (_name, event) => {
        layerPlaying = true;
        log.push(`layer:${event}`);
      },
      isPlayingNamedSound: () => layerPlaying,
      setNamedSoundVolume: (_name, volume) => log.push(`volume:${volume}`),
      spawnFx: (prefab, follow) => {
        const inst = {
          prefab,
          follow,
          valid: true,
          detached: false,
          events: [],
          isValid() {
            return this.valid;
          },
          remove() {
            this.valid = false;
          },
          detach() {
            this.detached = true;
          },
          pushEvent(name) {
            this.events.push(name);
          },
        };
        fx.push(inst);
        return inst;
      },
      overrideSymbol: (symbol, build, source) => log.push(`symbol:${symbol}=${build}.${source}`),
      onStateChanged() {},
    }),
  );
  const book = {
    prefab: 'book_silviculture',
    swap_build: 'swap_books',
    swap_prefix: 'book_silviculture',
    def: { fx_under_prefab: 'fx_roots_under_book', layer_sound: { frame: 17, sound: 'silviculture' } },
    hasTag: tag => tag === 'book',
  };
  return { graph, log, fx, book };
}

test('READ plays book then book2, commits at frame 50 and detaches book_fx before restoring symbols', () => {
  const { graph, log, fx, book } = readingActor();
  let reads = 0;
  assert.equal(
    graph.pushBufferedAction(
      new BufferedAction(
        'READ',
        () => {
          reads++;
          return true;
        },
        undefined,
        { invobject: book },
      ),
    ),
    true,
  );
  assert.equal(graph.stateName, 'book');
  assert.deepEqual(
    fx.map(({ prefab }) => prefab),
    ['book_fx'],
  );
  scheduler.advance(8 * FRAMES);
  assert.equal(graph.stateName, 'book2');
  assert.deepEqual(
    fx.map(({ prefab, follow }) => [prefab, follow]),
    [
      ['book_fx', undefined],
      ['fx_roots_under_book', 'swap_book_fx_under'],
    ],
  );
  scheduler.advance(49 * FRAMES);
  assert.equal(reads, 0);
  assert.equal(graph.hasStateTag('busy'), true);
  scheduler.advance(FRAMES);
  assert.equal(reads, 1);
  assert.equal(graph.hasStateTag('busy'), false);
  assert.equal(fx[0].detached, true);
  scheduler.advance(31 * FRAMES);
  assert.ok(graph.hasStateTag('idle'));
  assert.deepEqual(
    log.filter(entry => !entry.startsWith('anim:')),
    [
      'symbol:book_open=swap_books.book_silviculture_open',
      'symbol:book_closed=swap_books.book_silviculture_closed',
      'layer:silviculture',
      'sound:dontstarve/common/use_book_light',
      'sound:dontstarve/common/book_spell',
      'sound:dontstarve/common/use_book_close',
      'symbol:book_open=player_actions_uniqueitem.book_open',
      'symbol:book_closed=player_actions_uniqueitem.book_closed',
      'volume:0.5',
    ],
  );
  // The detached book_fx outlives the state; the follower roots are removed with it.
  assert.deepEqual(
    fx.map(inst => inst.isValid()),
    [true, false],
  );
});

test('a failed READ plays fail_fx, and an interrupt before the layer sound cancels it', () => {
  const failed = readingActor();
  failed.graph.pushBufferedAction(new BufferedAction('READ', () => false, undefined, { invobject: failed.book }));
  scheduler.advance(58 * FRAMES);
  assert.deepEqual(failed.fx[0].events, ['fail_fx']);

  const interrupted = readingActor();
  interrupted.graph.pushBufferedAction(
    new BufferedAction('READ', () => true, undefined, { invobject: interrupted.book }),
  );
  scheduler.advance(12 * FRAMES);
  interrupted.graph.cancelAction('READ');
  scheduler.advance(30 * FRAMES);
  assert.equal(interrupted.graph.stateName, 'idle');
  assert.equal(
    interrupted.log.some(entry => entry.startsWith('layer:') || entry.startsWith('volume:')),
    false,
  );
  assert.deepEqual(
    interrupted.fx.map(inst => inst.isValid()),
    [false, false],
  );
});

test('toolbroke interrupts work, plays the break feedback and re-equips the same tool on exit', () => {
  const { graph, entity, played, sounds } = actor();
  const spawned = [],
    equipped = [];
  mockSpawnPrefab(prefab => {
    spawned.push(prefab);
  });
  entity.components.inventory = {
    FindItem: predicate =>
      predicate({ prefab: 'bugnet', components: { equippable: {} } }) ? { prefab: 'bugnet' } : undefined,
    EquipFromInventory: item => equipped.push(item.prefab),
    IsHeavyLifting: () => false,
  };
  let netted = 0;
  graph.pushBufferedAction(
    new BufferedAction(
      'NET',
      () => {
        netted++;
      },
      () => true,
      { invobject: bugnet },
    ),
  );
  scheduler.advance(2 * FRAMES);
  graph.pushEvent('toolbroke', { tool: { prefab: 'bugnet' } });
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'toolbroke');
  assert.equal(played.at(-1), 'hit');
  assert.deepEqual(sounds.at(-1), 'dontstarve/wilson/use_break');
  assert.deepEqual(spawned, ['brokentool']);
  assert.equal(graph.hasStateTag('busy'), true);
  scheduler.advance(30 * FRAMES);
  assert.equal(netted, 0);
  assert.ok(graph.hasStateTag('idle'));
  assert.deepEqual(equipped, ['bugnet']);

  graph.pushEvent('toolbroke', { tool: { prefab: 'axe', nobrokentoolfx: true } });
  scheduler.advance(FRAMES);
  assert.deepEqual(spawned, ['brokentool']);
});

function shellActor() {
  const log = [];
  const graph = new WilsonStateGraph(
    createEntity({
      playAnimation: clip => {
        log.push(`anim:${clip.name}`);
        return 30 * FRAMES;
      },
      playSound: cue => log.push(`sound:${cue}`),
      onStateChanged: name => log.push(`state:${name}`),
    }),
  );
  return { graph, log };
}

test('armorsnurtleshell shell states hide, block hits, and yield to movement or unequip', () => {
  const { graph, log } = shellActor();
  graph.goToState('shell_enter');
  assert.equal(graph.hasStateTag('busy'), true);
  scheduler.advance(5 * FRAMES);
  assert.equal(log.includes('sound:dontstarve/movement/foley/hideshell'), false);
  scheduler.advance(2 * FRAMES);
  assert.equal(log.filter(entry => entry === 'sound:dontstarve/movement/foley/hideshell').length, 1);
  graph.pushEvent('locomote');
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'shell_enter', 'the busy entry ignores locomote');
  scheduler.advance(17 * FRAMES);
  assert.equal(graph.stateName, 'shell_idle');
  assert.equal(graph.hasStateTag('busy'), false);
  assert.equal(graph.hasStateTag('shell'), true);

  // shell_idle voices a line itself and returns true, which keeps it from the stategraph's talk state.
  graph.pushEvent('ontalk', { duration: 2 });
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'shell_idle');
  assert.equal(log.at(-1), 'sound:dontstarve/characters/wilson/talk_LP');

  graph.pushEvent('blocked');
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'shell_hit');
  assert.equal(log.at(-2), 'sound:dontstarve/wilson/hit');
  scheduler.advance(3 * FRAMES);
  assert.equal(graph.stateName, 'shell_idle');

  graph.pushEvent('blocked');
  scheduler.advance(FRAMES);
  graph.pushEvent('unequip', { eslot: 'HANDS' });
  scheduler.advance(3 * FRAMES);
  assert.equal(graph.stateName, 'idle', 'unequipping during a hit returns to idle, not the shell');

  graph.goToState('shell_idle');
  graph.pushEvent('locomote');
  scheduler.advance(FRAMES);
  assert.equal(graph.hasStateTag('shell'), false);
  graph.goToState('shell_idle');
  graph.pushEvent('unequip', { eslot: 'HANDS' });
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'item_in');
  graph.pushEvent('blocked');
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'item_in', 'blocked only matters while hiding');
});

test('death drops everything, plays the clip and holds the dead state against every later request', () => {
  const log = [];
  let passable = true;
  const entity = createEntity({
    deathHost: { dropEverything: () => log.push('drop'), isPassableAtPoint: () => passable },
    playAnimation: clip => {
      log.push(`anim:${clip.name}`);
      return 60 * FRAMES;
    },
    playSound: cue => log.push(`sound:${cue}`),
    pushPlayerEvent: (name, data) => log.push(`player:${name}:${JSON.stringify(data)}`),
    onStateChanged: name => log.push(`state:${name}`),
  });
  const graph = new WilsonStateGraph(entity);
  graph.pushEvent('death', { cause: 'unknown' });
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'death');
  assert.equal(graph.hasStateTag('dead'), true);
  assert.equal(entity.controllerEnabled, false);
  assert.deepEqual(log.slice(log.indexOf('sound:dontstarve/wilson/death')), [
    'sound:dontstarve/wilson/death',
    'sound:dontstarve/characters/maxwell/death_voice',
    'drop',
    'anim:death',
    'state:death',
  ]);

  graph.requestMovement('run');
  graph.requestOneShot('item_out');
  graph.pushEvent('unequip', { eslot: 'HANDS' });
  graph.pushEvent('death');
  scheduler.advance(120 * FRAMES);
  assert.equal(graph.stateName, 'death', 'nothing leaves the death state');
  assert.equal(log.filter(entry => entry === 'drop').length, 1);
  // SGwilson death animover: makeplayerghost with a skeleton only on passable ground.
  assert.deepEqual(
    log.filter(entry => entry.startsWith('player:')),
    ['player:makeplayerghost:{"skeleton":true}'],
  );
});

test('a ghost idles, runs, howls on appear and hit, refuses actions and never jumps', () => {
  const log = [];
  const living = new WilsonStateGraph(
    createEntity({
      playAnimation: clip => {
        log.push(`anim:${clip.name}`);
        return 30 * FRAMES;
      },
      playSound: cue => log.push(`sound:${cue}`),
      onStateChanged: name => log.push(`state:${name}`),
    }),
  );
  living.pushEvent('death');
  living.dispose();
  const graph = new WilsonStateGraph(living.inst, 'appear');
  assert.equal(graph.isGhost, true);
  assert.equal(graph.hasStateTag('dead'), false, 'SGwilsonghost has no dead state');
  assert.deepEqual(log.slice(log.indexOf('anim:appear')), [
    'anim:appear',
    'sound:dontstarve/ghost/ghost_howl',
    'state:appear',
  ]);
  scheduler.advance(40 * FRAMES);
  assert.ok(graph.hasStateTag('idle'));
  assert.equal(log.at(-2), 'anim:idle');

  graph.requestMovement('jump');
  assert.equal(graph.stateName, 'idle', 'the ghost floats');
  graph.requestMovement('run');
  assert.equal(graph.stateName, 'run');
  const idleStarts = log.filter(entry => entry === 'anim:idle').length;
  graph.requestMovement('walk');
  assert.equal(log.filter(entry => entry === 'anim:idle').length, idleStarts, 'running keeps the idle loop');
  graph.requestOneShot('eat');
  assert.equal(graph.stateName, 'walk');
  assert.equal(graph.pushBufferedAction(new BufferedAction('PICK', () => true)), false, 'no ghost action handler');

  graph.pushEvent('attacked');
  scheduler.advance(FRAMES);
  assert.equal(graph.stateName, 'hit');
  assert.equal(graph.hasStateTag('busy'), true);
  scheduler.advance(4 * FRAMES);
  assert.equal(graph.hasStateTag('busy'), false);
  scheduler.advance(40 * FRAMES);
  assert.equal(graph.stateName, 'walk', 'idle resumes the requested movement');

  const loaded = new WilsonStateGraph(createEntity({ playAnimation: () => 1 }), 'appear', true);
  assert.equal(loaded.stateName, 'idle', 'a saved ghost skips appear');
});
