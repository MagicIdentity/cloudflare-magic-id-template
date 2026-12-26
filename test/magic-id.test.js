// Runs the real Worker and its static files in Cloudflare's runtime, with throwaway keys and
// made-up daemons. Nothing here touches the network.
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createTestHarness, unstable_readConfig } from 'wrangler'

const APP = 'https://app.example.com/magic-id-demo.html'
const GOOD = 'https://good.example.com'
const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }
const newKey = () => crypto.subtle.generateKey(ALG, true, ['sign', 'verify'])
const [shellKey, appKey, evilKey] = await Promise.all([newKey(), newKey(), newKey()])
const jwk = (key) => crypto.subtle.exportKey('jwk', key.publicKey)

const APP_ISSUER = `/issuer/${'a'.repeat(32)}`
const daemons = {
  [`${GOOD}/device/1`]: { ok: { src: 'party:control', jwk: await jwk(shellKey) } },
  [`${GOOD}${APP_ISSUER}`]: { ok: { src: APP, jwk: await jwk(appKey) } },
  'https://evil.example.com/device/1': { ok: { src: 'party:control', jwk: await jwk(evilKey) } },
}

// The Worker's outgoing requests arrive at this process's fetch.
const realFetch = globalThis.fetch
let asked = []
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input)
  if (!url.includes('.example.com/')) return realFetch(input, init)
  asked.push(url)
  if (url.endsWith('/device/down')) return new Response('bad gateway', { status: 502 })
  return Response.json(daemons[url] ?? { error: 'No issuer' })
}

const settings = (vars, secrets) => ({ workers: [{ configPath: './wrangler.jsonc', vars, secrets }] })
const server = createTestHarness(settings({ APP_URL: APP }, { ALLOWED_DAEMONS: 'good.example.com' }))
before(() => server.listen())
beforeEach(() => { asked = [] })
after(async () => { await server.close(); globalThis.fetch = realFetch })

async function token(claims = {}, key = shellKey, changedAfterSigning = {}) {
  const payload = {
    iss: `${GOOD}/device/1`, aud: 'https://app.example.com', sub: GOOD, src: APP, scope: {},
    iat: Date.now() - 1000, exp: Date.now() + 3_600_000, ...claims,
  }
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  const sig = Buffer.from(await crypto.subtle.sign(ALG.name, key.privateKey, bytes)).toString('base64')
  return btoa(JSON.stringify({ ...payload, ...changedAfterSigning, sig }))
}

async function call(path, value, init = {}) {
  const reply = await server.fetch(`https://app.example.com${path}`, {
    ...init, redirect: 'manual', headers: value === undefined ? {} : { 'X-Tabserver-Token': value },
  })
  const text = await reply.text()
  let body
  try { body = JSON.parse(text) } catch { body = text }
  return { status: reply.status, headers: reply.headers, body }
}

test('a launched person on the list gets their identity and the records', async () => {
  const me = await call('/api/me', await token())
  assert.deepEqual([me.status, me.body], [200, { daemon: 'good.example.com' }])
  assert.equal(me.headers.get('cache-control'), 'no-store')
  assert.equal((await call('/api/records', await token())).body.records.length, 3)
})

