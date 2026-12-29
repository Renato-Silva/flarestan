interface D1Database {
  prepare(query: string): { bind(...values: unknown[]): unknown }
  exec(query: string): unknown
}

const TABLE = 'users'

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
    limit.toString()
    return new Response(`Not a query: ${id}`)
  },
}
