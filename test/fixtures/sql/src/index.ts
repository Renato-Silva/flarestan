interface D1Database {
  prepare(query: string): { bind(...values: unknown[]): unknown }
  exec(query: string): unknown
}

const TABLE = 'users'
const COLUMNS: Record<string, string> = { name: 'name', age: 'born' }
const ORDERS = new Map([['new', 'id DESC']])
const ALLOWED = ['name', 'age']

function byWords(text: string): { sql: string; params: string[] } | null {
  const words = text.split(' ')
  if (words.length === 0) return null
  return { sql: words.map(() => 'name LIKE ?').join(' AND '), params: words }
}

const byId = (id: string) => {
  const sql = `id = '${id}'`
  return { sql, params: [] }
}

const byAnyWord = ({ text }: { text: string }) => ({
  sql: text
    .split(' ')
    .map((word) => `name LIKE '${word}'`)
    .join(' OR '),
})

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

    // Built in steps.
    let steps = 'SELECT * FROM users'
    DB.prepare(steps)
    if (id) steps += ' WHERE id = ?'
    steps += order === 'ASC' ? ' ORDER BY id' : ` ORDER BY ${sort}`
    DB.prepare(steps)
    if (id) steps += ` OR id = '${id}'`
    DB.prepare(steps) // BAD error
    let extra = ''
    if (id) extra = ` WHERE id = '${id}'`
    DB.prepare(`SELECT * FROM users${extra}`) // BAD error
    let direction = 'ASC'
    if (id) direction = 'DESC'
    DB.prepare(`SELECT * FROM users ORDER BY id ${direction}`)

    const safe = ['active = 1']
    const values: unknown[] = []
    if (id) {
      safe.push('id = ?')
      values.push(id)
    }
    DB.prepare(`SELECT * FROM users WHERE ${safe.join(' AND ')}`).bind(...values)
    const unsafe = ['active = 1']
    if (id) unsafe.push(`id = '${id}'`)
    DB.prepare(`SELECT * FROM users WHERE ${unsafe.join(' AND ')}`) // BAD error
    DB.prepare(['SELECT * FROM users', 'WHERE id = ?'].join(' '))
    DB.prepare(['SELECT * FROM users WHERE id =', id].join(' ')) // BAD error
    DB.prepare('SELECT * FROM users WHERE id = '.concat(id ?? '')) // BAD error
    DB.prepare('SELECT * FROM users'.concat(' WHERE id = ?'))
    DB.prepare(id ? `SELECT * FROM users WHERE id = '${id}'` : 'SELECT * FROM users') // BAD error
    DB.prepare(id ? 'SELECT * FROM users WHERE id = ?' : 'SELECT * FROM users')

    // Our own functions that return a part of a query.
    const words = byWords(id ?? '')
    if (words) DB.prepare(`SELECT * FROM users WHERE ${words.sql}`).bind(...words.params)
    const { sql } = byId(id ?? '')
    DB.prepare(`SELECT * FROM users WHERE ${sql}`) // BAD error
    DB.prepare(`SELECT * FROM users WHERE ${byAnyWord({ text: sort }).sql}`) // BAD error
    const body = (await request.json()) as { name: string }
    DB.prepare(`SELECT * FROM users WHERE name = '${body.name}'`) // BAD error
    limit.toString()
    return new Response(`Not a query: ${id}`)
  },
}
