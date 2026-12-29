import { existsSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import {
  isCallExpression,
  isExportDeclaration,
  isImportDeclaration,
  isSourceFile,
  type Node,
  type SourceFile,
  SyntaxKind,
} from 'typescript/ast'
import { API, type Checker, type Project } from 'typescript/sync'
import { type Config, loadConfig } from './config.ts'

/** What the rules see: the config and the typed source code together. */
export interface Worker {
  config: Config
  /** Every name that any variant of the config puts on `env`. */
  bindings: Set<string>
  /** The file the config calls `main`, if it is part of the TypeScript project. */
  main: SourceFile | undefined
  /**
   * The Worker's own code: `main` and everything it imports, without dependencies. Tests and
   * scripts in the same project follow other rules. Without `main`, every file in the project.
   */
  files: SourceFile[]
  checker: Checker
}

/**
 * Loads the Worker in `dir` and runs `use` on it. The compiler process is closed afterwards.
 *
 * @param modes More modes to evaluate `cloudflare.config.ts` with.
 */
export async function withWorker<T>(
  dir: string,
  use: (worker: Worker) => T,
  modes: string[] = [],
): Promise<T> {
  const root = resolve(dir)
  const config = await loadConfig(root, modes)
  const mainPath = config.variants[0]?.main

  const api = new API()
  try {
    const { program, checker } = openProject(api, root, mainPath)
    const all = program
      .getSourceFileNames()
      .map((name) => program.getSourceFile(name))
      .filter((file) => file !== undefined)
      .filter((file) => !file.isDeclarationFile && !file.fileName.includes('/node_modules/'))
      .filter((file) => file.fileName !== config.path)

    if (all.length === 0) throw new Error(`The tsconfig.json in ${root} has no files to check`)

    const main = all.find((file) => file.fileName === mainPath)
    return use({
      config,
      bindings: new Set(config.variants.flatMap((variant) => variant.bindings)),
      main,
      files: main ? all.filter(importedFrom(main, checker)) : all,
      checker,
    })
  } finally {
    api.close()
  }
}

/**
 * Opens the TypeScript project that `main` belongs to: the one in `root`, one it references, or the
 * one closest to `main`. Fails if `main` is in none of them, because it would not be checked.
 */
function openProject(api: API, root: string, main: string | undefined): Project {
  const queue = [join(root, 'tsconfig.json'), ...(main ? tsconfigsAbove(main, root) : [])]
  const opened = new Map<string, Project>()
  for (const tsconfig of queue) {
    if (opened.has(tsconfig) || !existsSync(tsconfig)) continue
    const project = api.createSnapshot({ openProjects: [tsconfig] }).getConfiguredProject(tsconfig)
    if (!project) throw new Error(`TypeScript could not open ${tsconfig}`)
    if (main && project.program.getSourceFile(main)) return project

    opened.set(tsconfig, project)
    for (const { path } of project.program.getProjectReferences() ?? []) {
      queue.push(path.endsWith('.json') ? path : join(path, 'tsconfig.json'))
    }
  }

  const [first] = opened.values()
  if (!first) throw new Error(`No tsconfig.json found in ${root}`)
  // A build output does not have to be in a project. For other JavaScript, see `unchecked-main`.
  if (main && /\.[cm]?tsx?$/.test(main) && existsSync(main)) {
    throw new Error(
      `${relative(root, main)} is not in any tsconfig.json of ${root}, so it cannot be checked`,
    )
  }
  return first
}

/** Every place between `file` and `root` where a tsconfig.json can be, the closest first. */
function tsconfigsAbove(file: string, root: string): string[] {
  const found: string[] = []
  for (let dir = dirname(file); dir.startsWith(`${root}${sep}`); dir = dirname(dir)) {
    found.push(join(dir, 'tsconfig.json'))
  }
  return found
}

/** Tells whether `main` imports a file, directly or through other files. */
function importedFrom(main: SourceFile, checker: Checker): (file: SourceFile) => boolean {
  const reached = new Set<string>()
  const reach = (file: SourceFile): void => {
    if (reached.has(file.fileName)) return
    reached.add(file.fileName)

    const visit = (node: Node): void => {
      const target = importTarget(node)
      const module = target && checker.getSymbolAtLocation(target)?.valueDeclaration?.resolve()
      if (module && isSourceFile(module) && !module.isDeclarationFile) reach(module)
      node.forEachChild(visit)
    }
    visit(file)
  }
  reach(main)
  return (file) => reached.has(file.fileName)
}

/** `'./x'` in `import ... from './x'`, `export ... from './x'` and `import('./x')`. */
function importTarget(node: Node): Node | undefined {
  if (isImportDeclaration(node) || isExportDeclaration(node)) return node.moduleSpecifier
  if (isCallExpression(node) && node.expression.kind === SyntaxKind.ImportKeyword) {
    return node.arguments[0]
  }
  return undefined
}
