// shell-link.js: a link that opens an app on the Magic platform through the shell, and,
// optionally, at one place inside it.
// Kit copy 0.4.0, published by Magic. Do not edit: download it again when the kit changes.
//
//   launchUrl(appUrl, { route, params, host, shell })   build the link (page or daemon side)
//   readRoute(location.hash)                            page: where the link asked to go
//
// Rules:
// - appUrl is the app's exact install URL.
// - The place inside the app travels in the #fragment, never in the ?query: the query is part
//   of the app's identity, so a query parameter would open a different app with no grants.
// - host is the daemon that should sign in. Pass it when the link has one recipient.
// - Every link goes through magicid.app, the shell your company's people use.

export const SHELLS = Object.freeze({
  "magicid.app": Object.freeze({
    label: "magicid.app",
    hint: "For people who signed up on magicid.app. The default.",
    origin: "https://magicid.app",
    menu: "https://magicid.app/shell/menu/menu.html",
  }),
});

export const DEFAULT_SHELL = "magicid.app";

export function isShellId(v) {
  return typeof v === "string" && Object.hasOwn(SHELLS, v);
}

export function routeFragment(route, params = {}) {
  if (!Array.isArray(route) || route.length === 0) {
    throw new Error("route: at least one segment");
  }
  const path = route.map((s) => {
    if (typeof s !== "string" || s === "") {
      throw new Error("route: empty segment");
    }
    return encodeURIComponent(s);
  }).join("/");
  const q = new URLSearchParams(params).toString();
  return `#/${path}${q ? `?${q}` : ""}`;
}

export function launchUrl(appUrl, opts = {}) {
  let open = appUrl;
  if (opts.route) {
    const u = new URL(appUrl);
    if (u.hash) throw new Error(`launchUrl: ${appUrl} already has a fragment`);
    u.hash = ""; // a bare trailing `#` would otherwise survive as `##/…`
    open = `${u.toString()}${routeFragment(opts.route, opts.params)}`;
  }
  const shell = opts.shell ?? DEFAULT_SHELL;
  if (!isShellId(shell)) {
    throw new Error(`launchUrl: unknown shell ${String(shell)}`);
  }
  const q = new URLSearchParams();
  q.set("webauthn", "1");
  if (opts.host) q.set("host", opts.host);
  q.set("open", open);
  return `${SHELLS[shell].menu}?${q.toString()}`;
}

export function readRoute(hash) {
  let h = String(hash ?? "");
  if (h.startsWith("#")) h = h.slice(1);
  const ae = h.indexOf("æ");
  if (ae !== -1) h = h.slice(0, ae);
  if (!h.startsWith("/")) return null;
  const qAt = h.indexOf("?");
  const path = qAt === -1 ? h : h.slice(0, qAt);
  const query = qAt === -1 ? "" : h.slice(qAt + 1);
  try {
    const route = path.split("/").filter((s) => s !== "").map((s) => decodeURIComponent(s));
    if (route.length === 0) return null;
    return { route, params: new URLSearchParams(query) };
  } catch {
    return null;
  }
}
