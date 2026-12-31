import { campfirefirePrefabs } from './campfirefire';
import { characterFirePrefabs } from './character_fire';
import { firePrefabs } from './fire';
import { nightlightFlamePrefabs } from './nightlight_flame';
import { definePrefabIds } from './prefabRegistration';
import { smokePlantPrefabs } from './smoke_plant';

/** What Burnable spawns on what burns (AddBurnFX) or smolders. */
export function burnFxPrefabs() {
  return {
    ...firePrefabs(),
    ...characterFirePrefabs(),
    ...campfirefirePrefabs(),
    ...nightlightFlamePrefabs(),
    ...smokePlantPrefabs(),
  };
}

export const burnFxRegistration = {
  create: burnFxPrefabs,
  families: { burnFx: definePrefabIds([]) },
};
