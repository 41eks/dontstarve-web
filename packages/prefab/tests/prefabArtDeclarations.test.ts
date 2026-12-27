import { expect, it } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { PrefabInstance, type PrefabEntityDefinition } from '../src/prefabInstance';

const animated = () => new PrefabInstance('animated', new SpriteState({ name: 'idle' }));
const assets = { animationArchive: 'grass.zip', buildArchives: ['grass1.zip'], bank: 'grass' };

it('pairs each definition with archive art or none', () => {
  const definitions: PrefabEntityDefinition<PrefabInstance>[] = [{ fn: animated, assets }, { fn: animated }];
  // @ts-expect-error Instanced-batch options belong to archive art.
  const optionsWithoutArchive: PrefabEntityDefinition<PrefabInstance> = {
    fn: animated,
    assetOptions: { staticBillboard: true },
  };
  expect([definitions.length, optionsWithoutArchive].length).toBe(2);
});
