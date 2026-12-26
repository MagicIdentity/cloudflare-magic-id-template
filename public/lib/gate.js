// gate.js: the "Launch Agent" entry screen for an app on the Magic platform.
// Kit copy, published by Magic. Do not edit: download it again when the kit version changes.
// Needs shell-link.js beside it.
//
// A page opened from a plain link carries no tokens, so it cannot call its daemon. This gate
// shows the app's name and a "Launch Agent" button. The button reopens the same page through
// the shell, where the person signs in with their passkey, and the page comes back with its
// tokens. A page holding tokens issued for this page never shows the gate; tokens the tab holds
// for another page (the app's preview, say, when this is live) are dropped and the gate shows.
//
// Use, in the page's JS, before anything else:
//
//   import { openApp, gateError } from './gate.js'
//   const app = await openApp({ session: 'first-notes', title: 'First Notes' })
//   // openApp returns the BrowserApp when the page was launched with tokens. Otherwise it
//   // shows the gate and never resolves, so nothing below runs.
//   try { render(await load()) } catch (e) { gateError(e) }
//
// Options of openApp:
//   session the app's BrowserApp name: what openApp passes to BrowserApp.getInstance.
//           Required. No spaces (BrowserApp reference). Keep it the same for the app's life.
//   title   the heading on the gate, for people. Optional: defaults to the page's <title>.
//   host    the one daemon that should sign in (for a page only its owner opens). Optional.
// Launch Agent always signs in through magicid.app.
//
// Never call BrowserApp.getInstance yourself: openApp does it, with the session name. A
// second call with another name throws. Remove the template's own getInstance call.
// A place inside the app travels in the page's #fragment and survives the launch; never put
// it in the ?query, which is part of the app's identity.

import { BrowserApp } from 'https://webdaemon.online/latest/static/lib/dist/index.js'
import { launchUrl, readRoute } from './shell-link.js'

export const GATE_VERSION = '0.4.0'

const LOGO_ON_LIGHT = 'data:image/png;base64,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'
const LOGO_ON_DARK = 'data:image/png;base64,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'

const WORDS = {
  orphan: { msg: 'Sign in to open this app.', hint: 'You will be asked for your passkey.' },
  connecting: { msg: 'Opening…' },
  launch: { msg: 'The app did not start.', hint: 'Open it again from its link and press Launch Agent.' },
  refused: { msg: 'You are signed in, but the app did not accept you.', hint: 'Your account is not on the app\'s list. Ask the app\'s owner to add you.' },
  notGranted: { msg: 'You are signed in, but access has not been granted yet.', hint: 'Either the app is not installed on the daemon it calls, or your account has no grant there. Ask the app\'s owner to check.' },
  server: { msg: 'You are signed in, but the app\'s backend did not answer.', hint: 'Try again in a minute.' },
  connectLabel: 'Launch Agent',
  retry: 'Try again',
  foot: 'Secured by',
}

