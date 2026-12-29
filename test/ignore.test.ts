import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'
import { selectRules } from '../src/rules/index.ts'

const run = async (name: string, ...rules: string[]) => {
  const found = await check(join(import.meta.dirname, 'fixtures', name), selectRules(rules))
  return found.map((f) => [f.line, f.rule, f.message.split('.')[0]])
}

const LEAK = 'Request data is stored in the global "user", where other requests can read it'
const leak = (line: number) => [line, 'request-data-in-global', LEAK]

it('ignores a finding only with its rule, a reason, and the comment right above it', async () => {
  expect(await run('ignores')).toEqual([
    ...[12, 14, 16, 18, 21, 23].map(leak),
    [11, 'ignore-comment', 'This comment ignores nothing'],
    [13, 'ignore-comment', 'This comment ignores nothing'],
    [15, 'ignore-comment', 'There is no rule called request-data'],
    [17, 'ignore-comment', 'Nothing to ignore on the next line for shared-io-object'],
    [19, 'ignore-comment', 'Nothing to ignore on the next line for request-data-in-global'],
  ])
})

it('does not call a comment unused when its rule did not run', async () => {
  expect(await run('ignores', 'sql-interpolation')).toEqual([])
  expect(await run('ignores', 'secret-in-vars')).toEqual([])
})

it('works in TOML, also when the reason names the var', async () => {
  expect(await run('ignores-toml')).toEqual([])
})
