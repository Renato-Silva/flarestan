let last: Response | undefined
let pending: Promise<Response> | undefined
let body: ReadableStream | null = null
let entry: { response: Response; at: number } | undefined
let empty: Response | undefined
let text: string | undefined
let pendingText: Promise<string> | undefined
const cache = new Map<string, Response>()
const texts = new Map<string, string>()
const perRequest = new WeakMap<Request, Response>()
const SHARED_KEY = new Request('https://example.com')

export default {
  async fetch(request: Request): Promise<Response> {
    const response = await fetch('https://example.com')
    last = response // BAD error
    pending = fetch('https://example.com') // BAD error
    body = response.body // BAD error
    entry = { response, at: Date.now() } // BAD error
    cache.set(request.url, response) // BAD error

    perRequest.set(SHARED_KEY, response) // BAD error

    perRequest.set(request, response)
    empty = new Response(null, { status: 404 })
    text = await response.text()
    pendingText = fetch('https://example.com').then((r) => r.text())
    texts.set(request.url, text)
    const local = response
    return local ?? last ?? pending ?? body ?? entry ?? empty ?? pendingText
  },
}
