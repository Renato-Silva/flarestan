import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { expect, it } from 'vitest'

// Runs small Workers in workerd, the real runtime, to prove that what the rules report does fail,
// and that what they accept does not.

/** Status and text of each response, or the reason the Worker did not start. */
async function run(top: string, handler: string, requests = 1): Promise<string[]> {
  const script = `${top}
    export default {
      async fetch(request, env, ctx) {
        try { ${handler} } catch (error) { return new Response(error.message, { status: 500 }) }
      },
    }`
  const options = convertV4MiniflareOptions({
    modules: true,
    script,
    compatibilityDate: '2026-10-01',
    serviceBindings: { API: () => new Response('up') },
    outboundService: () => new Response('up'),
    handleStructuredLogs() {},
  })
  const miniflare = new Miniflare(options)
  try {
    const results: string[] = []
    for (let i = 0; i < requests; i++) {
      const response = await miniflare.dispatchFetch(`http://localhost/${i + 1}`)
      results.push(`${response.status} ${await response.text()}`)
    }
    return results
  } catch {
    return ['did not start']
  } finally {
    await miniflare.dispose().catch(() => {}) // also rejects if the Worker did not start
  }
}

const ok = "return new Response('ok')"

it.concurrent.each([
  ['a fetched response', "g ??= await fetch('http://a')", 'g.clone()'],
  ['a response promise', "g ??= fetch('http://a')", '(await g).clone()'],
  ['a new response', "g ??= new Response('up')", 'g.clone()'],
])('shared-io-object: %s works once, then throws', async (_name, store, read) => {
  const [first, second] = await run('let g', `${store}; return ${read}`, 2)
  expect(first).toBe('200 up')
  expect(second).toContain('500 Cannot perform I/O on behalf of a different request')
})

it.concurrent('shared-io-object: text and empty responses can be shared', async () => {
  const text = await run(
    'let g',
    "g ??= await (await fetch('http://a')).text(); return new Response(g)",
    2,
  )
  expect(text).toEqual(['200 up', '200 up'])
  const empty = await run('let g', 'g ??= new Response(null, { status: 404 }); return g', 2)
  expect(empty).toEqual(['404 ', '404 '])
})

it.concurrent.each([
  ['fails for the next request if its own request ended', '', '500 This promise was created by'],
  ['works with waitUntil', 'ctx.waitUntil(g);', '200 up'],
])('shared-promise: an unfinished promise %s', async (_name, keep, expected) => {
  const slow = "g = new Promise((done) => setTimeout(done, 100, 'up'))"
  const code = `if (g) return new Response(await g); ${slow}; ${keep} ${ok}`
  const [, second] = await run('let g', code, 2)
  expect(second).toContain(expected)
})

it.concurrent('shared-promise: an imported key settles after its request has ended', async () => {
  const key =
    "crypto.subtle.importKey('raw', new Uint8Array(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])"
  const code = `if (g) return new Response((await g).type); g = ${key}; ${ok}`
  expect(await run('let g', code, 2)).toEqual(['200 ok', '200 secret'])
})

it.concurrent.each([
  'crypto.randomUUID()',
  'crypto.getRandomValues(new Uint8Array(4))',
  'setTimeout(() => {}, 1)',
  'setInterval(() => {}, 1000)',
  "const r = new Response('body')",
  'class A { static id = crypto.randomUUID() }',
  'const r = Response.json({})',
  "const r = Response.redirect('http://a/')",
  'const id = (() => crypto.randomUUID())()',
])('global-scope-io: %s stops the Worker from starting', async (code) => {
  expect(await run(code, ok)).toEqual(['did not start'])
})

it.concurrent.each(["fetch('http://a')", "caches.default.match('http://a')"])(
  'global-scope-io: %s always rejects',
  async (code) => {
    const top = `let message = 'no error'; const p = ${code}.catch((e) => { message = e.message })`
    const [result] = await run(top, 'await p; return new Response(message)')
    expect(result).toContain('Disallowed operation called within global scope')
  },
)

it.concurrent.each([
  'Date.now()',
  'Math.random()',
  'new Response(null)',
  "new Response(null, { status: 302, headers: { location: 'http://a/' } })",
  'Response.error()',
  'new Response(undefined)',
  '(function* () { yield crypto.randomUUID() })()',
])('global-scope-io: %s is allowed', async (code) => {
  expect(await run(`const x = ${code}`, ok)).toEqual(['200 ok'])
})

it.concurrent.each([
  ['the incoming request', 'const r = request'],
  ['a fetched response', "const r = await fetch('http://a')"],
  ['its clone', "const r = (await fetch('http://a')).clone()"],
  ['a response from a binding', "const r = await env.API.fetch('http://a')"],
  ['a variable with its headers', 'const { headers } = request; const r = { headers }'],
  ['a redirect', "const r = Response.redirect('http://a/')"],
])('immutable-headers: changing %s throws', async (_name, code) => {
  const [result] = await run('', `${code}; r.headers.set('x', '1'); ${ok}`)
  expect(result).toBe("500 Can't modify immutable headers.")
})

it.concurrent('immutable-headers: a copy can be changed', async () => {
  const code = "const a = await fetch('http://a'); const r = new Response(a.body, a)"
  expect(await run('', `${code}; r.headers.set('x', '1'); ${ok}`)).toEqual(['200 ok'])
})

it.concurrent('request-data-in-global: the next request reads the data', async () => {
  const code = "const seen = user; user = seen ? 'second' : 'first'; return new Response(seen)"
  expect(await run('let user = null', code, 2)).toEqual(['200 ', '200 first'])
})

it.concurrent.each([
  ['work()', 'no'],
  ['void work()', 'no'],
  ['work().catch(() => {})', 'no'],
  ['[1].forEach(async () => { await work() })', 'no'],
  ['ctx.waitUntil((async () => { work() })())', 'no'],
  ['ctx.waitUntil(work())', 'yes'],
  ['await work()', 'yes'],
])('unfinished-work: after "%s", is the work done? %s', async (code, expected) => {
  const top = `let done = 'no'
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const work = async () => { await pause(50); done = 'yes' }`
  const handler = `if (request.url.endsWith('/2')) { await pause(200); return new Response(done) }
    ${code}; ${ok}`
  expect(await run(top, handler, 2)).toEqual(['200 ok', `200 ${expected}`])
})

it.concurrent('unfinished-work: writing to the response goes on without await', async () => {
  const code = `const { readable, writable } = new TransformStream()
    const writer = writable.getWriter()
    const pump = async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      await writer.write(new TextEncoder().encode('streamed'))
      await writer.close()
    }
    pump()
    return new Response(readable)`
  expect(await run('', code)).toEqual(['200 streamed'])
})
