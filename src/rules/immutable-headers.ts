import {
  isBinaryExpression,
  isCallExpression,
  isIdentifier,
  isParameterDeclaration,
  isPropertyAccessExpression,
  isVariableDeclaration,
  type Node,
  SyntaxKind,
} from 'typescript/ast'
import type { Checker } from 'typescript/sync'
import {
  declarationOf,
  initializerOf,
  isReassigned,
  isRuntimeGlobal,
  readProperty,
  typeName,
  unwrap,
} from '../analysis.ts'
import { type Finding, placeOf, type Rule, visitAll } from '../rule.ts'

const name = 'immutable-headers'
const CHANGES = new Set(['set', 'append', 'delete'])

/**
 * Headers are changed on an object whose headers are read-only: the incoming request, or a response
 * from `fetch()`, a binding, the cache or `Response.redirect()`. The types allow it, the runtime
 * throws "Can't modify immutable headers".
 */
export const immutableHeaders: Rule = {
  name,
  check(worker): Finding[] {
    const findings: Finding[] = []
    visitAll(worker, (node, file) => {
      const owner = headersOwner(node, worker.checker)
      const kind = owner && immutable(owner, worker.checker)
      if (!kind) return
      findings.push({
        rule: name,
        severity: 'error',
        message: `The headers of ${kind} are read-only. Make a copy first: new ${
          kind === 'the incoming request' ? 'Request(request)' : 'Response(response.body, response)'
        }`,
        ...placeOf(node, file),
      })
    })
    return findings
  },
}

/** `x` in `x.headers.set(...)`, also if a variable holds the headers of `x`. */
function headersOwner(node: Node, checker: Checker): Node | undefined {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined
  if (!CHANGES.has(node.expression.name.text)) return undefined

  let headers = unwrap(node.expression.expression)
  if (isIdentifier(headers)) {
    const declaration = declarationOf(headers, checker)
    if (!declaration || isReassigned(declaration, headers.text, checker)) return undefined
    if (isVariableDeclaration(declaration) && declaration.initializer) {
      headers = unwrap(declaration.initializer) // const h = x.headers
    }
  }
  const read = readProperty(headers, checker)
  return read?.name === 'headers' ? read.object : undefined
}

function immutable(owner: Node, checker: Checker): string | undefined {
  const node = unwrap(owner)

  if (isIdentifier(node)) {
    const declaration = declarationOf(node, checker)
    if (!declaration || isReassigned(declaration, node.text, checker)) return undefined
    if (isParameterDeclaration(declaration)) {
      return isIncomingRequest(declaration) ? 'the incoming request' : undefined
    }
    const value = initializerOf(declaration)
    return value && immutable(value, checker)
  }

  // `(await cache.match(x)) ?? (await fetch(x))`: read-only if both are.
  if (isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.QuestionQuestionToken) {
    return immutable(node.left, checker) && immutable(node.right, checker)
  }
  if (!isCallExpression(node)) return undefined
  const callee = node.expression
  if (isRuntimeGlobal(callee, 'fetch', checker)) return 'a fetched response'
  if (!isPropertyAccessExpression(callee)) return undefined

  switch (callee.name.text) {
    case 'clone':
      return immutable(callee.expression, checker)
    case 'redirect':
      return isRuntimeGlobal(callee.expression, 'Response', checker) ? 'a redirect' : undefined
    case 'match':
      return typeName(callee.expression, checker) === 'Cache' ? 'a cached response' : undefined
    case 'fetch':
      // Service bindings and Durable Objects.
      return /^(Fetcher|DurableObjectStub|Service)$/.test(
        typeName(callee.expression, checker) ?? '',
      )
        ? 'a fetched response'
        : undefined
    default:
      return undefined
  }
}

/** Only the first parameter of a `fetch` handler: a helper may well get a copy. */
function isIncomingRequest(parameter: Node): boolean {
  const handler = parameter.parent as Node & { name?: Node; parameters?: readonly Node[] }
  if (handler.parameters?.[0] !== parameter) return false
  const named = handler.name ?? (handler.parent as Node & { name?: Node }).name
  return named !== undefined && isIdentifier(named) && named.text === 'fetch'
}
