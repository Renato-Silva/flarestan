import { shared } from './state'

let user: string | null = null
let config: string | null = null
const state: Record<string, unknown> = {}
const cache = new Map<string, unknown>()
const log: string[] = []
const seen = new Set<string>()
const handled = new WeakSet<Request>()

class Store {
  static user: string | null = null
  user: string | null = null
}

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
    seen.add(token ?? '') // BAD warning
    Object.assign(state, { token }) // BAD error
    ;({ token: user } = { token }) // BAD error
    ;[config] = [token] // BAD error
    ;(globalThis as any).user = token // BAD error
    Store.user = token // BAD error

    // One value for everyone, or one entry per key.
    config ??= await load('config')
    cache.set(pathname, token)
    const key = new Request('https://cache.internal/config')
    state.key = key.url
    state[pathname] = token

    // Not global.
    let local = token
    local = pathname
    ;[local] = [token]
    handled.add(request)
    const merged = Object.assign({}, state, { token })
    new Set<string>().add(pathname)
    const store = new Store()
    store.user = merged.token
  },
}
