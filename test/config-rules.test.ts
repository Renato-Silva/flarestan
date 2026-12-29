import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'
import { selectRules } from '../src/rules/index.ts'

const fixture = join(import.meta.dirname, 'fixtures/config-names')
const run = (rule: string) => check(fixture, selectRules([rule]))

it('unused-binding reports only the name the code never mentions', () => {
  expect(run('unused-binding')).toMatchObject([
    { severity: 'warning', message: expect.stringContaining('UNUSED is in'), line: 5, column: 72 },
  ])
})

it('secret-in-vars goes by the name or the value, and does not print the value', () => {
  const findings = run('secret-in-vars')
  expect(findings.map((f) => f.message.split(' ')[2])).toEqual(['API_KEY', 'DATABASE'])
  expect(JSON.stringify(findings)).not.toContain('hunter2')
})
