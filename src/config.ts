import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadCloudflareConfig } from './config-cloudflare.ts'
import { loadWranglerConfig } from './config-wrangler.ts'

/** The config of a Worker, whichever format it is written in. */
export interface Config {
  path: string
  /** The source text, to find the line that a finding is about. */
  text: string
  /** The config for each environment or mode it can be used with. The first is the default. */
  variants: ConfigVariant[]
  /** How to declare a secret in this format. */
  secretAdvice: { declare: string; replaceVar: (name: string) => string }
}

export interface ConfigVariant {
  /** Absolute path of the Worker's main file. */
  main: string | undefined
  /** Whether the config has a command that makes the main file. */
  hasBuild: boolean
  /** Every name the config puts on `env`: bindings, vars and secrets. */
  bindings: string[]
  /** The bindings that hold plain text or JSON. */
  vars: Record<string, unknown>
  /** What the default export has to handle. */
  handlers: ConfigNeed[]
  /** What the main file has to export by name. */
  exports: ConfigNeed[]
}

export interface ConfigNeed {
  /** The handler or export. */
  name: string
  /** What needs it, such as `crons` or `Durable Object class`. */
  what: string
  /** The text in the config that a finding should point at. */
  near: string
}

const WRANGLER_FILES = ['wrangler.json', 'wrangler.jsonc', 'wrangler.toml']

/**
 * Loads `cloudflare.config.ts` or the Wrangler config in `root`. If both are there, the project is
 * moving to the first one, and tools that read it ignore the other.
 *
 * @param modes More modes to evaluate `cloudflare.config.ts` with.
 */
export async function loadConfig(root: string, modes: string[]): Promise<Config> {
  const cloudflare = join(root, 'cloudflare.config.ts')
  if (existsSync(cloudflare)) return loadCloudflareConfig(cloudflare, modes)

  const wrangler = WRANGLER_FILES.map((name) => join(root, name)).find(existsSync)
  if (wrangler) return loadWranglerConfig(wrangler)
  throw new Error(`No cloudflare.config.ts or Wrangler config found in ${root}`)
}
