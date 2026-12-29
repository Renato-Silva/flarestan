interface Context {
  waitUntil(promise: Promise<unknown>): void
}

const jobs = new Map<string, Promise<string>>()
const results = new Map<string, string>()
const perRequest = new WeakMap<Request, Promise<string>>()
let ready: Promise<string> | undefined
let kept: Promise<string> | undefined
let key: Promise<CryptoKey> | undefined

const load = async (key: string) => key

function plain(key: string) {
  const job = load(key)
  job.catch(() => jobs.delete(key))
  jobs.set(key, job) // BAD warning
  return job
}

function waited(key: string, ctx: Context) {
  const job = load(key)
  jobs.set(key, job)
  ctx.waitUntil(job.catch(() => jobs.delete(key)))
  return job
}

function waitedLater(key: string, ctx?: Context) {
  let job = jobs.get(key)
  if (!job) {
    job = load(key)
    jobs.set(key, job)
    const done = job.finally(() => jobs.delete(key))
    if (ctx) ctx.waitUntil(done)
  }
  return job
}

export default {
  async fetch(request: Request, _env: unknown, ctx: Context): Promise<Response> {
    ready ??= load('ready') // BAD warning
    jobs.set('inline', load('inline')) // BAD warning

    perRequest.set(request, load('mine'))
    kept ??= load('kept')
    ctx.waitUntil(kept)
    key ??= crypto.subtle.importKey('raw', new Uint8Array(32), 'HMAC', false, ['sign'])
    await key
    results.set(request.url, await load(request.url))
    const all = [plain('a'), waited('b', ctx), waitedLater('c', ctx), ready, kept]
    return Response.json(await Promise.all(all))
  },
}
