import { mine } from './mine'

const page = fetch('https://example.com') // BAD error
const id = crypto.randomUUID() // BAD error
crypto.getRandomValues(new Uint8Array(4)) // BAD error
setInterval(() => {}, 1000) // BAD error
const notFound = new Response('Not found', { status: 404 }) // BAD error

const empty = new Response(null, { status: 404 })
const started = Date.now() + Math.random()
const later = () => fetch('https://example.com')
const own = mine.randomUUID()

class Job {
  static id = crypto.randomUUID() // BAD error
  id = crypto.randomUUID()
  run = () => fetch('https://example.com')
}

export default {
  async fetch(): Promise<Response> {
    setTimeout(() => {}, 1)
    await later()
    return Response.json([page, id, notFound, empty, started, own, new Job(), crypto.randomUUID()])
  },
}
