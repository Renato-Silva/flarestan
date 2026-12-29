import {
  isBinaryExpression,
  isCallExpression,
  isIdentifier,
  isPropertyAccessExpression,
  type Node,
} from 'typescript/ast'
import type { Checker, Type } from 'typescript/sync'
import { declarationOf, initializerOf, isKeptPerRequest, readGlobalWrite } from '../analysis.ts'
import { type Finding, placeOf, type Rule, visitAll } from '../rule.ts'
import { ioType } from './shared-io-object.ts'

const name = 'shared-promise'

/**
 * A promise is stored in a module-level variable. If the request that made it ends first, for
 * example because something else in it failed, the promise can never settle and every request that
 * awaits it fails. `waitUntil` keeps that request alive until the promise is done.
 */
export const sharedPromise: Rule = {
  name,
  check(worker): Finding[] {
    const { checker } = worker
    const findings: Finding[] = []

    const keptAlive = new Set<Node>()
    visitAll(worker, (node) => {
      if (isWaitUntil(node)) addSources(node, keptAlive, checker)
    })

    visitAll(worker, (node, file) => {
      const write = readGlobalWrite(node, checker)
      const promise = write?.values.find((value) => {
        const type = checker.getTypeAtLocation(value)
        // shared-io-object reports a promise of a response: waitUntil does not help there.
        return type && isPromise(type, checker) && !ioType(value, checker)
      })
      if (!write || !promise || isKeptPerRequest(write, checker)) return

      // Passed to waitUntil: the stored variable, or the global itself in `ready ??= load()`. Not a
      // map it is stored in: that says nothing about this promise.
      const isWhole = isBinaryExpression(write.root.parent)
      const names = [promise, ...(isWhole ? [write.root] : [])].filter(isIdentifier)
      if (names.some((n) => keptAlive.has(declarationOf(n, checker) ?? n))) return
      findings.push({
        rule: name,
        severity: 'warning',
        message: `A promise is stored in the global "${write.global}". If this request ends before it settles, other requests that await it fail: pass it to ctx.waitUntil(), or store the result`,
        ...placeOf(node, file),
      })
    })
    return findings
  },
}

function isWaitUntil(node: Node): boolean {
  if (!isCallExpression(node)) return false
  const callee = isPropertyAccessExpression(node.expression)
    ? node.expression.name
    : node.expression
  return isIdentifier(callee) && callee.text === 'waitUntil'
}

/** Adds every variable `node` mentions, and the variables those were made from. */
function addSources(node: Node, found: Set<Node>, checker: Checker): void {
  if (isIdentifier(node)) {
    const declaration = declarationOf(node, checker)
    if (!declaration || found.has(declaration)) return
    found.add(declaration)
    const value = initializerOf(declaration)
    if (value) addSources(value, found, checker)
    return
  }
  node.forEachChild((child) => addSources(child, found, checker))
}

function isPromise(type: Type, checker: Checker): boolean {
  if (type.isUnionType()) return type.getTypes().some((part) => isPromise(part, checker))
  if (type.getSymbol()?.name !== 'Promise') return false
  // Importing a key needs no I/O, so the promise settles even if its request has ended.
  return checker.getAwaitedType(type)?.getSymbol()?.name !== 'CryptoKey'
}
