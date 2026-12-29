import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'
import { undeclaredBinding } from '../src/rules/undeclared-binding.ts'

const run = (name: string) =>
  check(join(import.meta.dirname, 'fixtures', name), [undeclaredBinding])

it('accepts bindings and vars that are in the config', async () => {
  expect(await run('declared')).toEqual([])
})

it('reports a binding that is not in the config', async () => {
  expect(await run('undeclared')).toEqual([
    expect.objectContaining({
      rule: 'undeclared-binding',
      severity: 'error',
      message: expect.stringContaining('CACHE'),
      file: expect.stringMatching(/undeclared\/src\/index\.ts$/),
      line: 8,
      column: 24,
    }),
  ])
})

it('reports by type: a string could be a secret, anything else has to be configured', async () => {
  const found = (await run('severity')).map((f) => [f.severity, f.message.split(' ')[0]])
  expect(found).toEqual([
    ['error', 'env.LIMITER'],
    ['warning', 'env.SECRET'],
    ['warning', 'env.OPTIONAL_LIMITER'],
    ['warning', 'env.MODE'],
  ])
})

it('finds every way of reading from env', async () => {
  const names = (await run('syntax')).map((f) => f.message.split(' ')[0])
  expect(names.sort()).toEqual([
    'env.BRACKETS',
    'env.CHAINED',
    'env.DESTRUCTURED',
    'env.DOT',
    'env.RENAMED',
    'env.SHARED',
    'env.SLICE',
    'env.THIS',
  ])
})

it('knows the env of a Hono app, whatever its type is called', async () => {
  const found = (await run('hono')).map((f) => [f.severity, f.message.split(' ')[0]])
  expect(found.sort()).toEqual([
    ['error', 'env.DESTRUCTURED'],
    ['error', 'env.INLINE'],
    ['error', 'env.PASSED'],
    ['error', 'env.ROUTE'],
  ])
})

it('accepts a binding that only a named environment has', async () => {
  expect(await run('environments')).toEqual([])
})
