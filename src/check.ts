import { applyIgnores } from './ignore.ts'
import type { Finding, Rule } from './rule.ts'
import { rules as allRules } from './rules/index.ts'
import { type Worker, withWorker } from './worker.ts'

/** @param modes More modes to evaluate `cloudflare.config.ts` with. */
export function check(
  dir: string,
  rules: Rule[] = allRules,
  modes: string[] = [],
): Promise<Finding[]> {
  const names = (list: Rule[]) => list.map((rule) => rule.name)
  const run = (worker: Worker) => {
    const findings = rules.flatMap((rule) => rule.check(worker))
    return applyIgnores(findings, worker, names(rules), names(allRules))
  }
  return withWorker(dir, run, modes)
}
