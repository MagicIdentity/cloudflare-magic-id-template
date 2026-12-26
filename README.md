# Magic ID on Cloudflare Workers

A small app on Cloudflare Workers that people open with their Magic ID. They press **Launch
Agent**, confirm with their passkey and they are in. No password, no session, no cookie.

Use it to learn how it works, then copy `src/magic-id.js` into your own Worker.

## How it works

```
person opens the page     no token yet, so the page shows "Launch Agent"
  -> magicid.app shell    the person confirms with a passkey
  -> back to the page     the address carries a signed token made for this Worker
  -> GET /api/records     the page sends the token in X-Tabserver-Token
  -> the Worker           checks the token and the list, then answers
```

**The page is public and holds no data. Data comes only from `/api/`, and every `/api/` call is
checked.** That is why no cookie is needed.

**A genuine token is not permission.** Anybody can run a daemon and get a genuine token. The
`ALLOWED_DAEMONS` list is what lets a person in.

## Set it up

You need Node 22 or later, a Cloudflare account, and your own daemon with a passkey.

1. `npm install`, then `npm test`. Everything runs on your computer.
2. `npx wrangler login`
3. In `wrangler.jsonc`, put your workers.dev subdomain in `APP_URL`. It is the full address of the
   page, ending in `/magic-id-demo.html`.
4. `npm run deploy`
5. `npx wrangler secret put ALLOWED_DAEMONS` and type `none`. Nobody can get in yet.
6. Open the page and press **Launch Agent**. You are signed in, and refused.
7. Run step 5 again with your daemon's host, for example `person.example.com`. Separate several
   with spaces. Wait a few seconds, then refresh the page.

You now see your daemon's name and three made-up records.

## Add it to your own app

1. Copy `src/magic-id.js` and install `webdaemon`. Add `APP_URL` and `ALLOWED_DAEMONS`.
2. Call `verifyMagicId` once, in front of every route that returns data, as `src/worker.js` does.
   Do not call it route by route: the one you forget is open.
3. Copy the `assets` settings from `wrangler.jsonc`, with every route that returns data in
   `run_worker_first`, and copy `public/_headers`. Without them the launch fails, or a static file
   can answer in place of your check.
4. Copy `public/lib/` and add the `<link rel="webdaemon">` line and a yml like
   `magic-id-demo.yml`. Start the page with `openApp`.
5. Send the token with every data request, as `api()` does in `magic-id-demo.js`.
6. If your app has users already, keep a table from daemon host to user. Leave `magic-id.js` as it
   is, set `ALLOWED_DAEMONS` to `none`, and pass the hosts from your table, in lower case:
   `verifyMagicId(request, { ...readConfig(env), allowed: new Set(hosts) })`.
   Never remove the list check: it also stops a stranger's token from choosing where the Worker
   downloads a key.
7. Copy the tests. Check the refusals before you check that you can get in.
8. If something else guards the app today, such as Cloudflare Access, prove all of this on a
   separate address first. Access also hides the yml, so the app cannot be installed behind it.

### When your app needs more than this

If the server writes private data into the HTML, or private files open from a plain link, this
pattern does not cover them: the browser does not send the token with those requests. Move that
data behind `/api/` if you can. If you cannot, exchange the token once for a short, `HttpOnly`
session cookie, and check the list on every request. This template does not include that.

## What the replies mean

| Status | Meaning |
|---|---|
| 401 | Not verified. `code` says why: `no-token`, `expired`, `audience`, `source`, `signature` and so on |
| 403 | The daemon named in the token is not on the list |
| 500 `config` | A setting is missing or misspelt |
| 503 | The person's daemon could not confirm the token. Nobody gets in on an unknown answer |

## Things that catch people out

- **The address is part of the identity.** `APP_URL` must match the page's address exactly.
  Staging and live are two apps, each with its own `APP_URL`.
- **`html_handling` must be `none`.** Cloudflare otherwise redirects `/page.html` to `/page`, which
  is a different address.
- **`run_worker_first` must cover every data route.** Cloudflare serves a matching static file
  before your code runs.
- **After changing the yml,** open its address and check that your change is there, since a deploy
  takes a few seconds to spread. Then press Reload on the app in the shell, and open the page in
  a new tab. An open tab keeps its old token.
- **A token lasts up to a day.** To stop somebody sooner, take them off the list. Their next call
  is refused.
- **`verifySignatory` does not check the expiry.** `magic-id.js` calls `checkPeriod` for that.
- **The list can be guessed at.** A made-up token gets 403 for a host that is not on the list and
  something else for one that is. If who your users are is itself a secret, answer 401 to both.
- **Your logs:** do not log the `X-Tabserver-Token` header.

## Files

| Path | What it is |
|---|---|
| `src/magic-id.js` | The check. Copy this one |
| `src/worker.js` | The demo API |
| `public/` | The page, its yml, and `lib/` (the Launch Agent screen, from Magic's app kit 0.4.0, unchanged) |
| `test/magic-id.test.js` | Every refusal, run in Cloudflare's runtime |
| `docs/Spec.md` | The design and what was checked |
