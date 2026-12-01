import { readBankClips } from './anim-bin.mjs';
import { clipCatalog } from './clip-scan.mjs';

export function recorded(recording, target, method, kind = 'call', entity = recording.entity) {
  return recording.operations.filter(
    op => op.entity === entity && op.target === target && op.name === method && op.kind === kind,
  );
}

export function args(recording, target, method, kind) {
  const calls = recorded(recording, target, method, kind);
  if (calls.length !== 1) {
    throw new Error(`Expected one ${target}.${method} in ${recording.scenario.name}, got ${calls.length}`);
  }
  return calls[0].args;
}

function facings(recording, entity = recording.entity) {
  const modes = { SetNoFaced: 1, SetFourFaced: 4, SetEightFaced: 8 };
  const change = recording.operations.findLast(
    op => op.entity === entity && op.target === 'Transform' && Object.hasOwn(modes, op.name),
  );
  return change ? modes[change.name] : 1;
}

export function presentation(recording) {
  const [bank] = args(recording, 'AnimState', 'SetBank');
  const [build] = args(recording, 'AnimState', 'SetBuild');
  const [clip, loop] = args(recording, 'AnimState', 'PlayAnimation');
  const [size] = args(recording, 'components.floater', 'SetSize');
  const [verticalOffset] = args(recording, 'components.floater', 'SetVerticalOffset');
  const [scale] = args(recording, 'components.floater', 'SetScale');
  const [bankSwap, floatIndex, swap] = args(recording, 'components.floater', 'SetBankSwapOnFloat');
  if (!bankSwap || !swap.sym_build) {
    throw new Error('Expected the item floating bank swap');
  }
  return {
    bank,
    build,
    facings: facings(recording),
    clip,
    loop: loop ?? false,
    tags: recorded(recording, 'inst', 'AddTag').map(op => op.args[0]),
    floater: {
      size,
      verticalOffset,
      scale,
      bankSwap: { floatIndex, build: swap.sym_build, symbol: swap.sym_name ?? swap.sym_build },
    },
  };
}

export function floatingConfig(recording, floater) {
  const [bank, clip] = args(recording, 'AnimState', 'SetBankAndPlayAnimation');
  const [frame] = args(recording, 'AnimState', 'SetFrame');
  if (frame !== Math.abs(floater.bankSwap.floatIndex)) {
    throw new Error('Unexpected item float frame');
  }
  const findClips = (archive, bank, plays, facings) => {
    const catalog = clipCatalog({
      plays,
      bankClips: readBankClips(new URL(`../../public/dst/data/anim/${archive}`, import.meta.url), bank),
      facings,
    });
    if (Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
      throw new Error(`Missing clips in ${archive} bank ${bank}`);
    }
    return catalog.clips;
  };
  const play = (op, clip) => ({ clip, ...op.source, within: op.name });
  const archive = 'floating_items.zip';
  const bankChange = recorded(recording, 'AnimState', 'SetBankAndPlayAnimation')[0];
  const clips = findClips(archive, bank, [play(bankChange, clip)], facings(recording));
  const [symbol, , source, , fallback] = args(recording, 'AnimState', 'OverrideItemSkinSymbol');
  if (source !== floater.bankSwap.symbol || fallback !== floater.bankSwap.build) {
    throw new Error('Floating and held swap builds differ');
  }

  const effects = recording.operations
    .filter(op => op.target === 'global' && op.name === 'SpawnPrefab')
    .map(op => {
      const [prefab, { entity }] = op.args;
      const calls = (target, name) => recorded(recording, target, name, 'call', entity);
      const [[bank], [build]] = ['SetBank', 'SetBuild'].map(name => calls('AnimState', name)[0].args);
      const archive = `${build}.zip`;
      const plays = calls('AnimState', 'PlayAnimation');
      const [clip, loop] = plays.at(-1).args;
      if (!loop || calls('entity', 'SetParent')[0]?.args[0].entity !== recording.entity) {
        throw new Error(`Expected the looping ${prefab} to be parented to the item`);
      }
      return {
        prefab,
        archive,
        bank,
        clip,
        loop,
        tags: calls('inst', 'AddTag').map(op => op.args[0]),
        tint: calls('AnimState', 'SetOceanBlendParams')[0].args[0],
        sortLayer: calls('AnimState', 'SetLayer').length ? 0 : 2,
        clips: findClips(
          archive,
          bank,
          plays.map(op => play(op, op.args[0])),
          facings(recording, entity),
        ),
      };
    });
  if (effects.length !== 2) {
    throw new Error('Expected both floating item ripples');
  }
  return { archive, bank, clip, symbol, clips, effects };
}
