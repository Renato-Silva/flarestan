#!/usr/bin/env node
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
  -h, --help           Show this help

Exit codes: 0 passed, 1 problems found, 2 could not check`

try {
  process.exitCode = main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 2
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rule: { type: 'string', multiple: true, short: 'r', default: [] },
      format: { type: 'string', default: 'text' },
      strict: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.help) {
    console.log(HELP)
    return 0
  }
  if (values.format !== 'text' && values.format !== 'json') {
    throw new Error(`Unknown format: ${values.format}. Use text or json`)
  }

  const rules = selectRules(values.rule)
  const folders = positionals.length > 0 ? positionals : ['.']
  const findings = folders
    .flatMap((folder) => check(folder, rules))
    .map((finding) => ({ ...finding, file: relative(process.cwd(), finding.file) }))
  const errors = findings.filter((finding) => finding.severity === 'error').length
  const warnings = findings.length - errors

  if (values.format === 'json') console.log(JSON.stringify({ errors, warnings, findings }, null, 2))
  else printText(findings, errors, warnings)

  return errors > 0 || (values.strict && warnings > 0) ? 1 : 0
}

function printText(findings: Finding[], errors: number, warnings: number): void {
  for (const f of findings) {
    console.log(`${f.file}:${f.line}:${f.column}  ${f.severity}  ${f.message}  (${f.rule})`)
  }
  console.log(`${errors} errors, ${warnings} warnings`)
}
