import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'
import { withWorker } from '../src/worker.ts'

const fixture = (name: string) => join(import.meta.dirname, 'fixtures', name)

it('reads binding names and source files', async () => {
  await withWorker(fixture('declared'), (worker) => {
    expect([...worker.bindings].sort()).toEqual(['CACHE', 'GREETING'])
    expect(worker.files.map((f) => f.fileName)).toEqual([join(fixture('declared'), 'src/index.ts')])
  })
})

it('explains a missing config', async () => {
  await expect(withWorker(import.meta.dirname, () => {})).rejects.toThrow(
    'No cloudflare.config.ts or Wrangler config found',
  )
})

it.each(['tsconfig-references', 'tsconfig-nested'])(
  'finds the main file when the root tsconfig.json does not have it: %s',
  async (name) => {
    await withWorker(fixture(name), (worker) => {
      expect(worker.main?.fileName).toBe(join(fixture(name), 'worker/index.ts'))
      expect(worker.files).toEqual([worker.main])
    })
    expect(await check(fixture(name))).toMatchObject([{ rule: 'undeclared-binding', line: 7 }])
  },
)

it('fails instead of passing when the main file would not be checked', async () => {
  await expect(check(fixture('tsconfig-without-main'))).rejects.toThrow(
    'worker/index.ts is not in any tsconfig.json',
  )
})

it('fails instead of passing when there are no files to check', async () => {
  await expect(check(fixture('tsconfig-empty'))).rejects.toThrow('has no files to check')
})
