// A visitor who leaves while their daemon's key is downloading must not lock out the next one.
// The library shares one download between callers, so a download that is cut off would leave
// every later caller waiting on something that never finishes.
//
// This runs Cloudflare's runtime directly: the test server used in magic-id.test.js has a proxy
// in front, which hides the disconnect.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

const require = createRequire(import.meta.url)
const workerd = createRequire(require.resolve('wrangler/package.json'))('workerd').default
const APP = 'https://app.example.com/magic-id-demo.html'
const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }
const key = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify'])
const jwk = await crypto.subtle.exportKey('jwk', key.publicKey)

const listen = (server) => new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)))

// The daemon: answers with its key after one second.
let downloads = 0
const daemon = http.createServer(async (_, reply) => {
  downloads++
  await sleep(1000)
  reply.setHeader('Content-Type', 'application/json')
  reply.end(JSON.stringify({ ok: { src: 'party:control', jwk } }))
})
let runtime
after(() => { runtime?.kill(); daemon.close(); daemon.closeAllConnections() })

async function token() {
  const payload = {
    iss: 'https://good.example.com/device/1', aud: 'https://app.example.com', sub: 'https://good.example.com',
    src: APP, scope: {}, iat: Date.now() - 1000, exp: Date.now() + 3_600_000,
  }
  const sig = await crypto.subtle.sign(ALG.name, key.privateKey, new TextEncoder().encode(JSON.stringify(payload)))
  return btoa(JSON.stringify({ ...payload, sig: Buffer.from(sig).toString('base64') }))
}

test('a visitor who leaves during the key download does not lock out the next one', async () => {
  const daemonPort = await listen(daemon)
  const spare = http.createServer()
  const port = await listen(spare)
  await new Promise((done) => spare.close(done))

  const dir = mkdtempSync(join(tmpdir(), 'magic-id-'))
  execFileSync(process.execPath, [join(dirname(require.resolve('wrangler/package.json')), 'bin/wrangler.js'), 'deploy', '--dry-run', '--outdir', dir], { stdio: 'pipe' })
  writeFileSync(join(dir, 'test.capnp'), `
using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "app", worker = (
      modules = [(name = "worker.js", esModule = embed "worker.js")],
      compatibilityDate = "2026-12-01",
      bindings = [(name = "APP_URL", text = "${APP}"), (name = "ALLOWED_DAEMONS", text = "good.example.com")],
      globalOutbound = "daemon")),
    (name = "daemon", external = (address = "127.0.0.1:${daemonPort}", http = ()))
  ],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "app")]
);`)
  runtime = spawn(workerd, ['serve', join(dir, 'test.capnp')], { stdio: 'ignore' })

  const get = (path, headers = {}) => new Promise((done, fail) => {
    const request = http.get({ host: '127.0.0.1', port, path, headers, agent: false }, (reply) => {
      reply.resume()
      reply.on('end', () => done(reply.statusCode))
    })
    request.on('error', fail)
    request.setTimeout(5000, () => request.destroy(new Error('no answer in 5 seconds')))
  })
  for (let i = 0; ; i++) {
    try { assert.equal(await get('/version'), 200); break } catch (e) { if (i > 100) throw e; await sleep(50) }
  }

  const headers = { 'X-Tabserver-Token': await token() }
  const leaving = http.get({ host: '127.0.0.1', port, path: '/api/me', headers, agent: false })
  leaving.on('error', () => {})
  for (let i = 0; !downloads && i < 200; i++) await sleep(10)
  assert.equal(downloads, 1, 'the key download started')
  await sleep(200)
  leaving.socket.resetAndDestroy()
  await sleep(100)

  assert.equal(await get('/api/me', headers), 200)
})
