#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { parseArgs } from 'node:util'
import { check } from './check.ts'
import type { Finding } from './rule.ts'
import { selectRules } from './rules/index.ts'

const HELP = `Usage: flarestan [folder...] [options]

Checks the Worker in each folder, or in the current one.

  -r, --rule <name>    Run only this rule. Can be repeated
      --format <name>  text (default) or json
      --strict         Fail on warnings too
  -m, --mode <name>    Also evaluate cloudflare.config.ts with this mode. Can be repeated
  -h, --help           Show this help
  -v, --version        Show the version

Exit codes: 0 passed, 1 problems found, 2 could not check`

try {
  process.exitCode = await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 2
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rule: { type: 'string', multiple: true, short: 'r', default: [] },
      format: { type: 'string', default: 'text' },
      mode: { type: 'string', multiple: true, short: 'm', default: [] },
      strict: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  })
  if (values.help) {
    console.log(HELP)
    return 0
  }
  if (values.version) {
    const packageJson = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    console.log(JSON.parse(packageJson).version)
    return 0
  }
  if (values.format !== 'text' && values.format !== 'json') {
    throw new Error(`Unknown format: ${values.format}. Use text or json`)
  }

  const rules = selectRules(values.rule)
  const folders = positionals.length > 0 ? positionals : ['.']
  const findings: Finding[] = []
  let failed = 0
  for (const folder of folders) {
    try {
      findings.push(...(await check(folder, rules, values.mode)))
    } catch (error) {
      failed++ // the other folders still get their results
      console.error(`${folder}: ${error instanceof Error ? error.message : error}`)
    }
  }
  if (failed === folders.length) return 2

  for (const finding of findings) finding.file = relative(process.cwd(), finding.file)
  const errors = findings.filter((finding) => finding.severity === 'error').length
  const warnings = findings.length - errors

  if (values.format === 'json') console.log(JSON.stringify({ errors, warnings, findings }, null, 2))
  else {
    printText(findings)
    console.log(`${count(errors, 'error')}, ${count(warnings, 'warning')}`)
  }

  if (failed > 0) {
    console.error(`${count(failed, 'folder')} could not be checked`)
    return 2
  }
  return errors > 0 || (values.strict && warnings > 0) ? 1 : 0
}

function printText(findings: Finding[]): void {
  for (const f of findings) {
    console.log(`${f.file}:${f.line}:${f.column}  ${f.severity}  ${f.message}  (${f.rule})`)
  }
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}
