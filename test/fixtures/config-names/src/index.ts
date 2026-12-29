interface Env {
  USED: object
  UNUSED: object
  API_KEY: string
  DATABASE: string
  TOKEN_URL: string
  PUBLIC_API_KEY: string
  EMPTY_TOKEN: string
}

export default {
  fetch(_request: Request, env: Env): Response {
    const { DATABASE, API_KEY } = env
    const name = 'TOKEN_URL'
    return Response.json([
      env.USED,
      DATABASE,
      API_KEY,
      env[name],
      env['PUBLIC_API_KEY'],
      env.EMPTY_TOKEN,
    ])
  },
}
