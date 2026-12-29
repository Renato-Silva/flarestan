import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import packageJson from '../package.json' with { type: 'json' }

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

it('still reports the other folders if one cannot be checked, and exits with 2', () => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [cli, import.meta.dirname, worker],
    { encoding: 'utf8' },
  )
  expect(stderr).toContain('No cloudflare.config.ts or Wrangler config found')
  expect(stderr).toContain('1 folder could not be checked')
  expect(stdout).toContain('(undeclared-binding)')
  expect(stdout).toContain('1 error, 0 warnings')
  expect(status).toBe(2)
})

it('does not print a result if nothing could be checked', () => {
  const { status, stdout } = spawnSync(process.execPath, [cli, import.meta.dirname], {
    encoding: 'utf8',
  })
  expect(stdout).toBe('')
  expect(status).toBe(2)
})

it('prints the version in package.json', () => {
  expect(run('--version').stdout.trim()).toBe(packageJson.version)
})
