import type { Finding } from './rule.ts'
import type { Worker } from './worker.ts'

const name = 'ignore-comment'

// Alone on its line, as a comment in TypeScript, JSX, JSON or TOML.
const COMMENT = /^\s*(?:\/\/|#|\{?\s*\/\*)\s*flarestan-ignore-next-line\b(.*?)(?:\*\/\s*\}?\s*)?$/

interface Ignore {
  file: string
  /** The line the comment is on. */
  line: number
  column: number
  rules: string[]
  reason: string
}

/**
 * Leaves out the findings that have `flarestan-ignore-next-line <rule> -- <reason>` above them, and
 * adds a warning for each of those comments that is incomplete or has nothing to ignore.
 *
 * @param selected The rules that ran.
 * @param known Every rule there is.
 */
export function applyIgnores(
  findings: Finding[],
  worker: Worker,
  selected: string[],
  known: string[],
): Finding[] {
  const ignores = [
    ...worker.files.flatMap((file) => findIgnores(file.fileName, file.text)),
    ...findIgnores(worker.config.path, worker.config.text),
  ]
  const used = new Map<Ignore, Set<string>>()
  const kept = findings.filter((finding) => {
    const ignore = ignores.find(
      ({ file, line, rules, reason }) =>
        reason &&
        file === finding.file &&
        line + 1 === finding.line &&
        rules.includes(finding.rule),
    )
    if (ignore) used.set(ignore, (used.get(ignore) ?? new Set()).add(finding.rule))
    return !ignore
  })

  const ranAll = known.every((rule) => selected.includes(rule))
  const problems = ignores.flatMap((ignore) => {
    // With `--rule`, only comments about those rules matter.
    if (!ranAll && !ignore.rules.some((rule) => selected.includes(rule))) return []
    const unused = ignore.rules.filter(
      (rule) => selected.includes(rule) && !used.get(ignore)?.has(rule),
    )
    const message = problemWith(ignore, unused, known)
    const { file, line, column } = ignore
    return message
      ? [{ rule: name, severity: 'warning' as const, message, file, line, column }]
      : []
  })
  return [...kept, ...problems]
}

function problemWith(ignore: Ignore, unused: string[], known: string[]): string | undefined {
  if (ignore.rules.length === 0 || !ignore.reason) {
    return 'This comment ignores nothing. Write: flarestan-ignore-next-line <rule> -- <reason>'
  }
  const unknown = ignore.rules.filter((rule) => !known.includes(rule))
  if (unknown.length > 0) return `There is no rule called ${unknown.join(', ')}`
  if (unused.length > 0) {
    return `Nothing to ignore on the next line for ${unused.join(', ')}. Remove it from the comment`
  }
  return undefined
}

function findIgnores(file: string, text: string): Ignore[] {
  return text.split(/\r?\n/).flatMap((content, i) => {
    const rest = content.match(COMMENT)?.[1]
    if (rest === undefined) return []
    const [names = '', ...reason] = rest.split('--')
    return {
      file,
      line: i + 1,
      column: content.search(/\S/) + 1,
      rules: names.split(/[\s,]+/).filter(Boolean),
      reason: reason.join('--').trim(),
    }
  })
}
