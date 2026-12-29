let last: string | undefined

export class Room {}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    last = request.url
    return new Response(env.GREETING + env.API_KEY + last)
  },
  scheduled() {},
}
