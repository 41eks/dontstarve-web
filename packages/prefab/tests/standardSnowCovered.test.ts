import { expect, it } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_LARGE, LunarHailBuildup } from '../../componets/src/lunarhailbuildup';
import { PrefabInstance } from '../src/prefabInstance';
import {
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  RemoveLunarHailBuildup,
  SetLunarHailBuildupAmountLarge,
} from '../src/standardcomponents';

it('MakeSnowCovered adds the lunar hail buildup on the bound scheduler, which the amount setters and removal reach', () => {
  const scheduler = new GameTimeScheduler();
  const inst = new PrefabInstance('snowy', new SpriteState({ name: 'idle' }));
  // Without a world the buildup has no scheduler to decay on.
  expect(() => MakeSnowCovered(inst)).toThrow('snowy has no world scheduler');

  inst.BindScheduler(scheduler);
  MakeSnowCoveredPristine(inst);
  MakeSnowCovered(inst);
  expect(inst.hasTag('SnowCovered')).toBe(true);
  const buildup = inst.components.lunarhailbuildup;
  expect(buildup).toBeInstanceOf(LunarHailBuildup);
  expect(inst.sprite.sprite.value).toMatchObject({
    snowCovered: true,
    lunarHailBuildup: { buildup: 'lunarhail_buildup', snowyBuildup: 'lunarhail_snow_buildup' },
  });

  SetLunarHailBuildupAmountLarge(inst);
  expect(buildup!.moonglassamount).toBe(LUNARHAIL_BUILDUP_MOONGLASS_AMOUNT_LARGE);

  RemoveLunarHailBuildup(inst);
  expect(inst.components.lunarhailbuildup).toBeUndefined();
  // The setters check for the component, as the source's do.
  SetLunarHailBuildupAmountLarge(inst);
  scheduler.dispose();
});
