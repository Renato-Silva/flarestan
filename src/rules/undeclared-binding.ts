import { basename } from 'node:path'
import { type Checker, SignatureKind, SymbolFlags, type Type, TypeFlags } from 'typescript/sync'
import { type EnvAccess, findEnvAccesses } from '../env.ts'
import { type Finding, placeOf, type Rule } from '../rule.ts'
import type { Worker } from '../worker.ts'

const name = 'undeclared-binding'

/**
 * The code uses `env.X`, but nothing in the Wrangler config creates `X`.
 *
 * A plain value could be a secret or a var set in the dashboard, which the config does not show. A
 * binding, such as a database, has to be in the config:
 *
 *                 X: T      X?: T
 *   plain value   warning   nothing, the type already says it can be missing
 *   binding       error     warning
 */
export const undeclaredBinding: Rule = {
  name,
  check(worker): Finding[] {
    const findings: Finding[] = []
    const seen = new Set<string>()

    for (const access of findEnvAccesses(worker.files, worker.checker)) {
      if (worker.bindings.has(access.name) || seen.has(access.name)) continue
      const problem = describe(access, worker)
      if (!problem) continue
      seen.add(access.name) // one missing binding is one problem, however often it is used

      findings.push({
        rule: name,
        ...problem,
        ...placeOf(access.node, access.file),
      })
    }
    return findings
  },
}

function describe(
  access: EnvAccess,
  { checker, config }: Worker,
): Pick<Finding, 'severity' | 'message'> | undefined {
  const property = checker.getPropertyOfType(access.env, access.name)
  if (!property) return undefined // not in `Env` either: TypeScript reports that itself

  const declared = checker.getTypeOfSymbol(property)
  const type = checker.getNonNullableType(declared)
  const optional = (property.flags & SymbolFlags.Optional) !== 0 || allowsUndefined(declared)
  const missing = `env.${access.name} is not in ${basename(config.path)}`

  if (isPlain(type, checker)) {
    if (optional) return undefined
    const hint = isString(type) ? `. If it is a secret, ${config.secretAdvice.declare}` : ''
    return { severity: 'warning', message: missing + hint }
  }
  if (optional) return { severity: 'warning', message: missing }
  return {
    severity: 'error',
    message: `${missing}. If it can be missing, say so in its type: ${access.name}?`,
  }
}

/** Something a var can hold: text, numbers, booleans and JSON. Bindings have methods. */
function isPlain(type: Type, checker: Checker): boolean {
  if (type.isUnionType()) return type.getTypes().every((part) => isPlain(part, checker))
  if (type.flags & (TypeFlags.Primitive | TypeFlags.Any | TypeFlags.Unknown)) return true
  if (/^(Readonly)?Array$/.test(type.getSymbol()?.name ?? '')) return true // has methods too

  const properties = checker.getTypeOfSymbol(checker.getPropertiesOfType(type))
  return !properties.some(
    (property) =>
      checker.getSignaturesOfType(checker.getNonNullableType(property), SignatureKind.Call).length,
  )
}

/** `X: string | undefined` says the same as `X?: string`. */
function allowsUndefined(type: Type): boolean {
  if (type.isUnionType()) return type.getTypes().some(allowsUndefined)
  return (type.flags & TypeFlags.Undefined) !== 0
}

function isString(type: Type): boolean {
  if (type.isUnionType()) return type.getTypes().every(isString)
  return (type.flags & TypeFlags.StringLike) !== 0
}
