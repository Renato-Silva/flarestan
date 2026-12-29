interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

interface Env {
  LISTED_SECRET: string
  SECRET: string
  MODE: 'live' | 'test'
  OPTIONAL_SECRET?: string
  LIMITER: Limiter
  OPTIONAL_LIMITER?: Limiter
}

export default {
  async fetch(_request: Request, env: Env): Promise<Response> {
    await env.LIMITER.limit({ key: env.LISTED_SECRET })
    await env.LIMITER.limit({ key: env.SECRET })
    await env.OPTIONAL_LIMITER?.limit({ key: env.MODE })
    return new Response(env.OPTIONAL_SECRET)
  },
}
