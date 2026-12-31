import { chessjunkProfile } from './chessjunk-profile.mjs';

/** Junk(2) is Junk(1) but for the number of its clips: BasePile gives both the same callbacks, and a bomb the same end. */
export default chessjunkProfile(2, { standardSceneReferences: { blast: 'chessjunk1' } });
