interface Env {
  API_TOKEN: string
}

export default {
  fetch: (_request: Request, env: Env) => new Response(env.API_TOKEN),
}