const EVIL = { iss: 'https://evil.example.com/device/1', sub: 'https://evil.example.com' }
const refusals = {
  'no token': [401, 'no-token', () => undefined, 0],
  'a malformed token': [401, 'malformed', () => 'not-a-token', 0],
  'a token holding only null': [401, 'malformed', () => btoa('null'), 0],
  'a token whose issuer is not an address': [401, 'malformed', () => token({ iss: 'not a url' }), 0],
  'a signature that is not base64': [401, 'signature', async () => btoa(JSON.stringify({ ...JSON.parse(atob(await token())), sig: '***' }))],
  'an expired token': [401, 'expired', () => token({ iat: Date.now() - 9e6, exp: Date.now() - 6e6 }), 0],
  'a token from the future': [401, 'expired', () => token({ iat: Date.now() + 9e6, exp: Date.now() + 9.9e6 }), 0],
  'a token for another service': [401, 'audience', () => token({ aud: 'https://other.example.com' }), 0],
  'a token for the same host over http': [401, 'audience', () => token({ aud: 'http://app.example.com' }), 0],
  'a token from another app': [401, 'source', () => token({ src: 'https://other.example.com/x.html' }), 0],
  'a genuine daemon that is not on the list': [403, 'not-allowed', () => token(EVIL, evilKey), 0],
  'a listed name signed through another daemon': [401, 'issuer', () => token({ iss: EVIL.iss }, evilKey), 0],
  'a listed name signed with a stolen issuer address': [401, 'signature', () => token({}, evilKey)],
  'a token changed after signing': [401, 'signature', () => token({}, shellKey, { exp: Date.now() + 9e9 })],
  "a token made by an app's own code": [401, 'signatory', () => token({ iss: `${GOOD}${APP_ISSUER}` }, appKey)],
  'a key the daemon does not know': [503, 'unavailable', () => token({ iss: `${GOOD}/device/unknown` })],
  'a daemon that does not answer': [503, 'unavailable', () => token({ iss: `${GOOD}/device/down` })],
}
for (const [name, [status, code, make, requests]] of Object.entries(refusals)) {
  test(`refused: ${name}`, async () => {
    const reply = await call('/api/records', await make())
    assert.deepEqual([reply.status, reply.body.code], [status, code])
    assert.equal(reply.body.records, undefined)
    if (requests === 0) assert.deepEqual(asked, [], 'no key may be downloaded for this token')
  })
}

test('every /api/ address is refused without a token, whatever the method', async () => {
  for (const path of ['/api/', '/api/me', '/api/records', '/api/anything', '/api/__proto__']) {
    for (const method of ['GET', 'POST', 'DELETE', 'OPTIONS']) {
      assert.equal((await call(path, undefined, { method })).status, 401, `${method} ${path}`)
    }
  }
  assert.equal((await call('/api/anything', await token())).status, 404)
  assert.equal((await call('/api/me', await token(), { method: 'POST' })).status, 405)
})

test('a static file can never answer for an /api/ address', async () => {
  // Same settings, with a folder that holds a file at api/records.
  const { name, main, compatibility_date, assets } = unstable_readConfig({ config: './wrangler.jsonc' })
  const trap = createTestHarness({ workers: [{ config: {
    name, main, compatibility_date, vars: { APP_URL: APP, ALLOWED_DAEMONS: 'none' },
    assets: { ...assets, directory: './test/trap-assets' },
  } }] })
  try {
    await trap.listen()
    assert.equal((await trap.fetch('https://app.example.com/open.txt')).status, 200)
    assert.equal((await trap.fetch('https://app.example.com/api/records')).status, 401)
  } finally { await trap.close() }
})

test('the page and yml are public, are not redirected and are never cached', async () => {
  for (const file of ['/magic-id-demo.html', '/magic-id-demo.yml', '/magic-id-demo.js']) {
    const { status, headers } = await call(file)
    assert.equal(status, 200, file)
    assert.equal(headers.get('access-control-allow-origin'), '*', file)
    assert.equal(headers.get('cache-control'), 'no-store', file)
    assert.equal(headers.get('etag'), null, file)
  }
  assert.match((await call('/version')).body.version, /^\d+\.\d+\.\d+$/)
})

test('settings: an empty list lets nobody in, and a missing or wrong setting is an error', async () => {
  const cases = [
    [APP, 'none', 403, 'not-allowed'],
    [APP, ' ', 500, 'config'],
    [APP, 'https://good.example.com', 500, 'config'],
    [APP, '*', 500, 'config'],
    ['', 'good.example.com', 500, 'config'],
    ['https://magic-id-demo.YOUR-SUBDOMAIN.workers.dev/x.html', 'good.example.com', 500, 'config'],
  ]
  for (const [url, list, status, code] of cases) {
    await server.update(settings({ APP_URL: url }, { ALLOWED_DAEMONS: list }))
    const reply = await call('/api/me', await token())
    assert.deepEqual([reply.status, reply.body.code], [status, code], `${url} | ${list}`)
  }
  // Taking a person off the list: the same token that worked is refused.
  const same = await token()
  await server.update(settings({ APP_URL: APP }, { ALLOWED_DAEMONS: 'good.example.com, second.example.com' }))
  assert.equal((await call('/api/me', same)).status, 200)
  await server.update(settings({ APP_URL: APP }, { ALLOWED_DAEMONS: 'second.example.com' }))
  assert.equal((await call('/api/me', same)).status, 403)
})
