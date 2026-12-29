import {
  type BinaryExpression,
  type Expression,
  type Identifier,
  isAssignmentOperator,
  isAwaitExpression,
  isBinaryExpression,
  isBindingElement,
  isCallExpression,
  isElementAccessExpression,
  isFunctionLike,
  isIdentifier,
  isNonNullExpression,
  isParameterDeclaration,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isShorthandPropertyAssignment,
  isSourceFile,
  isVariableDeclaration,
  type Node,
} from 'typescript/ast'
import { type Checker, SymbolFlags } from 'typescript/sync'

// Questions about the code that more than one rule asks.

// The incoming request, in Workers and in Hono (`c.req`).
const REQUEST_TYPES = new Set(['Request', 'HonoRequest'])

/** The name of a value's type, such as `Request`. */
export function typeName(node: Node, checker: Checker): string | undefined {
  return checker.getTypeAtLocation(node)?.getSymbol()?.name
}

/** Where the variable, parameter or import that `node` names is declared. */
export function declarationOf(node: Node, checker: Checker): Node | undefined {
  let symbol =
    node.parent && isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node)
  if (symbol && symbol.flags & SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
  return symbol?.valueDeclaration?.resolve()
}

/** The value a variable starts with, also for `const { a } = value`. */
export function initializerOf(declaration: Node): Node | undefined {
  let node = declaration
  while (isBindingElement(node)) node = node.parent.parent
  return isVariableDeclaration(node) ? node.initializer : undefined
}

/** Whether `node` names something the runtime provides, such as `fetch`, and not a local one. */
export function isRuntimeGlobal(node: Node, name: string, checker: Checker): boolean {
  if (!isIdentifier(node) || node.text !== name) return false
  return declarationOf(node, checker)?.getSourceFile().isDeclarationFile ?? false
}

/** Removes `await`, `!` and parentheses. */
export function unwrap(node: Node): Node {
  let inner = node
  while (
    isAwaitExpression(inner) ||
    isNonNullExpression(inner) ||
    isParenthesizedExpression(inner)
  ) {
    inner = inner.expression
  }
  return inner
}

/** Every assignment to a variable or parameter after it is declared, also `+=`. */
export function assignmentsTo(
  declaration: Node,
  name: string,
  checker: Checker,
): BinaryExpression[] {
  const found: BinaryExpression[] = []
  const visit = (node: Node): void => {
    if (isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
      const { left } = node
      if (isIdentifier(left) && left.text === name && declarationOf(left, checker) === declaration)
        found.push(node)
    }
    node.forEachChild(visit)
  }
  visit(declaration.getSourceFile())
  return found
}

/** Whether a variable or parameter gets another value after it is declared. */
export function isReassigned(declaration: Node, name: string, checker: Checker): boolean {
  return assignmentsTo(declaration, name, checker).length > 0
}

/** Code that changes a module-level variable. */
export interface GlobalWrite {
  /** The variable's name. */
  global: string
  /** The variable, where the write names it. */
  root: Node
  how: 'assign' | 'add'
  /** What the value is stored under, in `map.set(key, value)` and `object[key] = value`. */
  key?: Node
  values: readonly Node[]
}

/** Recognises `x = value`, `x.key = value`, `x.set(key, value)` and `x.push(value)`. */
export function readGlobalWrite(node: Node, checker: Checker): GlobalWrite | undefined {
  const write = readWrite(node)
  const root = write && globalRoot(write.target, checker)
  return root ? { ...write, root, global: root.text } : undefined
}

function readWrite(
  node: Node,
): (Omit<GlobalWrite, 'global' | 'root'> & { target: Expression }) | undefined {
  if (isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
    const { left, right } = node
    const key = isElementAccessExpression(left) ? left.argumentExpression : undefined
    return { target: left, how: 'assign', key, values: [right] }
  }
  if (isCallExpression(node) && isPropertyAccessExpression(node.expression)) {
    const target = node.expression.expression
    const method = node.expression.name.text
    const [key, value] = node.arguments
    if (method === 'set' && key && value) return { target, how: 'assign', key, values: [value] }
    if (method === 'push' || method === 'unshift') {
      return { target, how: 'add', values: node.arguments }
    }
  }
  return undefined
}

/** The module-level variable that `target` is, or is a part of. */
function globalRoot(target: Expression, checker: Checker): Identifier | undefined {
  let root: Node = target
  while (isPropertyAccessExpression(root) || isElementAccessExpression(root)) root = root.expression
  if (!isIdentifier(root)) return undefined

  const declaration = declarationOf(root, checker)
  // Variable declaration > declaration list > statement > file.
  const isGlobal =
    declaration &&
    isVariableDeclaration(declaration) &&
    isSourceFile(declaration.parent.parent.parent)
  return isGlobal ? root : undefined
}

/**
 * Whether `node` contains the incoming request, or a local variable made from it.
 *
 * @param sources Parameters that are known to get request data.
 */
export function isRequestData(
  node: Node,
  checker: Checker,
  sources: ReadonlySet<Node> = new Set(),
  seen = new Set<Node>(),
): boolean {
  if (isFunctionLike(node)) return false // runs later, if at all

  if (isPropertyAccessExpression(node)) {
    return isRequest(node, checker) || isRequestData(node.expression, checker, sources, seen)
  }

  if (isIdentifier(node)) {
    const declaration = declarationOf(node, checker)
    if (!declaration || seen.has(declaration)) return false
    seen.add(declaration)

    // Only a parameter: `new Request(...)` in a local variable is usually a cache key.
    if (isParameterDeclaration(declaration)) {
      return sources.has(declaration) || isRequest(node, checker)
    }
    if (sources.has(parameterOf(declaration))) return true
    const source = initializerOf(declaration)
    return source !== undefined && isRequestData(source, checker, sources, seen)
  }

  if (isShorthandPropertyAssignment(node)) return isRequestData(node.name, checker, sources, seen)

  let found = false
  node.forEachChild((child) => {
    found ||= isRequestData(child, checker, sources, seen)
  })
  return found
}

/** The parameter that `{ a }` in `({ a }) => ...` belongs to, or the declaration itself. */
function parameterOf(declaration: Node): Node {
  let node = declaration
  while (isBindingElement(node)) node = node.parent.parent
  return isParameterDeclaration(node) ? node : declaration
}

/** Whether a value is stored in a `WeakMap` under the request itself, so only that one can find it. */
export function isKeptPerRequest(write: GlobalWrite, checker: Checker): boolean {
  if (!write.key || typeName(write.root, checker) !== 'WeakMap') return false
  return isRequest(write.key, checker) && isRequestData(write.key, checker)
}

function isRequest(node: Node, checker: Checker): boolean {
  return REQUEST_TYPES.has(typeName(node, checker) ?? '')
}
