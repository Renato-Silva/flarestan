import { readFileSync, realpathSync } from 'node:fs'
import { findPackageJSON } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ParsedWorkerConfig } from '@cloudflare/config'
import type { Config, ConfigNeed, ConfigVariant } from './config.ts'

type Loader = typeof import('@cloudflare/config')

const HANDLERS: Record<string, string> = {
  scheduled: 'a scheduled trigger',
  queue: 'a queue trigger',
  email: 'an email trigger',
}
const EXPORTS: Record<string, string> = {
  'durable-object': 'Durable Object class',
  workflow: 'Workflow class',
  worker: 'Worker entrypoint',
}

/**
 * Loads `cloudflare.config.ts` with the loader of the project's own `cf`. This runs the config, but
 * not the Worker: the loader only gives the path of the entrypoint.
 */
export async function loadCloudflareConfig(path: string, modes: string[]): Promise<Config> {
  const loader = await importLoader(path)
  const { config } = await loader.loadConfig(path).catch((error) => {
    throw new Error(`${path} could not be loaded: ${error.message}`, { cause: error })
  })

  // The config can depend on these. A binding that only one of them has still counts.
  const contexts = [
    { mode: undefined, isPreview: false },
    ...['development', 'production', ...modes].map((mode) => ({ mode, isPreview: false })),
    { mode: 'production', isPreview: true },
  ]
  const variants: ConfigVariant[] = []
  const errors: unknown[] = []
  for (const context of contexts) {
    try {
      const result = await loader.resolveAndParseConfig(config, context)
      if (!result.success) {
        const { issues } = result.error
        throw new loader.ConfigValidationError({ configPath: path, issues })
      }
      if (result.data.worker) variants.push(toVariant(result.data.worker, dirname(path)))
    } catch (error) {
      errors.push(error)
    }
  }
  // A config may refuse some modes, but not all of them, and not one that was asked for.
  if (variants.length === 0 || (modes.length > 0 && errors.length > 0)) {
    throw errors[0] ?? new Error(`${path} has no worker to check`)
  }
  return {
    path,
    text: readFileSync(path, 'utf8'),
    variants,
    secretAdvice: {
      declare: 'declare it with bindings.secret()',
      replaceVar: () => 'Use: bindings.secret()',
    },
  }
}

/** `cf` depends on `@cloudflare/config`, which the project itself may not be able to import. */
async function importLoader(configPath: string): Promise<Loader> {
  const cf = findPackage('cf', configPath)
  const found =
    (cf && findPackage('@cloudflare/config', cf)) ?? findPackage('@cloudflare/config', configPath)
  if (!found) {
    throw new Error('cf is needed to read cloudflare.config.ts. Run: npm install --save-dev cf')
  }
  const { exports, version } = JSON.parse(readFileSync(found, 'utf8'))
  if (/^0\./.test(version)) throw new Error('Flarestan needs cf 1.0 or newer')
  return import(pathToFileURL(join(dirname(found), exports['.'].import)).href)
}

function findPackage(name: string, from: string): string | undefined {
  try {
    const found = findPackageJSON(name, pathToFileURL(from))
    return found && realpathSync(found) // pnpm links packages
  } catch {
    return undefined
  }
}

function toVariant(worker: ParsedWorkerConfig, root: string): ConfigVariant {
  const env = Object.entries(worker.env ?? {})
  const vars = env.flatMap(([name, binding]) =>
    (binding.type === 'text' || binding.type === 'json') && 'value' in binding
      ? [[name, binding.value]]
      : [],
  )
  return {
    main: entrypointPath(worker.entrypoint, root),
    hasBuild: false,
    bindings: env.map(([name]) => name),
    vars: Object.fromEntries(vars),
    handlers: (worker.triggers ?? []).flatMap(({ type }) => {
      const what = HANDLERS[type]
      return what ? [{ name: type, what, near: `triggers.${type}` }] : []
    }),
    exports: neededExports(worker),
  }
}

function neededExports(worker: ParsedWorkerConfig): ConfigNeed[] {
  const own = Object.entries(worker.exports ?? {})
    // Not a class that was deleted, renamed or moved to another Worker.
    .filter(([, e]) => !('state' in e) || e.state === undefined || e.state === 'created')
    .map(([name, { type }]) => ({ name, type }))
  // Bindings to this same Worker.
  const bound = Object.values(worker.env ?? {}).flatMap((binding) => {
    if (!('worker' in binding) || binding.worker !== worker.name) return []
    const name = 'exportName' in binding ? binding.exportName : undefined
    return typeof name === 'string' ? [{ name, type: binding.type }] : []
  })
  return [...own, ...bound].flatMap(({ name, type }) => {
    const what = EXPORTS[type]
    return what ? [{ name, what, near: name }] : []
  })
}

/** Not a virtual module or a package, which a framework's build turns into a file. */
function entrypointPath(entrypoint: string | undefined, root: string): string | undefined {
  if (!entrypoint || isAbsolute(entrypoint)) return entrypoint
  return /^\.{1,2}\//.test(entrypoint) ? resolve(root, entrypoint) : undefined
}
