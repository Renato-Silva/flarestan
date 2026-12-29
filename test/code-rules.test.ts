import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'
import { selectRules } from '../src/rules/index.ts'

// Each fixture marks the lines its rule has to report. Every other line has to stay quiet.
it.each([
  ['request-data-in-global', 'globals', 7],
  ['shared-io-object', 'shared-io', 6],
  ['shared-promise', 'shared-promise', 3],
  ['global-scope-io', 'global-scope', 6],
  ['immutable-headers', 'headers', 7],
  ['sql-interpolation', 'sql', 10],
])('%s reports exactly the lines marked BAD', (rule, fixture, count) => {
  const folder = join(import.meta.dirname, 'fixtures', fixture)
  const lines = readFileSync(join(folder, 'src/index.ts'), 'utf8').split('\n')
  const expected = lines.flatMap((text, i) => {
    const severity = text.match(/\/\/ BAD (\w+)/)?.[1]
    return severity ? [[i + 1, severity]] : []
  })

  expect(expected).toHaveLength(count)
  expect(check(folder, selectRules([rule])).map((f) => [f.line, f.severity])).toEqual(expected)
})
