import {
  type Identifier,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isBlock,
  isCallExpression,
  isConditionalExpression,
  isElementAccessExpression,
  isFunctionLike,
  isIdentifier,
  isIfStatement,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isReturnStatement,
  isTemplateExpression,
  isThrowStatement,
  isVariableDeclaration,
  type Node,
  SyntaxKind,
} from 'typescript/ast'
import { type Checker, type Type, TypeFlags } from 'typescript/sync'
import {
  declarationOf,
  initializerOf,
  isReassigned,
  isRequestData,
  typeName,
  unwrap,
} from '../analysis.ts'
import { type Finding, placeOf, type Rule, visitAll } from '../rule.ts'

const name = 'sql-interpolation'

// Method, then the types that have it. A Map, because an object also has `toString` and others.
const DATABASES = new Map([
  ['prepare', ['D1Database', 'D1DatabaseSession']],
  ['exec', ['D1Database', 'SqlStorage']], // SqlStorage is a Durable Object's own database
])

const FALLBACKS = new Set([SyntaxKind.QuestionQuestionToken, SyntaxKind.BarBarToken])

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
  if (isIdentifier(node) && isAllowlisted(node, checker)) return false

  // `COLUMNS[sort]` and `COLUMNS.get(sort)`: the request picks a value, but is not in it.
  const source = lookupSource(node, checker)
  if (source) return isRequestData(source, checker)
  if (isBinaryExpression(node) && FALLBACKS.has(node.operatorToken.kind)) {
    return isUnsafe(node.left, checker) || isUnsafe(node.right, checker)
  }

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

/** What a value is looked up in: `x` in `x[key]`, or in `x.get(key)` if it is a `Map`. */
function lookupSource(node: Node, checker: Checker): Node | undefined {
  if (isElementAccessExpression(node)) return node.expression
  if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined
  const { expression: object, name: method } = node.expression
  const isMap = /^(Readonly)?Map$/.test(typeName(object, checker) ?? '')
  return method.text === 'get' && isMap ? object : undefined
}

/**
 * Whether the code only gets to `use` if the value is in a fixed list: `LIST.includes(x) ? x : y`,
 * `if (LIST.includes(x)) { ... }`, or `if (!LIST.includes(x)) return` before it.
 */
function isAllowlisted(use: Identifier, checker: Checker): boolean {
  const declaration = declarationOf(use, checker)
  if (!declaration || isReassigned(declaration, use.text, checker)) return false
  const proves = (condition: Node, outcome: boolean) =>
    provesListed(condition, outcome, declaration, checker)

  for (let node: Node = use; node.parent && !isFunctionLike(node); node = node.parent) {
    const { parent } = node
    if (isConditionalExpression(parent) && node !== parent.condition) {
      if (proves(parent.condition, node === parent.whenTrue)) return true
    }
    if (isIfStatement(parent) && node !== parent.expression) {
      if (proves(parent.expression, node === parent.thenStatement)) return true
    }
    if (isBlock(parent)) {
      for (const statement of parent.statements) {
        if (statement === node) break
        if (!isIfStatement(statement) || !alwaysLeaves(statement.thenStatement)) continue
        if (proves(statement.expression, false)) return true
      }
    }
  }
  return false
}

/** Whether `condition` being `outcome` means that the variable is in a fixed list. */
function provesListed(
  condition: Node,
  outcome: boolean,
  variable: Node,
  checker: Checker,
): boolean {
  const node = unwrap(condition)
  if (isPrefixUnaryExpression(node) && node.operator === SyntaxKind.ExclamationToken) {
    return provesListed(node.operand, !outcome, variable, checker)
  }
  if (isBinaryExpression(node)) {
    // Both sides of a true `&&` are true, and both sides of a false `||` are false.
    const both = outcome ? SyntaxKind.AmpersandAmpersandToken : SyntaxKind.BarBarToken
    if (node.operatorToken.kind !== both) return false
    return [node.left, node.right].some((side) => provesListed(side, outcome, variable, checker))
  }
  if (!outcome || !isCallExpression(node) || !isPropertyAccessExpression(node.expression)) {
    return false
  }
  const { expression: list, name: method } = node.expression
  const [value] = node.arguments
  if (!value || !/^(includes|has)$/.test(method.text)) return false
  const tested = isAsExpression(value) ? value.expression : value // `x as Column`
  return declarationOf(tested, checker) === variable && !isRequestData(list, checker)
}

function alwaysLeaves(statement: Node): boolean {
  const last = isBlock(statement) ? statement.statements.at(-1) : statement
  return last !== undefined && (isReturnStatement(last) || isThrowStatement(last))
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
