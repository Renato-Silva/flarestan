import { readFileSync } from 'node:fs'
import type { Unstable_Config } from 'wrangler'
import type { Config, ConfigVariant } from './config.ts'

/** Loads `wrangler.json`, `wrangler.jsonc` or `wrangler.toml` with the project's Wrangler. */
export async function loadWranglerConfig(path: string): Promise<Config> {
  const wrangler = await importWrangler()
  const read = (env?: string) =>
    wrangler.unstable_readConfig({ config: path, env }, { hideWarnings: true })
  const config = read()
  const environments = (config.definedEnvironments ?? []).map((env) => read(env))

  return {
    path,
    text: readFileSync(path, 'utf8'),
    variants: [config, ...environments].map((variant) => {
      const bindings = wrangler.unstable_convertConfigBindingsToStartWorkerBindings(variant)
      return toVariant(variant, Object.keys(bindings ?? {}))
    }),
    secretAdvice: {
      declare: 'list it in secrets.required',
      replaceVar: (name) => `Use: wrangler secret put ${name}`,
    },
  }
}

async function importWrangler() {
  try {
    return await import('wrangler')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND') throw error
    throw new Error('Wrangler is needed to read this config. Run: npm install --save-dev wrangler')
  }
}

function toVariant(config: Unstable_Config, bindings: string[]): ConfigVariant {
  const handlers = [
    { name: 'scheduled', what: 'crons', used: config.triggers.crons?.length },
    { name: 'queue', what: 'consumers', used: config.queues.consumers?.length },
  ]
  const classes = [
    ...config.durable_objects.bindings.map((b) => ({ what: 'Durable Object class', ...b })),
    ...config.workflows.map((w) => ({ what: 'Workflow class', ...w })),
  ]
  return {
    main: config.main,
    hasBuild: config.build.command !== undefined,
    bindings: [...bindings, ...Object.keys(config.vars), ...(config.secrets?.required ?? [])],
    vars: config.vars,
    handlers: handlers
      .filter(({ used }) => used)
      .map(({ name, what }) => ({ name, what, near: what })),
    exports: classes
      .filter((c) => c.class_name && (!c.script_name || c.script_name === config.name))
      .map(({ class_name: name = '', what }) => ({ name, what, near: name })),
  }
}
