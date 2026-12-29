import { applyIgnores } from './ignore.ts'
import type { Finding, Rule } from './rule.ts'
import { rules as allRules } from './rules/index.ts'
import { withWorker } from './worker.ts'

export function check(dir: string, rules: Rule[] = allRules): Finding[] {
  const names = (list: Rule[]) => list.map((rule) => rule.name)
  return withWorker(dir, (worker) => {
    const findings = rules.flatMap((rule) => rule.check(worker))
    return applyIgnores(findings, worker, names(rules), names(allRules))
  })
}
