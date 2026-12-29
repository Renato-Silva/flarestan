import { DurableObject } from './runtime'

interface Context {
  waitUntil(promise: Promise<unknown>): void
}

const work = async (name = '') => name
const log = (name: string) => name.trim()
const started = work('not in a handler')

class Base extends DurableObject {}

export class Room extends Base {
  fetch() {
    work() // a Durable Object stays alive until this is done
  }
}

class Service {
  save() {
    work() // BAD warning
  }
}

async function pump(writable: WritableStream) {
  const writer = writable.getWriter()
  await writer.close()
}

export default {
  async fetch(request: Request, _env: unknown, ctx: Context): Promise<Response> {
    work() // BAD warning
    void work() // BAD warning
    work().catch(() => {}) // BAD warning
    work() // BAD warning
      .then(log) // the finding is where the work starts
      .finally(() => {})
    request.url && work() // BAD warning
    request.url ? work() : log('no') // BAD warning
    fetch('https://example.com') // BAD warning
    ;['a'].forEach(async (name) => log(await work(name))) // BAD warning
    ctx.waitUntil(
      (async () => {
        work() // BAD warning
      })(),
    )

    await work()
    ctx.waitUntil(work())
    log('not a promise')
    ;['a'].forEach((name) => log(name))
    const job = work()
    job.catch(() => {})
    let later: Promise<string>
    later = work()
    new Service().save()

    // Streams go on while the response is sent.
    const { readable, writable } = new TransformStream()
    const body = (await fetch('https://example.com')).body
    body?.pipeTo(writable)
    pump(writable)
    const writer = writable.getWriter()
    writer.write('a')
    const send = async () => writer.close()
    send()
    request.body?.cancel()

    const socket = new WebSocket('wss://example.com')
    socket.addEventListener('message', () => {
      work()
    })
    return new Response(readable, { headers: { x: (await job) + (await later) + (await started) } })
  },
}
