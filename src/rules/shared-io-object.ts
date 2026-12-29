import {
  isNewExpression,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isShorthandPropertyAssignment,
  type Node,
} from 'typescript/ast'
import type { Checker, Type } from 'typescript/sync'
import { isKeptPerRequest, readGlobalWrite } from '../analysis.ts'
import { type Finding, placeOf, type Rule, visitAll } from '../rule.ts'
import { hasEmptyBody } from './global-scope-io.ts'

const name = 'shared-io-object'
const IO_TYPES = new Set(['Response', 'ReadableStream'])

/**
 * A response or stream is stored in a module-level variable. It belongs to the request that made
 * it: reading its body in another request throws "Cannot perform I/O on behalf of a different
 * request".
 */
export const sharedIoObject: Rule = {
  name,
  check(worker): Finding[] {
    const findings: Finding[] = []
    visitAll(worker, (node, file) => {
      const write = readGlobalWrite(node, worker.checker)
      if (!write || isKeptPerRequest(write, worker.checker)) return
      const type = write.values.map((value) => ioType(value, worker.checker)).find(Boolean)
      if (!type) return
      findings.push({
        rule: name,
        severity: 'error',
        message: `A ${type} is stored in the global "${write.global}". Its body can only be read by the request that made it: store the text or bytes instead`,
        ...placeOf(node, file),
      })
    })
    return findings
  },
}

/** The kind of response or stream `value` is, holds or resolves to. */
export function ioType(value: Node, checker: Checker): string | undefined {
  // { response, at: Date.now() }
  if (isObjectLiteralExpression(value)) {
    return value.properties
      .map((p) => {
        if (isPropertyAssignment(p)) return p.initializer
        return isShorthandPropertyAssignment(p) ? p.name : undefined
      })
      .map((part) => part && ioType(part, checker))
      .find(Boolean)
  }
  if (isNewExpression(value) && hasEmptyBody(value)) return undefined

  const type = checker.getTypeAtLocation(value)
  return type && ioTypeName(type, checker)
}

function ioTypeName(type: Type, checker: Checker): string | undefined {
  if (type.isUnionType()) {
    return type
      .getTypes()
      .map((part) => ioTypeName(part, checker))
      .find(Boolean)
  }
  const symbol = type.getSymbol()?.name
  if (symbol === 'Promise') {
    const awaited = checker.getAwaitedType(type)
    return awaited && awaited !== type ? ioTypeName(awaited, checker) : undefined
  }
  return symbol && IO_TYPES.has(symbol) ? symbol : undefined
}
