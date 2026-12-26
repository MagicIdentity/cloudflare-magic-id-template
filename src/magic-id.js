// Who is calling? Checks a Magic ID token on a Cloudflare Worker.
//
// This is the one file to copy into your own Worker. It needs the `webdaemon` package.
//
//   const config = readConfig(env)
//   const { daemon } = await verifyMagicId(request, config)   // throws MagicIdError
//
// The token says who is calling. It never says what they may do: anybody can run a daemon and
// sign a genuine token for themselves, with any permissions written in it. ALLOWED_DAEMONS is
// what lets a person in, and the token's own `scope` is never read here.
import { waitUntil } from 'cloudflare:workers'
import { Token } from 'webdaemon'

/** `status` is for the HTTP reply, `code` is for the page. */
export class MagicIdError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'MagicIdError'
    this.status = status
    this.code = code
  }
}

// Every way the library says "this token is wrong". Any other failure means "could not check".
const NOT_GENUINE =
  /^(Signature rejected|Token issuer|Token src|Party control signatory|App signatory|Unsupported token src|InvalidCharacterError)/

const HOST = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/

/**
 * Reads the two settings. Anything missing or misspelt is an error, never an open door.
 * APP_URL: the exact address people open the app at.
 * ALLOWED_DAEMONS: daemon hosts separated by spaces or commas, or the word `none`.
 */
export function readConfig(env) {
  const bad = (message) => new MagicIdError(500, 'config', message)
  if (!env.APP_URL || env.APP_URL.includes('YOUR-SUBDOMAIN')) throw bad('APP_URL is not set')
  let app
  try {
    app = new URL(env.APP_URL)
  } catch {
    throw bad('APP_URL is not an address')
  }
  if (app.protocol !== 'https:' || app.hash) throw bad('APP_URL must start with https:// and have no #')
  const list = env.ALLOWED_DAEMONS?.trim().toLowerCase()
  if (!list) throw bad('ALLOWED_DAEMONS is not set')
  const hosts = list === 'none' ? [] : list.split(/[\s,]+/).filter(Boolean)
  for (const host of hosts) {
    if (!HOST.test(host)) throw bad('ALLOWED_DAEMONS must hold daemon hosts only, such as person.example.com')
  }
  return { source: app.href, host: app.host, allowed: new Set(hosts) }
}

/**
 * Returns { daemon } for a genuine, current token from an allowed daemon. Otherwise throws:
 *   401 not verified, 403 the daemon named in the token is not on the list, 503 could not check.
 */
export async function verifyMagicId(request, { source, host, allowed }) {
  const refuse = (code, message) => new MagicIdError(401, code, message)
  const header = request.headers.get(Token.TOKEN_HEADER)
  if (!header) throw refuse('no-token', 'No Magic ID token')

  let token, issuer
  try {
    token = new Token(header)
    issuer = token.getIssuer()
  } catch {
    throw refuse('malformed', 'The token cannot be read')
  }
  if (token.getAud() !== `https://${host}`) throw refuse('audience', 'The token is for another service')
  if (token.getSrc() !== source) throw refuse('source', 'The token is from another app')
  try {
    token.checkPeriod() // verifySignatory does not check this
  } catch {
    throw refuse('expired', 'The token has expired')
  }

  // The list and the issuer come before the signature: checking a signature downloads the key
  // from the address the token names, and a stranger's token must not choose that address.
  const daemon = token.getCounterparty()
  if (!allowed.has(daemon)) throw new MagicIdError(403, 'not-allowed', `${daemon} may not use this app`)
  if (issuer.origin !== `https://${daemon}` || token.getSub() !== issuer.origin) {
    throw refuse('issuer', "The token was not issued by the caller's daemon")
  }

  // waitUntil lets the key download finish even if this visitor leaves. The library shares one
  // download between callers, and one cut off half way would fail everybody who comes after.
  const verified = token.verifySignatory()
  waitUntil(verified.catch(() => {}))
  try {
    await verified
  } catch (e) {
    if (NOT_GENUINE.test(String(e))) throw refuse('signature', 'The token is not genuine')
    // The answer is unknown, and nobody gets in on "unknown".
    console.error(`Could not check a token from ${daemon}: ${e}`)
    throw new MagicIdError(503, 'unavailable', "The caller's daemon did not confirm the token")
  }
  // Only the shell signs launch tokens. A token made by an app's own code is not a launch.
  if (token.getSignatorySrc() !== Token.Source.PARTY_CONTROL) {
    throw refuse('signatory', 'The token was not made by a launch')
  }
  return { daemon }
}
