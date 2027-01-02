import { creaturePetrifies, gargoyle } from './gargoyle-profile.mjs';

/** The row of gargoyles.lua's `data` for gargoyle_werepigatk, and what a moonpig leaves behind. */
export default gargoyle({ name: 'werepig', anim: 'atk', named: true }, creaturePetrifies('werepig', 42));
