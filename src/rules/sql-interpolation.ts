import {
  isArrowFunction,
  isBinaryExpression,
  isCallExpression,
  isConditionalExpression,
  isIdentifier,
  isPropertyAccessExpression,
  isTemplateExpression,
  isVariableDeclaration,
  type Node,
  SyntaxKind,
} from 'typescript/ast'
import { type Checker, type Type, TypeFlags } from 'typescript/sync'
import { declarationOf, initializerOf, isRequestData, typeName, unwrap } from '../analysis.ts'
import { type Finding, placeOf, type Rule, visitAll } from '../rule.ts'

const name = 'sql-interpolation'

// Method, then the types that have it. A Map, because an object also has `toString` and others.
const DATABASES = new Map([
  ['prepare', ['D1Database', 'D1DatabaseSession']],
  ['exec', ['D1Database', 'SqlStorage']], // SqlStorage is a Durable Object's own database
])

/** Text from the request becomes part of a query, so whoever sends it can change the query. */
export const sqlInterpolation: Rule = {
  name,
  check(worker): Finding[] {
    const findings: Finding[] = []
    const { checker } = worker
    visitAll(worker, (node, file) => {
      const query = readQuery(node, checker)
      const part = query && insertedParts(query, checker).find((p) => isUnsafe(p, checker))
      if (!part) return
      findings.push({
        rule: name,
        severity: 'error',
        message:
          'Request data is inserted into a SQL query. Use a ? placeholder and bind the value',
        ...placeOf(node, file),
      })
    })
    return findings
  },
}

function readQuery(node: Node, checker: Checker): Node | undefined {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined
  const types = DATABASES.get(node.expression.name.text)
  if (!types?.includes(typeName(node.expression.expression, checker) ?? '')) return undefined
  return node.arguments[0]
}

/** What is put between the fixed parts of a string, following local variables. */
function insertedParts(query: Node, checker: Checker): Node[] {
  const node = unwrap(query)
  if (isTemplateExpression(node)) return node.templateSpans.map((span) => span.expression)
  if (isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.PlusToken) {
    return [node.left, node.right].flatMap((side) => {
      const parts = insertedParts(side, checker)
      return parts.length > 0 ? parts : [side]
    })
  }
  if (isIdentifier(node)) {
    const declaration = declarationOf(node, checker)
    const value = declaration && initializerOf(declaration)
    return value ? insertedParts(value, checker) : []
  }
  return []
}

function isUnsafe(part: Node, checker: Checker): boolean {
  const node = unwrap(part)
  const type = checker.getTypeAtLocation(node)
  if (type && isHarmless(type)) return false

  // `search ? ' AND code LIKE ?' : ''`: the request picks the text, but is not in it.
  if (isConditionalExpression(node)) {
    return isUnsafe(node.whenTrue, checker) || isUnsafe(node.whenFalse, checker)
  }
  if (isIdentifier(node)) {
    const declaration = declarationOf(node, checker)
    const value = declaration && isVariableDeclaration(declaration) && declaration.initializer
    if (value) return isUnsafe(value, checker)
  }
  const parts = insertedParts(node, checker)
  if (parts.length > 0) return parts.some((p) => isUnsafe(p, checker))
  return !isPlaceholderList(node) && isRequestData(node, checker)
}

/** Numbers, booleans and fixed choices such as `'ASC' | 'DESC'` cannot carry SQL. */
function isHarmless(type: Type): boolean {
  if (type.isUnionType()) return type.getTypes().every(isHarmless)
  const harmless = TypeFlags.NumberLike | TypeFlags.BooleanLike | TypeFlags.StringLiteral
  return (type.flags & harmless) !== 0
}

/** `ids.map(() => '?').join(',')`: the text does not depend on the values. */
function isPlaceholderList(node: Node): boolean {
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return false
  const { expression: object, name: method } = node.expression
  if (method.text === 'join') return isPlaceholderList(object)
  const [callback] = node.arguments
  return (
    method.text === 'map' &&
    callback !== undefined &&
    isArrowFunction(callback) &&
    callback.parameters.length === 0
  )
}
