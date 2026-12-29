import { shared } from './state'

let user: string | null = null
let config: string | null = null
const state: Record<string, unknown> = {}
const cache = new Map<string, unknown>()
const log: string[] = []

const load = async (from: string) => from

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url
    const token = request.headers.get('authorization')

    user = await load(request.url) // BAD error
    user = token // BAD error
    state.path = pathname // BAD error
    state.all = { token } // BAD error
    shared.user = pathname // BAD error
    cache.set('last', url) // BAD error
    log.push(pathname) // BAD warning

    // One value for everyone, or one entry per key.
    config ??= await load('config')
    cache.set(pathname, token)
    const key = new Request('https://cache.internal/config')
    state.key = key.url
    state[pathname] = token

    // Not global.
    let local = token
    local = pathname
  },
}
