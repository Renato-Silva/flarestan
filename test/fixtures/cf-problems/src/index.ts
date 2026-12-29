interface Binding {
  get(): string
}

interface Env {
  USED: Binding
  MISSING: Binding
  TOKEN: string
  STAGING: Binding
  PREVIEW: Binding
}

// MY_UNUSED is only mentioned here.
const names = ['API_KEY', 'DEMO_TOKEN', 'SECRET', 'SELF', 'OTHER', 'MY_UNUSED']

export default {
  async fetch(_request: Request, env: Env): Promise<Response> {
    const all = [env.USED, env.STAGING, env.PREVIEW, env.MISSING, env.TOKEN]
    return Response.json([names, all])
  },
}
