import {
  isArrowFunction,
  isBinaryExpression,
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isConditionalExpression,
  isExpressionStatement,
  isExpressionWithTypeArguments,
  isFunctionExpression,
  isFunctionLike,
  isIdentifier,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isVariableDeclaration,
  isVoidExpression,
  type Node,
  SyntaxKind,
} from 'typescript/ast'
import type { Checker, Type } from 'typescript/sync'
import { declarationOf, typeName } from '../analysis.ts'
import { type Finding, placeOf, type Rule, visitAll } from '../rule.ts'

const name = 'unfinished-work'

// Writing to a stream keeps going while the response that reads from it is sent.
const STREAMS =
  /^(WritableStream(DefaultWriter)?|(Identity|FixedLength|Compression|Decompression)?(Transform)?Stream)$/
// These stay alive until their own work is done.
const LONG_LIVED = new Set(['DurableObject', 'WorkflowEntrypoint'])

/**
 * A promise that nothing waits for. The runtime stops what is still running once the response is
 * sent, without an error. `void` and `.catch()` satisfy other linters, but do not change that.
 */
export const unfinishedWork: Rule = {
  name,
  check(worker): Finding[] {
    // Without the main file, this could be code for the browser or for Node.
    if (!worker.main) return []

    const { checker } = worker
    const findings: Finding[] = []
    visitAll(worker, (node, file) => {
      if (!isExpressionStatement(node)) return
      const calls = startedCalls(node.expression).filter((call) => isUnfinished(call, checker))
      if (calls.length === 0 || !isInHandler(node, checker)) return
      for (const call of calls) {
        findings.push({
          rule: name,
          severity: 'warning',
          message:
            'Nothing waits for this work, so it can be cut off when the response is sent. Await it, or pass it to ctx.waitUntil()',
          ...placeOf(call, file),
        })
      }
    })
    return findings
  },
}

/** The calls whose result a statement drops, also in `void f()`, `x && f()` and `f().catch(...)`. */
function startedCalls(expression: Node): Node[] {
  if (isParenthesizedExpression(expression) || isVoidExpression(expression)) {
    return startedCalls(expression.expression)
  }
  if (isConditionalExpression(expression)) {
    return [...startedCalls(expression.whenTrue), ...startedCalls(expression.whenFalse)]
  }
  if (isBinaryExpression(expression)) {
    const isLogical = [
      SyntaxKind.AmpersandAmpersandToken,
      SyntaxKind.BarBarToken,
      SyntaxKind.QuestionQuestionToken,
    ].includes(expression.operatorToken.kind)
    return isLogical ? startedCalls(expression.right) : []
  }
  if (!isCallExpression(expression)) return []
  const callee = expression.expression
  if (isPropertyAccessExpression(callee) && /^(then|catch|finally)$/.test(callee.name.text)) {
    // `job.catch(...)`: something else may wait for the variable.
    return startedCalls(callee.expression)
  }
  return [expression]
}

function isUnfinished(call: Node, checker: Checker): boolean {
  if (!isCallExpression(call)) return false
  const callee = call.expression
  if (isPropertyAccessExpression(callee)) {
    const method = callee.name.text
    if (method === 'forEach') return call.arguments.some(isAsyncFunction)
    // Stopping a stream is not work that has to finish.
    if (method === 'cancel') return false
  }
  const type = checker.getTypeAtLocation(call)
  return type !== undefined && isPromise(type) && !usesStream(call, checker)
}

function isAsyncFunction(node: Node): boolean {
  if (!isArrowFunction(node) && !isFunctionExpression(node)) return false
  return node.modifiers?.some((modifier) => modifier.kind === SyntaxKind.AsyncKeyword) ?? false
}

function isPromise(type: Type): boolean {
  if (type.isUnionType() || type.isIntersectionType()) return type.getTypes().some(isPromise)
  return type.getSymbol()?.name === 'Promise'
}

/** Whether a call writes to a stream: one it mentions, or one that the called function does. */
function usesStream(call: Node, checker: Checker, seen = new Set<Node>()): boolean {
  let found = false
  const visit = (node: Node): void => {
    if (found) return
    if (isIdentifier(node)) {
      if (STREAMS.test(typeName(node, checker) ?? '')) {
        found = true
        return
      }
      const declaration = declarationOf(node, checker)
      const value =
        declaration && isVariableDeclaration(declaration) ? declaration.initializer : declaration
      const isOwn = value && isFunctionLike(value) && !value.getSourceFile().isDeclarationFile
      if (isOwn && !seen.has(value)) {
        seen.add(value)
        found = usesStream(value, checker, seen)
      }
      return
    }
    node.forEachChild(visit)
  }
  visit(call)
  return found
}

/** Whether code runs for a request, in something that ends with it. */
function isInHandler(node: Node, checker: Checker): boolean {
  let isInFunction = false
  for (let at: Node = node; at.parent; at = at.parent) {
    if (isFunctionLike(at)) {
      isInFunction = true
      // `socket.addEventListener('message', ...)`: the request lives as long as the socket.
      const { parent } = at
      if (
        isCallExpression(parent) &&
        isPropertyAccessExpression(parent.expression) &&
        parent.expression.name.text === 'addEventListener'
      ) {
        return false
      }
    }
    if (isLongLived(at, checker)) return false
  }
  return isInFunction
}

/** Whether a class is a Durable Object or Workflow, also through classes in between. */
function isLongLived(declaration: Node, checker: Checker): boolean {
  if (!isClassDeclaration(declaration) && !isClassExpression(declaration)) return false
  const clause = declaration.heritageClauses?.find((c) => c.token === SyntaxKind.ExtendsKeyword)
  const base = clause?.types[0]
  if (!base || !isExpressionWithTypeArguments(base)) return false
  const extended = base.expression
  if (isIdentifier(extended) && LONG_LIVED.has(extended.text)) return true
  if (isPropertyAccessExpression(extended) && LONG_LIVED.has(extended.name.text)) return true
  const parent = declarationOf(extended, checker)
  return parent !== undefined && parent !== declaration && isLongLived(parent, checker)
}
