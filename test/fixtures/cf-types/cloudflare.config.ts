import { bindings, defineConfig, exports, triggers } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'cf-types',
    compatibilityDate: '2026-10-01',
    entrypoint,
    triggers: [triggers.scheduled({ schedule: '0 * * * *' })],
    env: { GREETING: bindings.text('Hello'), API_KEY: bindings.secret() },
    exports: { Room: exports.durableObject({ storage: 'sqlite' }) },
  },
})
