import { join } from 'node:path'
import { expect, it } from 'vitest'
import { withWorker } from '../src/worker.ts'

const fixture = (name: string) => join(import.meta.dirname, 'fixtures', name)

it('reads binding names and source files', () => {
  withWorker(fixture('declared'), (worker) => {
    expect([...worker.bindings].sort()).toEqual(['CACHE', 'GREETING'])
    expect(worker.files.map((f) => f.fileName)).toEqual([join(fixture('declared'), 'src/index.ts')])
  })
})

it('explains a missing config', () => {
  expect(() => withWorker(import.meta.dirname, () => {})).toThrow('No Wrangler config found')
})
