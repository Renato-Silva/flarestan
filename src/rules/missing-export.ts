import type { SourceFile } from 'typescript/ast'
import {
  type Checker,
  SignatureKind,
  type Symbol as TsSymbol,
  type Type,
  TypeFlags,
} from 'typescript/sync'
import type { ConfigVariant } from '../config.ts'
import { type Finding, placeInConfig, type Rule } from '../rule.ts'

const name = 'missing-export'

/** The config expects a handler or a class that the Worker's main file does not export. */
export const missingExport: Rule = {
  name,
  check(worker): Finding[] {
    const findings = new Map<string, Finding>() // by message: environments repeat each other

    for (const variant of worker.config.variants) {
      // Plain JavaScript or a build output: nothing to compare with.
      if (!worker.main || variant.main !== worker.main.fileName) continue

      for (const { near, message } of missing(variant, worker.main, worker.checker)) {
        findings.set(message, {
          rule: name,
          severity: 'error',
          message,
          ...placeInConfig(near, worker),
        })
      }
    }
    return [...findings.values()]
  },
}

function missing(config: ConfigVariant, main: SourceFile, checker: Checker) {
  const module = checker.getSymbolAtLocation(main)
  const exports = module ? checker.getExportsOfModule(module) : []
  const isExported = (name: string) => exports.some((symbol) => symbol.name === name)

  return [
    ...config.handlers
      .filter((handler) => !hasHandler(exports, handler.name, checker))
      .map(({ name, what, near }) => ({
        near,
        message: `The config has ${what}, but the default export has no ${name}() handler`,
      })),
    ...config.exports
      .filter((needed) => !isExported(needed.name))
      .map(({ name, what, near }) => ({
        near,
        message: `${what} ${name} is not exported from the main file`,
      })),
  ]
}

function hasHandler(exports: readonly TsSymbol[], handler: string, checker: Checker): boolean {
  const symbol = exports.find((s) => s.name === 'default')
  if (!symbol) return false

  const type = checker.getTypeOfSymbol(symbol)
  if (type.flags & TypeFlags.Any) return true // no way to know
  return [type, ...instances(type, checker)].some((t) => checker.getPropertyOfType(t, handler))
}

/** For `export default class extends WorkerEntrypoint`, the handlers are on the instance. */
function instances(type: Type, checker: Checker): Type[] {
  return checker
    .getSignaturesOfType(type, SignatureKind.Construct)
    .map((signature) => checker.getReturnTypeOfSignature(signature))
}
