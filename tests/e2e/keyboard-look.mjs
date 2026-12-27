// The places of keyboard-only.mjs, only looking: at 125 % and 150 % of Windows, and in the contrast theme of Windows.
// The light designs are looked at in keyboard-look-light.mjs, so that each suite stays under three minutes.
import { runLook } from './keyboard-look-walk.mjs'

await runLook([
  { name: '125', scale: 1.25 },
  { name: '150', scale: 1.5 },
  { name: 'contrast', forced: true }
])
