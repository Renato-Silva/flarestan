import type { Node, SourceFile } from 'typescript/ast'
import type { Worker } from './worker.ts'

export interface Finding {
  rule: string
  severity: 'error' | 'warning'
  message: string
  /** Absolute path. */
  file: string
  /** Both start at 1, like editors show them. */
  line: number
  column: number
}

export interface Rule {
  name: string
  check(worker: Worker): Finding[]
}

type Place = Pick<Finding, 'file' | 'line' | 'column'>

/** Where `node` starts. */
export function placeOf(node: Node, file: SourceFile): Place {
  const start = file.getLineAndCharacterOfPosition(node.getStart(file))
  return { file: file.fileName, line: start.line + 1, column: start.character + 1 }
}

/** Where the Wrangler config first says `text`, or its start if it does not. */
export function placeInConfig(text: string, worker: Worker): Place {
  // In quotes first: `DB` is also a part of `"USERS_DB"`. TOML keys have no quotes.
  // Comment lines are blanked, because they may mention it too.
  const config = worker.configText.replace(/^[ \t]*(\/\/|#).*/gm, (line) => ' '.repeat(line.length))
  const quoted = config.indexOf(`"${text}"`)
  const index = quoted >= 0 ? quoted + 1 : config.indexOf(text)
  const before = config.slice(0, Math.max(0, index))
  const lines = before.split('\n')
  return {
    file: worker.configPath,
    line: lines.length,
    column: (lines.at(-1)?.length ?? 0) + 1,
  }
}

/** Calls `visit` for every node in the Worker's code. */
export function visitAll(worker: Worker, visit: (node: Node, file: SourceFile) => void): void {
  for (const file of worker.files) {
    const walk = (node: Node): void => {
      visit(node, file)
      node.forEachChild(walk)
    }
    walk(file)
  }
}
