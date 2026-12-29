import {
  type Identifier,
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isBindingElement,
  isBlock,
  isCallExpression,
  isConditionalExpression,
  isElementAccessExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isFunctionLike,
  isIdentifier,
  isIfStatement,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isReturnStatement,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isSpreadElement,
  isTemplateExpression,
  isThrowStatement,
  isVariableDeclaration,
  type Node,
  SyntaxKind,
} from 'typescript/ast'
import { type Checker, type Type, TypeFlags } from 'typescript/sync'
import {
  assignmentsTo,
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
      if (!query || !isUnsafeQuery(query, checker)) return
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

/**
 * Whether request data is put into the text of a query. A query that comes from somewhere else as a
 * whole, such as `buildQuery(url)`, is not reported: there is no way to know what is in it.
 */
function isUnsafeQuery(query: Node, checker: Checker): boolean {
  const node = unwrap(query)
  if (isConditionalExpression(node)) {
    return isUnsafeQuery(node.whenTrue, checker) || isUnsafeQuery(node.whenFalse, checker)
  }
  if (isIdentifier(node)) {
    const declaration = declarationOf(node, checker)
    const first = declaration && initializerOf(declaration)
    const { replaced, added } = laterValues(node, checker)
    return (
      [...(first ? [first] : []), ...replaced].some((value) => isUnsafeQuery(value, checker)) ||
      added.some((value) => isUnsafe(value, checker))
    )
  }
  return insertedParts(node, checker).some((part) => isUnsafe(part, checker))
}

/** The parts that a text, or a list that becomes one, is put together from. */
function insertedParts(node: Node, checker: Checker): readonly Node[] {
  if (isTemplateExpression(node)) return node.templateSpans.map((span) => span.expression)
  if (isBinaryExpression(node) && node.operatorToken.kind === SyntaxKind.PlusToken) {
    return [node.left, node.right]
  }
  if (isArrayLiteralExpression(node)) {
    return node.elements.map((item) => (isSpreadElement(item) ? item.expression : item))
  }
  if (isCallExpression(node) && isPropertyAccessExpression(node.expression)) {
    const { expression: object, name: method } = node.expression
    if (method.text === 'join') return [object, ...node.arguments]
    const type = method.text === 'concat' && checker.getTypeAtLocation(object)
    if (type && type.flags & TypeFlags.StringLike) return [object, ...node.arguments]
  }
  return []
}

/** What a variable gets between its declaration and `use`: `x = value`, `x += value`, `x.push(value)`. */
function laterValues(use: Identifier, checker: Checker): { replaced: Node[]; added: Node[] } {
  const replaced: Node[] = []
  const added: Node[] = []
  const declaration = declarationOf(use, checker)
  if (!declaration || declaration.getSourceFile() !== use.getSourceFile())
    return { replaced, added }

  for (const assignment of assignmentsTo(declaration, use.text, checker)) {
    if (assignment.end > use.pos) continue
    const isAdded = assignment.operatorToken.kind === SyntaxKind.PlusEqualsToken
    const list = isAdded ? added : replaced
    list.push(assignment.right)
  }

  const visit = (node: Node): void => {
    if (node.pos >= use.pos) return
    if (
      isCallExpression(node) &&
      node.end <= use.pos &&
      isPropertyAccessExpression(node.expression) &&
      /^(push|unshift)$/.test(node.expression.name.text) &&
      isIdentifier(node.expression.expression) &&
      declarationOf(node.expression.expression, checker) === declaration
    ) {
      added.push(...node.arguments)
    }
    node.forEachChild(visit)
  }
  visit(use.getSourceFile())
  return { replaced, added }
}

/** @param sources Parameters that are known to get request data. */
function isUnsafe(part: Node, checker: Checker, sources: ReadonlySet<Node> = new Set()): boolean {
  const node = unwrap(part)
  const type = checker.getTypeAtLocation(node)
  if (type && isHarmless(type)) return false
  if (isIdentifier(node) && isAllowlisted(node, checker)) return false

  // `COLUMNS[sort]` and `COLUMNS.get(sort)`: the request picks a value, but is not in it.
  const source = lookupSource(node, checker)
  if (source) return isRequestData(source, checker, sources)
  if (isBinaryExpression(node) && FALLBACKS.has(node.operatorToken.kind)) {
    return isUnsafe(node.left, checker, sources) || isUnsafe(node.right, checker, sources)
  }

  // `search ? ' AND code LIKE ?' : ''`: the request picks the text, but is not in it.
  if (isConditionalExpression(node)) {
    return isUnsafe(node.whenTrue, checker, sources) || isUnsafe(node.whenFalse, checker, sources)
  }
  if (isIdentifier(node)) {
    const { replaced, added } = laterValues(node, checker)
    if ([...replaced, ...added].some((value) => isUnsafe(value, checker, sources))) return true
    const declaration = declarationOf(node, checker)
    const value = declaration && isVariableDeclaration(declaration) && declaration.initializer
    if (value) return isUnsafe(value, checker, sources)
  }
  if (isPlaceholderList(node)) return false
  const parts = insertedParts(node, checker)
  if (parts.length > 0) return parts.some((p) => isUnsafe(p, checker, sources))
  if (!isRequestData(node, checker, sources)) return false

  // `filter(url).sql`: look at how our own function makes it, if that is possible.
  const made = returnedProperty(node, checker)
  if (!made || made.parameters.some((parameter) => sources.has(parameter))) return true
  const all = new Set([...sources, ...made.parameters])
  return made.values.some((value) => isUnsafe(value, checker, all))
}

/**
 * For `x.sql` or `const { sql } = x`, where `x` comes from a function in this project that returns
 * object literals: what those have as `sql`, and the parameters of the function.
 */
function returnedProperty(
  node: Node,
  checker: Checker,
): { values: Node[]; parameters: readonly Node[] } | undefined {
  const read = readProperty(node, checker)
  const call = read && unwrap(read.object)
  if (!call || !isCallExpression(call)) return undefined

  const callee = declarationOf(call.expression, checker)
  const fn = callee && isVariableDeclaration(callee) ? callee.initializer : callee
  if (!fn || !(isFunctionDeclaration(fn) || isFunctionExpression(fn) || isArrowFunction(fn))) {
    return undefined
  }
  if (!fn.body) return undefined

  const values: Node[] = []
  for (const returned of returnedValues(fn.body)) {
    if (returned.kind === SyntaxKind.NullKeyword) continue
    if (!isObjectLiteralExpression(returned)) return undefined
    if (returned.properties.some(isSpreadAssignment)) return undefined // may replace it
    const member = returned.properties.find(
      (p) => !isSpreadAssignment(p) && p.name && isIdentifier(p.name) && p.name.text === read.name,
    )
    if (member && isPropertyAssignment(member)) values.push(member.initializer)
    else if (member && isShorthandPropertyAssignment(member)) values.push(member.name)
    else return undefined
  }
  return values.length > 0 ? { values, parameters: fn.parameters } : undefined
}

/** The property that `x.name`, or a variable from `const { name } = x`, gets, and the value of `x`. */
function readProperty(node: Node, checker: Checker): { object: Node; name: string } | undefined {
  if (isPropertyAccessExpression(node)) {
    const object = unwrap(node.expression)
    if (!isIdentifier(object)) return { object, name: node.name.text }
    const declaration = declarationOf(object, checker)
    if (!declaration || !isVariableDeclaration(declaration)) return undefined
    if (isReassigned(declaration, object.text, checker)) return undefined
    return declaration.initializer && { object: declaration.initializer, name: node.name.text }
  }
  const declaration = isIdentifier(node) ? declarationOf(node, checker) : undefined
  if (!declaration || !isBindingElement(declaration)) return undefined
  const variable = declaration.parent.parent
  const key = declaration.propertyName ?? declaration.name
  if (!isVariableDeclaration(variable) || !variable.initializer) return undefined
  if (!isObjectBindingPattern(declaration.parent) || !key || !isIdentifier(key)) return undefined
  return { object: variable.initializer, name: key.text }
}

/** What a function returns: the expression of an arrow function, or that of each `return`. */
function returnedValues(body: Node): Node[] {
  if (!isBlock(body)) return [unwrap(body)]
  const values: Node[] = []
  const visit = (node: Node): void => {
    if (isFunctionLike(node)) return
    if (isReturnStatement(node) && node.expression) values.push(unwrap(node.expression))
    node.forEachChild(visit)
  }
  visit(body)
  return values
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
