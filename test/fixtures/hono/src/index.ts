import { type Context, Hono } from 'hono'

interface Binding {
  get(): string
}

type Things = {
  ROUTE: Binding
  PASSED: Binding
  DESTRUCTURED: Binding
  DECLARED: string
  MAYBE: string | undefined
  SETTING: string | boolean | undefined
  LIST?: string[]
  JSON_VAR: { host?: string } | undefined
}

// Not Hono's context, so its env is something else.
const other = { env: { OTHER: {} } }

const passed = (things: Things) => things.PASSED
const handler = (c: Context<{ Bindings: Things }>) => {
  const { DESTRUCTURED } = c.env
  return Response.json([
    DESTRUCTURED,
    c.env.DECLARED,
    c.env.MAYBE,
    c.env.SETTING,
    c.env.LIST,
    c.env.JSON_VAR,
    other.env.OTHER,
  ])
}

const inline = new Hono<{ Bindings: { INLINE: Binding } }>()
inline.get('/', (c) => c.text(c.env.INLINE.get()))

const app = new Hono<{ Bindings: Things }>()
app.get('/', (c) => c.text(c.env.ROUTE.get() + passed(c.env).get()))
app.get('/handler', handler)
app.route('/inline', inline)

export default app
