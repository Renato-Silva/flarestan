import {
  isCallExpression,
  isFunctionLike,
  isNewExpression,
  isPropertyAccessExpression,
  isPropertyDeclaration,
  type NewExpression,
  type Node,
  SyntaxKind,
} from 'typescript/ast'
import type { Checker } from 'typescript/sync'
import { isRuntimeGlobal, typeName } from '../analysis.ts'
import { type Finding, placeOf, type Rule } from '../rule.ts'

const name = 'global-scope-io'

const FUNCTIONS = ['fetch', 'setTimeout', 'setInterval']
const METHODS: Record<string, string[]> = {
  Crypto: ['randomUUID', 'getRandomValues'],
  Cache: ['match', 'put', 'delete'],
}

/**
 * The runtime does not allow I/O, timers or cryptographic random values outside a handler. Either
 * the Worker does not start or the promise always rejects.
 */
export const globalScopeIo: Rule = {
  name,
  check(worker): Finding[] {
    const findings: Finding[] = []
    for (const file of worker.files) {
      const visit = (node: Node): void => {
        if (runsLater(node)) return
        const what = forbidden(node, worker.checker)
        if (what) {
          findings.push({
            rule: name,
            severity: 'error',
            message: `${what} is not allowed outside a handler`,
            ...placeOf(node, file),
          })
        }
        node.forEachChild(visit)
      }
      visit(file)
    }
    return findings
  },
}

/** Function bodies, and the fields of a class that only exist once there is an instance. */
function runsLater(node: Node): boolean {
  if (isFunctionLike(node)) return true
  return (
    isPropertyDeclaration(node) &&
    !node.modifiers?.some((modifier) => modifier.kind === SyntaxKind.StaticKeyword)
  )
}

function forbidden(node: Node, checker: Checker): string | undefined {
  if (isNewExpression(node)) {
    if (hasEmptyBody(node) || !isRuntimeGlobal(node.expression, 'Response', checker)) return
    return 'new Response() with a body'
  }
  if (!isCallExpression(node)) return undefined

  const callee = node.expression
  const called = FUNCTIONS.find((fn) => isRuntimeGlobal(callee, fn, checker))
  if (called) return `${called}()`

  if (isPropertyAccessExpression(callee)) {
    const method = callee.name.text
    const owners = Object.keys(METHODS).filter((type) => METHODS[type]?.includes(method))
    if (owners.length > 0 && owners.includes(typeName(callee.expression, checker) ?? '')) {
      return `${method}()`
    }
  }
  return undefined
}

/** `new Response()` and `new Response(null, ...)` have nothing to read, so they are safe to share. */
export function hasEmptyBody(node: NewExpression): boolean {
  const body = node.arguments?.[0]
  return !body || body.kind === SyntaxKind.NullKeyword
}
