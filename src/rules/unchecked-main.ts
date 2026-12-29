import { existsSync } from 'node:fs'
import { dirname, relative } from 'node:path'
import { type Finding, placeInConfig, type Rule } from '../rule.ts'

const name = 'unchecked-main'

// Folders that tools write to, such as `dist`, `.output` and `.svelte-kit`.
const GENERATED = /(^|[\\/])(dist|build|out|node_modules|\.[^\\/.][^\\/]*)[\\/]/

/**
 * The main file is JavaScript that the TypeScript project does not include, so no rule looks at it.
 * TypeScript files do not get here: `withWorker` fails for those. A build output is fine, because
 * the code it is made from is what has to be checked.
 */
export const uncheckedMain: Rule = {
  name,
  check(worker): Finding[] {
    const [config] = worker.config.variants
    if (worker.main || !config?.main || config.hasBuild || !existsSync(config.main)) return []

    const main = relative(dirname(worker.config.path), config.main)
    if (GENERATED.test(main)) return []
    return [
      {
        rule: name,
        severity: 'warning',
        message: `${main} is not checked, because tsconfig.json does not include it. Add it there, with "allowJs": true`,
        ...placeInConfig(main, worker),
      },
    ]
  },
}
