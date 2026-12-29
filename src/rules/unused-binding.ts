import { basename } from 'node:path'
import {
  isIdentifier,
  isPropertySignatureDeclaration,
  isStringLiteral,
  type Node,
} from 'typescript/ast'
import { type Finding, placeInConfig, type Rule, visitAll } from '../rule.ts'

const name = 'unused-binding'

/**
 * The Wrangler config creates a binding that the code never mentions. Any mention counts, in any
 * form, except its declaration in a type.
 */
export const unusedBinding: Rule = {
  name,
  check(worker): Finding[] {
    // Without the main file, something else, such as a framework's build, may use them.
    if (!worker.main) return []

    const mentioned = new Set<string>()
    visitAll(worker, (node) => {
      if ((isIdentifier(node) || isStringLiteral(node)) && !isDeclaredInType(node)) {
        mentioned.add(node.text)
      }
    })
    return [...worker.bindings]
      .filter((binding) => !mentioned.has(binding))
      .map((binding) => ({
        rule: name,
        severity: 'warning',
        message: `${binding} is in ${basename(worker.config.path)}, but the code never uses it`,
        ...placeInConfig(binding, worker),
      }))
  },
}

function isDeclaredInType(node: Node): boolean {
  return isPropertySignatureDeclaration(node.parent) && node.parent.name === node
}
