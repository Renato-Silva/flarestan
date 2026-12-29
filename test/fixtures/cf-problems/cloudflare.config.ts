import { bindings, defineConfig, exports, triggers } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

export default defineConfig((ctx) => ({
  worker: {
    name: 'cf-problems',
    compatibilityDate: '2026-10-01',
    entrypoint,
    triggers: [
      triggers.scheduled({ schedule: '0 * * * *' }),
      triggers.queue({ name: 'jobs' }),
      triggers.email({ addresses: ['a@example.com'] }),
    ],
    env: {
      USED: bindings.kv(),
      MY_UNUSED: bindings.kv(),
      UNUSED: bindings.kv(),
      API_KEY: bindings.text('hunter2'),
      // flarestan-ignore-next-line secret-in-vars -- DEMO_TOKEN is public
      DEMO_TOKEN: bindings.text('demo'),
      SECRET: bindings.secret(),
      STAGING: ctx.mode === 'staging' && bindings.kv(),
      PREVIEW: ctx.isPreview && bindings.kv(),
      SELF: bindings.durableObject({ worker: 'cf-problems', exportName: 'Lobby' }),
      OTHER: bindings.durableObject({ worker: 'other', exportName: 'Elsewhere' }),
    },
    exports: {
      Room: exports.durableObject({ storage: 'sqlite' }),
      Old: exports.durableObject({ state: 'deleted' }),
      Signup: exports.workflow({ name: 'signup' }),
    },
  },
}))
