import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'
import { missingExport } from '../src/rules/missing-export.ts'

const run = (name: string) => check(join(import.meta.dirname, 'fixtures', name), [missingExport])

it('reports handlers and classes the config needs', async () => {
  expect((await run('exports-missing')).map((f) => [f.line, f.message])).toEqual([
    [5, 'The config has crons, but the default export has no scheduled() handler'],
    [6, 'The config has consumers, but the default export has no queue() handler'],
    [10, 'Durable Object class Room is not exported from the main file'],
    [7, 'Workflow class Signup is not exported from the main file'],
  ])
})

it('accepts them when they are exported, also from another file', async () => {
  expect(await run('exports-present')).toEqual([])
})

it('finds handlers on a default class', async () => {
  expect(await run('exports-class')).toEqual([])
})
