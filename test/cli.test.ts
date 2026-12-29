import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const cli = join(import.meta.dirname, '../src/cli.ts')
// This fixture has an undeclared binding and nothing else wrong.
const worker = join(import.meta.dirname, 'fixtures/undeclared')

const run = (...args: string[]) =>
  spawnSync(process.execPath, [cli, worker, ...args], { encoding: 'utf8' })

it('runs every rule by default', () => {
  const { status, stdout } = run()
  expect(stdout).toContain('(undeclared-binding)')
  expect(status).toBe(1)
})

it('runs only the rules that are named', () => {
  expect(run('--rule', 'missing-export').status).toBe(0)
  expect(run('--rule', 'missing-export', '-r', 'undeclared-binding').status).toBe(1)
})

it('refuses a rule that does not exist', () => {
  const { status, stderr } = run('--rule', 'nope')
  expect(stderr).toContain('Unknown rule: nope. Available rules: undeclared-binding')
  expect(status).toBe(2)
})

it('checks several folders and prints JSON for other tools', () => {
  const other = join(import.meta.dirname, 'fixtures/exports-missing')
  const { stdout } = run(
    other,
    '--format',
    'json',
    '-r',
    'missing-export',
    '-r',
    'undeclared-binding',
  )
  const report = JSON.parse(stdout)
  expect(report).toMatchObject({ errors: 5, warnings: 0 })
  expect(report.findings[0]).toMatchObject({ rule: 'undeclared-binding', line: 8 })
})

it('fails on warnings only when asked to', () => {
  const folder = join(import.meta.dirname, 'fixtures/config-names')
  const only = (...args: string[]) =>
    spawnSync(process.execPath, [cli, folder, '-r', 'unused-binding', ...args]).status
  expect(only()).toBe(0)
  expect(only('--strict')).toBe(1)
})

it('exits with 2 if any folder cannot be checked', () => {
  const { status, stderr } = run(import.meta.dirname)
  expect(stderr).toContain('No Wrangler config found')
  expect(status).toBe(2)
})
