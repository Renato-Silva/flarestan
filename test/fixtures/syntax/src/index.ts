import { type Binding, type Env, Room } from './room'

interface ImportMetaEnv {
  VITE: Binding
}

const settings = { NOT_ENV: 1 }

export default {
  vite: (env: ImportMetaEnv) => env.VITE,

  async fetch(_request: Request, env: Env): Promise<Response> {
    const { DESTRUCTURED, RENAMED: other } = env
    const maybe: Env | undefined = env
    return Response.json([
      env.DOT,
      env['BRACKETS'],
      maybe?.CHAINED,
      DESTRUCTURED,
      other,
      settings.NOT_ENV,
      new Room(env).read(),
    ])
  },
}
