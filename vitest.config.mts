import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The time a test may take before it counts as hanging: five seconds, as is usual, are too few on a busy computer.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30_000, hookTimeout: 30_000 }
})
