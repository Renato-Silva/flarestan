interface D1Database {
  prepare(query: string): { bind(...values: unknown[]): unknown }
  exec(query: string): unknown
}

const TABLE = 'users'
const COLUMNS: Record<string, string> = { name: 'name', age: 'born' }
const ORDERS = new Map([['new', 'id DESC']])
const ALLOWED = ['name', 'age']

export default {
  async fetch(request: Request, env: { DB: D1Database }): Promise<Response> {
    const { DB } = env
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const ids = searchParams.getAll('id')
    const limit = Number(searchParams.get('limit'))
    const order = searchParams.has('desc') ? 'DESC' : 'ASC'

    DB.prepare(`SELECT * FROM users WHERE id = '${id}'`) // BAD error
    DB.prepare("SELECT * FROM users WHERE id = '" + id + "'") // BAD error
    DB.exec(`DELETE FROM users WHERE id IN (${ids.join(',')})`) // BAD error
    const query = `SELECT * FROM users WHERE id = '${id}'`
    DB.prepare(query) // BAD error

    DB.prepare('SELECT * FROM users WHERE id = ?').bind(id)
    DB.prepare(`SELECT * FROM ${TABLE} ORDER BY id ${order} LIMIT ${limit}`)
    DB.prepare(`SELECT * FROM users WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids)
    const where = ' WHERE active = ?' + (id ? ' AND id = ?' : '')
    DB.prepare(`SELECT * FROM users${where}`)
    const filter = id ? ` WHERE id = '${id}'` : ''
    DB.prepare(`SELECT * FROM users${filter}`) // BAD error

    // The request picks one of our own values.
    const sort = searchParams.get('sort') ?? 'name'
    DB.prepare(`SELECT * FROM users ORDER BY ${COLUMNS[sort] ?? 'name'}`)
    DB.prepare(`SELECT * FROM users ORDER BY ${ORDERS.get(sort) || 'id'}`)
    const column = ALLOWED.includes(sort) ? sort : 'name'
    DB.prepare(`SELECT * FROM users ORDER BY ${column}`)
    DB.prepare(`SELECT * FROM users ORDER BY ${!ALLOWED.includes(sort) ? 'name' : sort}`)
    if (sort && ALLOWED.includes(sort)) DB.prepare(`SELECT * FROM users ORDER BY ${sort}`)

    // These checks do not limit what the request can send.
    DB.prepare(`SELECT * FROM users ORDER BY ${COLUMNS[sort] ?? sort}`) // BAD error
    DB.prepare(`SELECT * FROM users ORDER BY ${ALLOWED.includes(sort) ? 'name' : sort}`) // BAD error
    DB.prepare(`SELECT * FROM users ORDER BY ${ids.includes(sort) ? sort : 'name'}`) // BAD error
    if (id || ALLOWED.includes(sort)) DB.prepare(`SELECT * FROM users ORDER BY ${sort}`) // BAD error
    DB.prepare(`SELECT * FROM users ORDER BY ${sort}`) // BAD error

    if (!ALLOWED.includes(sort)) return new Response('Unknown column', { status: 400 })
    DB.prepare(`SELECT * FROM users ORDER BY ${sort}`)
    limit.toString()
    return new Response(`Not a query: ${id}`)
  },
}
