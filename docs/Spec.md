# Spec: Magic ID on Cloudflare Workers, 0.1.0

**Rule.** The Worker returns data only for a request carrying a valid Magic ID token from a daemon
on its list.

**Shape.** The platform's documented page-direct pattern (`guides/independent-client-server-app.md`):
the shell mints a token for the Worker's host, and the page sends it with each call. No cookie, no
stored session, no daemon-side code, no daemon memory or storage.

**Order of checks.** Settings, token present and readable, audience, app address, validity period,
list, issuer belongs to the caller, signature, signed by the shell. The list and issuer come before
the signature because checking a signature downloads a key from an address the token names. A 403 is
therefore about the daemon *named* in the token, which at that point is not proven.

**Never read:** the token's own `scope`, and the request's host. The expected address is a setting.

**Routes.** `GET /api/me`, `GET /api/records` (made-up records in code). Any other `/api/` path is
refused without a token. `GET /version` is open and returns only the version.

## Design review

Magic's Solutions Agent, 2026-12-26, two runs. The
second run is on this design. The verdict is evidence, not an approval.

| Rule | Verdict |
|---|---|
| 4a.1 token verification is never hand-rolled | builds-around |
| 4a.2, 4a.3, 4a.4, 4a.5, 4a.7, 4a.10, 4a.11, 4a.12, 4a.14 | conforms |
| 4a.6 drive-hosted identity, 4a.8 import boundary, 4a.9 version, 4a.13 loading | not determinable from the intake |
| 4b.1 build-around procedure | one build-around, below |

**The build-around.** A Worker cannot extend the daemon tab's base handler. It calls the platform
library for the period and signature, and adds the checks the library leaves to the app. It ships
closed (no list, no entry) and each refusal has a test.

**Open points answered.** 4a.8: `magic-id.js` decides, `worker.js` only wires. 4a.9: `VERSION` rises
with every deploy; there is no status route, since nothing is stored. 4a.13: the page shows
"Loading data", a bar, and a note after 6 seconds. No capability is checked, because the Worker
never trusts permissions written in the token.

## Code review

Independent review before deploy, 2026-12-26: no way found to reach data without a valid launch from
a listed daemon. Five findings, all fixed: a visitor leaving during a key download locked out later
callers (library fault, held off with `waitUntil`; a daemon silent for over 30 seconds could still
cause it); unknown failures were reported as forgeries; a malformed issuer gave 500; two README
steps were incomplete; nothing tested `run_worker_first`.

**Known and accepted.** A made-up token can tell whether a host is on the list (README).

## Proven live, 2026-12-26

On a deployed Worker, through magicid.app: first launch installs the app and brings a token; refused
with an empty list; let in once listed, after a refresh; refused on the next call once taken off the
list, with the page still open; a changed yml is picked up by Reload; a new tab asks to launch again;
a second daemon that is not on the list is signed in and refused.

**Precedent.** The store held no earlier launch into an app hosted outside a daemon.
