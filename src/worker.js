import { MagicIdError, readConfig, verifyMagicId } from './magic-id.js'

const VERSION = '0.1.0' // raise it with every deploy

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

// Made-up records. In a real app this is your database.
const RECORDS = [
  { company: 'Example Bakery', stage: 'Meeting booked' },
  { company: 'Sample Shipping', stage: 'Offer sent' },
  { company: 'Demo Textiles', stage: 'Won' },
]

/** Each handler gets a caller who is already verified and on the list. */
const ROUTES = {
  '/api/me': ({ daemon }) => ({ daemon }),
  '/api/records': () => ({ records: RECORDS }),
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/version') return json({ version: VERSION })
    if (!pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404)

    // One check in front of every /api/ route, before the route is even looked up. A new route
    // cannot forget it.
    let caller
    try {
      caller = await verifyMagicId(request, readConfig(env))
    } catch (e) {
      if (e instanceof MagicIdError) return json({ error: e.message, code: e.code }, e.status)
      console.error(e)
      return json({ error: 'Something went wrong', code: 'error' }, 500)
    }

    const route = Object.hasOwn(ROUTES, pathname) && ROUTES[pathname]
    if (!route) return json({ error: 'Not found' }, 404)
    if (request.method !== 'GET') return json({ error: 'Use GET' }, 405)
    return json(route(caller))
  },
}
