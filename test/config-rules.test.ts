import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'
import { selectRules } from '../src/rules/index.ts'

const fixture = join(import.meta.dirname, 'fixtures/config-names')
const run = (rule: string) => check(fixture, selectRules([rule]))

it('unused-binding reports only the name the code never mentions', async () => {
  expect(await run('unused-binding')).toMatchObject([
    { severity: 'warning', message: expect.stringContaining('UNUSED is in'), line: 5, column: 72 },
  ])
})

it('secret-in-vars goes by the name or the value, and does not print the value', async () => {
  const findings = await run('secret-in-vars')
  expect(findings.map((f) => f.message.split(' ')[2])).toEqual(['API_KEY', 'DATABASE'])
  expect(JSON.stringify(findings)).not.toContain('hunter2')
})

it('unchecked-main reports a JavaScript main file that no rule can look at', async () => {
  const all = (name: string) => check(join(import.meta.dirname, 'fixtures', name))
  expect(await all('main-js')).toMatchObject([
    {
      rule: 'unchecked-main',
      severity: 'warning',
      message: expect.stringContaining('src/index.js is not checked'),
      line: 3,
    },
  ])
  expect(await all('main-js-allowed')).toMatchObject([{ rule: 'global-scope-io', line: 1 }])
  expect(await all('main-built')).toEqual([])
})
