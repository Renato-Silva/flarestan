interface Env {
  CACHE: { get(key: string): Promise<string | null> }
  GREETING: string
}

export default {
  async fetch(_request: Request, env: Env): Promise<Response> {
    const name = await env.CACHE.get('name')
    return new Response(`${env.GREETING} ${name}`)
  },
}
