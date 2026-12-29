interface Fetcher {
  fetch(url: string): Promise<Response>
}

function helper(request: Request, response: Response) {
  request.headers.set('x', '1')
  response.headers.set('x', '1')
}

export default {
  async fetch(request: Request, env: { API: Fetcher }): Promise<Response> {
    request.headers.set('x', '1') // BAD error
    const response = await fetch('https://example.com')
    response.headers.set('x', '1') // BAD error
    response.headers.delete('x') // BAD error
    const cloned = response.clone()
    cloned.headers.append('x', '1') // BAD error
    const bound = await env.API.fetch('https://example.com')
    bound.headers.set('x', '1') // BAD error
    const cached = await (await caches.open('x')).match(request)
    cached?.headers.set('x', '1') // BAD error
    const redirect = Response.redirect('https://example.com')
    redirect.headers.set('x', '1') // BAD error

    const { headers: incoming } = request
    incoming.set('x', '1') // BAD error
    const fetched = response.headers
    fetched.set('x', '1') // BAD error
    const either = cached ?? (await fetch('https://example.com'))
    either.headers.set('x', '1') // BAD error

    const { headers: copied } = new Request(request)
    copied.set('x', '1')
    const fallback = cached ?? new Response('none')
    fallback.headers.set('x', '1')
    const copy = new Response(response.body, response)
    copy.headers.set('x', '1')
    let replaced = await fetch('https://example.com')
    replaced = new Response(replaced.body, replaced)
    replaced.headers.set('x', '1')
    const headers = new Headers(request.headers)
    headers.set('x', '1')
    helper(new Request(request), copy)
    return replaced
  },
}
