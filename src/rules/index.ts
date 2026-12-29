import type { Rule } from '../rule.ts'
import { globalScopeIo } from './global-scope-io.ts'
import { immutableHeaders } from './immutable-headers.ts'
import { missingExport } from './missing-export.ts'
import { requestDataInGlobal } from './request-data-in-global.ts'
import { secretInVars } from './secret-in-vars.ts'
import { sharedIoObject } from './shared-io-object.ts'
import { sharedPromise } from './shared-promise.ts'
import { sqlInterpolation } from './sql-interpolation.ts'
import { uncheckedMain } from './unchecked-main.ts'
import { undeclaredBinding } from './undeclared-binding.ts'
import { unfinishedWork } from './unfinished-work.ts'
import { unusedBinding } from './unused-binding.ts'

/** Every rule, in the order they run. */
export const rules: Rule[] = [
  undeclaredBinding,
  unusedBinding,
  missingExport,
  uncheckedMain,
  secretInVars,
  requestDataInGlobal,
  sharedIoObject,
  sharedPromise,
  unfinishedWork,
  globalScopeIo,
  immutableHeaders,
  sqlInterpolation,
]

/** The rules with these names, or all of them if there are no names. */
export function selectRules(names: string[]): Rule[] {
  const unknown = names.filter((name) => !rules.some((rule) => rule.name === name))
  if (unknown.length > 0) {
    const known = rules.map((rule) => rule.name).join(', ')
    throw new Error(`Unknown rule: ${unknown.join(', ')}. Available rules: ${known}`)
  }
  return names.length > 0 ? rules.filter((rule) => names.includes(rule.name)) : rules
}
