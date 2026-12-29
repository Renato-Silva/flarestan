import { type Finding, placeInConfig, type Rule } from '../rule.ts'

const name = 'secret-in-vars'

const SECRET_NAME =
  /(^|_)(SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIALS?|API_?KEY|PRIVATE_KEY|ACCESS_KEY|SECRET_KEY)$/i
const PUBLIC_NAME = /(^|_)(PUBLIC|PUBLISHABLE)_/i
const SECRET_VALUE = /-----BEGIN [A-Z ]*PRIVATE KEY-----|:\/\/[^/\s:@]+:[^/\s@]+@/

/** A var looks like a secret. Vars are plain text, in git and in the dashboard. */
export const secretInVars: Rule = {
  name,
  check(worker): Finding[] {
    const findings = new Map<string, Finding>()
    for (const { vars } of worker.config.variants) {
      for (const [key, value] of Object.entries(vars)) {
        if (typeof value !== 'string' || value === '') continue
        const named = SECRET_NAME.test(key) && !PUBLIC_NAME.test(key)
        if (!named && !SECRET_VALUE.test(value)) continue
        findings.set(key, {
          rule: name,
          severity: 'warning',
          message: `The var ${key} looks like a secret, and vars are plain text. ${worker.config.secretAdvice.replaceVar(key)}`,
          ...placeInConfig(key, worker),
        })
      }
    }
    return [...findings.values()]
  },
}
