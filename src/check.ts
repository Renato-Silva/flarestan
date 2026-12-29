import type { Finding, Rule } from './rule.ts'
import { rules as allRules } from './rules/index.ts'
import { withWorker } from './worker.ts'

export function check(dir: string, rules: Rule[] = allRules): Finding[] {
  return withWorker(dir, (worker) => rules.flatMap((rule) => rule.check(worker)))
}