const CSS = `
body[data-gate="on"] > :not(#gate) { display: none !important; }
#gate[hidden], #gate [hidden] { display: none !important; }
body[data-gate="on"] {
  --g-bg: #ffffff; --g-surface: #f6f5fa; --g-text: #17151f; --g-soft: #55516b; --g-muted: #8a86a0;
  --g-border: #e3e1ec; --g-primary: #6d4aff; --g-on-primary: #ffffff;
  margin: 0 !important; background: var(--g-bg) !important;
}
#gate {
  box-sizing: border-box; min-height: 100vh; min-height: 100dvh; max-width: 440px; margin: 0 auto;
  display: grid; grid-template-rows: 1fr auto auto; gap: 24px;
  padding: calc(48px + env(safe-area-inset-top)) calc(24px + env(safe-area-inset-right)) calc(20px + env(safe-area-inset-bottom)) calc(24px + env(safe-area-inset-left));
  text-align: center; color: var(--g-text); background: var(--g-bg);
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; line-height: 1.45;
}
#gate *, #gate *::before { box-sizing: border-box; }
#gate .gate-hero { align-self: center; display: flex; flex-direction: column; align-items: center; gap: 16px; }
#gate .gate-title { margin: 0; font-size: 30px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; text-wrap: balance; }
#gate .gate-words { display: flex; flex-direction: column; gap: 8px; max-width: 34ch; }
#gate-msg { margin: 0; font-size: 18px; color: var(--g-soft); }
#gate-hint { margin: 0; font-size: 14px; color: var(--g-muted); }
#gate-problem { width: 100%; padding: 16px; border-radius: 10px; border: 1px solid var(--g-border); background: var(--g-surface); text-align: start; }
#gate-detail { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--g-soft); overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
#gate .gate-actions { display: flex; flex-direction: column; align-items: stretch; gap: 8px; width: 100%; }
#gate .gate-btn { min-height: 48px; padding: 0 20px; border-radius: 12px; border: 1px solid transparent; font: inherit; font-size: 17px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
#gate #gate-connect { background: var(--g-primary); color: var(--g-on-primary); }
#gate #gate-connect:disabled { cursor: progress; opacity: 0.85; }
#gate #gate-retry { background: transparent; color: var(--g-text); border-color: var(--g-border); }
#gate .gate-btn:focus-visible { outline: 3px solid var(--g-primary); outline-offset: 2px; }
#gate .gate-spin { display: none; width: 1.1em; height: 1.1em; border-radius: 50%; border: 2px solid rgba(255,255,255,0.4); border-top-color: var(--g-on-primary); animation: gate-turn 0.8s linear infinite; }
#gate[data-state="connecting"] .gate-spin { display: inline-block; }
#gate .gate-foot { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0; font-size: 12px; color: var(--g-muted); }
#gate .gate-foot img { height: 16px; width: auto; }
#gate .gate-on-dark { display: none; }
@keyframes gate-turn { to { transform: rotate(360deg); } }
@media (prefers-color-scheme: dark) {
  body[data-gate="on"] { --g-bg: #121019; --g-surface: #1c1926; --g-text: #f3f1fa; --g-soft: #c3bfd6; --g-muted: #8f8aa6; --g-border: #2f2b3d; --g-primary: #7f61ff; }
  #gate .gate-on-light { display: none; }
  #gate .gate-on-dark { display: inline-block; }
}
@media (prefers-reduced-motion: reduce) { #gate .gate-spin { animation: none; } }
@media (min-width: 640px) { #gate { grid-template-rows: 1fr auto 1fr; } #gate .gate-hero { align-self: end; } #gate .gate-foot { align-self: end; } }
`

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function mount(name) {
  if (document.getElementById('gate')) return
  const style = document.createElement('style')
  style.textContent = CSS
  document.head.appendChild(style)
  const gate = document.createElement('div')
  gate.id = 'gate'
  gate.hidden = true
  gate.innerHTML = `
    <div class="gate-hero">
      <h1 class="gate-title">${esc(name)}</h1>
      <div class="gate-words" role="status" aria-live="polite">
        <p id="gate-msg"></p><p id="gate-hint" hidden></p>
      </div>
      <div id="gate-problem" hidden><p id="gate-detail"></p></div>
    </div>
    <div class="gate-actions">
      <button type="button" id="gate-connect" class="gate-btn">
        <span class="gate-spin" aria-hidden="true"></span>
        <span>${WORDS.connectLabel}</span>
      </button>
      <button type="button" id="gate-retry" class="gate-btn" hidden>${WORDS.retry}</button>
    </div>
    <p class="gate-foot">
      <span>${WORDS.foot}</span>
      <img class="gate-on-light" src="${LOGO_ON_LIGHT}" alt="Magic">
      <img class="gate-on-dark" src="${LOGO_ON_DARK}" alt="Magic">
    </p>`
  document.body.prepend(gate)
  document.getElementById('gate-retry').addEventListener('click', () => location.reload())
}

const $ = (id) => document.getElementById(id)

