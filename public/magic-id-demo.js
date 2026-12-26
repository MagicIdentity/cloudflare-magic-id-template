import { gateError, openApp, showGate } from './lib/gate.js'

const $ = (id) => document.getElementById(id)

// Opened from a plain link there is no token: this shows "Launch Agent" and never returns.
const app = await openApp({ session: 'magic-id-demo', title: 'Magic ID Demo' })

/** Every data call goes through here, so every call carries the token. */
async function api(path) {
  const reply = await fetch(`/api/${path}`, {
    headers: { 'X-Tabserver-Token': app.getTokenBase64(location.host) },
  })
  const body = await reply.json()
  if (!reply.ok) throw Object.assign(new Error(`${reply.status} ${body.error}`), { code: body.code })
  return body
}

async function load() {
  $('app').hidden = false
  $('content').hidden = true
  $('loading').hidden = false
  $('slow').hidden = true
  const started = Date.now()
  const timer = setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000)
    if (seconds < 6) return
    $('slow').hidden = false
    $('slow').textContent = `This is slower than usual, still waiting (${seconds} s).`
  }, 1000)
  try {
    const [me, records] = await Promise.all([api('me'), api('records')])
    $('who').textContent = me.daemon
    $('records').replaceChildren(...records.records.map(({ company, stage }) => {
      const row = document.createElement('tr')
      row.append(...[company, stage].map((text) => Object.assign(document.createElement('td'), { textContent: text })))
      return row
    }))
    $('content').hidden = false
  } catch (e) {
    if (e.code === 'expired') {
      showGate('problem', {
        msg: 'Your access has expired.',
        hint: 'Open this page in a new tab and press Launch Agent.',
      })
    } else gateError(e)
  } finally {
    clearInterval(timer)
    $('loading').hidden = true
  }
}

$('reload').addEventListener('click', load)
load()
