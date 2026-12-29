import { join } from 'node:path'
import { expect, it } from 'vitest'
import { check } from '../src/check.ts'

const fixture = (name: string) => join(import.meta.dirname, 'fixtures', name)
const run = async (name: string, ...modes: string[]) =>
  (await check(fixture(name), undefined, modes)).map((f) => [f.line, f.rule, f.message])

it('checks the code against cloudflare.config.ts', async () => {
  const found = await run('cf-problems', 'staging')
  expect(found.map(([line, rule, message]) => [line, rule, String(message).slice(0, 47)])).toEqual([
    [18, 'undeclared-binding', 'env.MISSING is not in cloudflare.config.ts. If '],
    [18, 'undeclared-binding', 'env.TOKEN is not in cloudflare.config.ts. If it'],
    [17, 'unused-binding', 'UNUSED is in cloudflare.config.ts, but the code'],
    [10, 'missing-export', 'The config has a scheduled trigger, but the def'],
    [11, 'missing-export', 'The config has a queue trigger, but the default'],
    [12, 'missing-export', 'The config has an email trigger, but the defaul'],
    [28, 'missing-export', 'Durable Object class Room is not exported from '],
    [30, 'missing-export', 'Workflow class Signup is not exported from the '],
    [24, 'missing-export', 'Durable Object class Lobby is not exported from'],
    [18, 'secret-in-vars', 'The var API_KEY looks like a secret, and vars a'],
  ])
  expect(JSON.stringify(found)).toContain('declare it with bindings.secret()')
  expect(JSON.stringify(found)).not.toContain('hunter2')
})

it('needs --mode for a binding that only a mode of your own has', async () => {
  const messages = (await run('cf-problems')).map(([, , message]) => message)
  expect(messages.filter((m) => /STAGING|PREVIEW/.test(String(m)))).toEqual([
    expect.stringContaining('env.STAGING is not in cloudflare.config.ts'),
  ])
})

it('works with the Env that cf generates, and prefers this config to a Wrangler one', async () => {
  const leak = [[7, 'request-data-in-global', expect.any(String)]]
  expect(await run('cf-types')).toEqual(leak)
  expect(await run('cf-and-wrangler')).toEqual(leak)
})

it('explains a config that is not valid', async () => {
  await expect(run('cf-broken')).rejects.toThrow('cloudflare.config.ts')
  await expect(run('cf-throws')).rejects.toThrow(
    'cloudflare.config.ts could not be loaded: API_ORIGIN is not set',
  )
})
