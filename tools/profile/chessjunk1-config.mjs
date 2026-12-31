import { chessjunkProfile } from './chessjunk-profile.mjs';
import { chessjunkScenes } from './chessjunk-scenes.mjs';

/** The scenes of all three styles: each hammered one has its own scion. */
export default chessjunkProfile(1, { scenes: chessjunkScenes });
