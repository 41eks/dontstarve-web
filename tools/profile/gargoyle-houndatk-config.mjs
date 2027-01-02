import { creaturePetrifies, gargoyle } from './gargoyle-profile.mjs';

/** The row of gargoyles.lua's `data` for gargoyle_houndatk, and what a moonhound leaves behind. */
export default gargoyle({ name: 'hound', anim: 'atk', named: false }, creaturePetrifies('hound', 42));
