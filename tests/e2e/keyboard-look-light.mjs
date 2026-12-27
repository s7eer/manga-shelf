// The places of keyboard-only.mjs, only looking, in each light design: White and Paper.
import { runLook } from './keyboard-look-walk.mjs'

await runLook([
  { name: 'white', design: 'white' },
  { name: 'paper', design: 'paper' }
])
