import { isRequestData, readGlobalWrite } from '../analysis.ts'
import { type Finding, placeOf, type Rule, visitAll } from '../rule.ts'

const name = 'request-data-in-global'

/**
 * Data from a request is stored in a module-level variable. One isolate serves many requests, so
 * another user's request can read it.
 */
export const requestDataInGlobal: Rule = {
  name,
  check(worker): Finding[] {
    const findings: Finding[] = []
    const { checker } = worker

    visitAll(worker, (node, file) => {
      const write = readGlobalWrite(node, checker)
      if (!write) return
      // An entry under the request's own key is a cache, not a leak.
      if (write.key && isRequestData(write.key, checker)) return
      if (!write.values.some((value) => isRequestData(value, checker))) return

      findings.push({
        rule: name,
        severity: write.how === 'add' ? 'warning' : 'error',
        message: `Request data is stored in the global "${write.global}", where other requests can read it`,
        ...placeOf(node, file),
      })
    })
    return findings
  },
}
