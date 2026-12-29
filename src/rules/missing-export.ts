import type { SourceFile } from 'typescript/ast'
import {
  type Checker,
  SignatureKind,
  type Symbol as TsSymbol,
  type Type,
  TypeFlags,
} from 'typescript/sync'
import type { Unstable_Config } from 'wrangler'
import { type Finding, placeInConfig, type Rule } from '../rule.ts'
import type { Worker } from '../worker.ts'

const name = 'missing-export'

/** The config expects a handler or a class that the Worker's main file does not export. */
export const missingExport: Rule = {
  name,
  check(worker): Finding[] {
    const findings = new Map<string, Finding>() // by message: environments repeat each other

    for (const config of worker.configs) {
      // Plain JavaScript or a build output: nothing to compare with.
      if (!worker.main || config.main !== worker.main.fileName) continue

      for (const { near, message } of missing(config, worker.main, worker.checker)) {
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

/** `near` is the text in the config that the finding should point at. */
function missing(config: Unstable_Config, main: SourceFile, checker: Worker['checker']) {
  const problems: { near: string; message: string }[] = []
  const module = checker.getSymbolAtLocation(main)
  const exports = module ? checker.getExportsOfModule(module) : []

  const handlers = [
    { handler: 'scheduled', near: 'crons', used: config.triggers.crons?.length },
    { handler: 'queue', near: 'consumers', used: config.queues.consumers?.length },
  ]
  for (const { handler, near, used } of handlers) {
    if (used && !hasHandler(exports, handler, checker)) {
      const message = `The config has ${near}, but the default export has no ${handler}() handler`
      problems.push({ near, message })
    }
  }

  const classes = [
    ...config.durable_objects.bindings.map((b) => ({ kind: 'Durable Object', ...b })),
    ...config.workflows.map((w) => ({ kind: 'Workflow', ...w })),
  ]
  for (const { kind, class_name, script_name } of classes) {
    if (!class_name || (script_name && script_name !== config.name)) continue
    if (!exports.some((symbol) => symbol.name === class_name)) {
      const message = `${kind} class ${class_name} is not exported from the main file`
      problems.push({ near: class_name, message })
    }
  }
  return problems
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
