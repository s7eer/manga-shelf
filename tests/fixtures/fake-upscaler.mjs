// Stand-in for realesrgan-ncnn-vulkan.exe in unit tests. It never touches the GPU.
// Run by node (the engine's `executableArgs` test seam), it accepts the same
// flags, streams fake progress to stderr and writes the output file.
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'

const args = process.argv.slice(2)
const flag = (name) => {
  const index = args.indexOf(name)
  return index === -1 ? null : args[index + 1]
}

const input = flag('-i')
const output = flag('-o')
if (!input || !output) {
  console.error('Usage: fake-upscaler -i <input> -o <output>')
  process.exit(2)
}

const name = basename(input).toLowerCase()
const slow = name.startsWith('slow')
const fail = name.startsWith('bad')

console.error('[0 Fake Vulkan GPU]  queueC=2[8]  queueG=0[16]  queueT=1[2]')
writeFileSync(output, 'partial')

const steps = slow ? Array.from({ length: 40 }, (_, index) => ((index + 1) / 40) * 100) : [0, 25, 50, 75, 100]
let step = 0

const tick = () => {
  if (step >= steps.length) {
    if (fail) {
      console.error('fake-upscaler: could not decode page')
      process.exit(1)
    }
    writeFileSync(output, readFileSync(input))
    process.exit(0)
  }
  console.error(`${steps[step].toFixed(2)}%\r`)
  step += 1
  setTimeout(tick, slow ? 100 : 5)
}

tick()