/** state: orphan | connecting | problem. Hides the app while the gate shows. */
export function showGate(state, { msg = '', hint = '', detail = '', retry = false } = {}) {
  mount(document.title || 'App')
  const g = $('gate')
  g.hidden = false
  g.dataset.state = state
  document.body.dataset.gate = 'on'
  $('gate-msg').textContent = msg
  $('gate-hint').textContent = hint
  $('gate-hint').hidden = !hint
  $('gate-detail').textContent = detail
  $('gate-problem').hidden = state !== 'problem' || !detail
  $('gate-connect').hidden = !(state === 'orphan' || state === 'connecting')
  $('gate-connect').disabled = state === 'connecting'
  $('gate-retry').hidden = !retry
}

let OPTIONS = { host: undefined }

function connect() {
  showGate('connecting', WORDS.connecting)
  const at = readRoute(location.hash)
  location.href = launchUrl(`${location.origin}${location.pathname}`, {
    route: at?.route,
    params: at ? Object.fromEntries(at.params) : undefined,
    host: OPTIONS.host || undefined,
  })
}

/**
 * Start the page. Returns the BrowserApp when the page was launched with tokens. Otherwise
 * shows the gate and returns a promise that never resolves, so the caller's code stops.
 */
export async function openApp({ session, title, host, ...rest } = {}) {
  if ('shell' in rest) throw new Error("openApp: 'shell' was removed in kit 0.3.0: Launch Agent always signs in through magicid.app")
  if ('name' in rest) throw new Error("openApp: 'name' was replaced in kit 0.2.0 by 'session' (the BrowserApp name) and 'title' (the heading)")
  if (typeof session !== 'string' || !/^\S+$/.test(session)) throw new Error('openApp: session is required, with no spaces')
  OPTIONS = { host }
  mount(title || document.title || session)
  let app
  try {
    app = await BrowserApp.getInstance(session)
  } catch (e) {
    showGate('problem', { ...WORDS.launch, detail: String(e?.message ?? e) })
    return new Promise(() => {})
  }
  if (app.isOrphan()) return askToLaunch()
  let ours
  try {
    ours = issuedForThisPage(app)
  } catch (e) {
    showGate('problem', { ...WORDS.launch, detail: String(e?.message ?? e) })
    return new Promise(() => {})
  }
  if (!ours) {
    forget(session)
    return askToLaunch()
  }
  return app
}

function askToLaunch() {
  showGate('orphan', WORDS.orphan)
  $('gate-connect').addEventListener('click', connect)
  // Back from the shell without signing in, the browser may restore the "connecting" state.
  globalThis.addEventListener('pageshow', (ev) => { if (ev.persisted) showGate('orphan', WORDS.orphan) })
  return new Promise(() => {})
}

// Tokens serve only the page they were issued for. BrowserApp keeps a tab's tokens under the
// session name and checks them against the page only when they arrive in the launch link. A
// tab that moves from an app's preview page to its live page (same session name) would reuse
// the other install's tokens and read and write that install's memory. So a page whose stored
// token names another page forgets it and asks to launch again. (Kit 0.4.0.)
function issuedForThisPage(app) {
  const src = app.getToken().getSourceUrl()
  return src.origin === location.origin && src.pathname === location.pathname && src.search === location.search
}

function forget(session) {
  for (const key of ['Tokens', 'Party', 'AppUrl']) sessionStorage.removeItem(`${session}${key}`)
}

/**
 * Show a data-load failure on the gate, in words the person can act on. Known refusals get
 * their own state; anything else shows the raw message under a retry button.
 */
export function gateError(e) {
  const detail = String(e?.message ?? e)
  if (/may not use this app/i.test(detail)) return showGate('problem', { ...WORDS.refused, detail })
  if (/not granted|no permission|\b401\b/i.test(detail)) return showGate('problem', { ...WORDS.notGranted, detail })
  return showGate('problem', { ...WORDS.server, detail, retry: true })
}
