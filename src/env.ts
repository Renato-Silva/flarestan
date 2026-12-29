import {
  isBindingElement,
  isElementAccessExpression,
  isIdentifier,
  isObjectBindingPattern,
  isPropertyAccessExpression,
  isStringLiteral,
  type Node,
  type SourceFile,
} from 'typescript/ast'
import type { Checker, Type } from 'typescript/sync'

/** One place where the code reads a name from `env`. */
export interface EnvAccess {
  name: string
  /** The type of `env` itself. */
  env: Type
  file: SourceFile
  node: Node
}

/**
 * Finds `env.X`, `env['X']` and `const { X } = env`, wherever the value has an env type: one named
 * like `Env`, or the type that `c.env` has in a Hono app, whatever its name.
 */
export function findEnvAccesses(files: SourceFile[], checker: Checker): EnvAccess[] {
  const reads: { name: string; object: Node; file: SourceFile; node: Node }[] = []
  const contexts: { context: Node; env: Node }[] = [] // `c` and `c.env`, if `c` is Hono's
  for (const file of files) {
    const visit = (node: Node): void => {
      const read = readName(node)
      if (read) reads.push({ ...read, file, node })
      if (isPropertyAccessExpression(node) && node.name.text === 'env') {
        contexts.push({ context: node.expression, env: node })
      }
      node.forEachChild(visit)
    }
    visit(file)
  }

  // One question for all of them: each one goes to the compiler's own process and back.
  const honoEnvs = new Set<Type>()
  const contextTypes = checker.getTypeAtLocation(contexts.map(({ context }) => context))
  for (const [i, { env }] of contexts.entries()) {
    if (isHonoContext(contextTypes[i])) honoEnvs.add(checker.getTypeAtLocation(env))
  }

  const types = checker.getTypeAtLocation(reads.map((read) => read.object))
  const envs = new Map<Type | undefined, Type | undefined>()
  return reads.flatMap(({ name, file, node }, i) => {
    const type = types[i]
    if (!envs.has(type)) envs.set(type, type && asEnv(type, honoEnvs, checker))
    const env = envs.get(type)
    return env ? [{ name, env, file, node }] : []
  })
}

function isHonoContext(type: Type | undefined): boolean {
  const symbol = type?.getSymbol()
  return (
    symbol?.name === 'Context' && symbol.declarations.some(({ path }) => path.includes('/hono/'))
  )
}

/** The name `node` reads, and the node it reads it from. */
function readName(node: Node): { name: string; object: Node } | undefined {
  if (isPropertyAccessExpression(node)) {
    return { name: node.name.text, object: node.expression }
  }
  if (isElementAccessExpression(node) && isStringLiteral(node.argumentExpression)) {
    return { name: node.argumentExpression.text, object: node.expression }
  }
  if (isBindingElement(node) && !node.dotDotDotToken && isObjectBindingPattern(node.parent)) {
    const key = node.propertyName ?? node.name
    if (key && isIdentifier(key)) return { name: key.text, object: node.parent }
  }
  return undefined
}

// `Env`, or the part of it one module needs, such as `MapEnv`.
const ENV_NAME = /Env$/
// Vite and Node also end theirs in `Env`, but the Wrangler config does not fill those.
const OTHER_ENVS = new Set(['ImportMetaEnv', 'ProcessEnv'])

function asEnv(type: Type, honoEnvs: Set<Type>, checker: Checker): Type | undefined {
  const env = checker.getNonNullableType(type) // for `env?.X`
  if (honoEnvs.has(env)) return env
  const name = env.getAliasSymbol()?.name ?? env.getSymbol()?.name
  return name && ENV_NAME.test(name) && !OTHER_ENVS.has(name) ? env : undefined
}
