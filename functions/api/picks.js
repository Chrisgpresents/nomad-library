// The saved film list for Nomad Over Normal's film-picks site (and anything else under nomadovernormal.com).
// Same account as the Library: the site calls this with credentials, and the Library's own sign-in cookie
// comes along because every site here is under nomadovernormal.com (same-site), so nothing about sign-in changes.
//   GET  /api/picks                       -> { signedIn, items: [{ l, f, t }] }   l = label, f = film slug, t = when saved
//   POST /api/picks { label, film, on }   -> save (on: true) or remove (on: false) one film
// Only pages on nomadovernormal.com (and its preview hosts) may call it from another origin.
import { json, liveUser } from "../../lib/core.js";

const MAX = 3000;
const okOrigin = o => /^https:\/\/([a-z0-9-]+\.)*nomadovernormal\.com$/.test(o || "");

function cors(request) {
  const o = request.headers.get("origin");
  if (!okOrigin(o)) return {};
  return {
    "access-control-allow-origin": o, "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400", vary: "origin",
  };
}

export const onRequestOptions = ({ request }) => new Response(null, { status: 204, headers: cors(request) });

async function load(env, uid) {
  const r = await env.DB.prepare("SELECT items FROM picklists WHERE uid = ?").bind(uid).first();
  try { return JSON.parse(r?.items || "[]"); } catch { return []; }
}

export async function onRequestGet({ request, env }) {
  const h = { ...cors(request), "cache-control": "no-store" };
  const uid = await liveUser(env, request);
  if (!uid) return json({ signedIn: false, items: [] }, { headers: h });
  return json({ signedIn: true, items: await load(env, uid) }, { headers: h });
}

export async function onRequestPost({ request, env }) {
  const h = { ...cors(request), "cache-control": "no-store" };
  const o = request.headers.get("origin");
  if (o && o !== new URL(request.url).origin && !okOrigin(o)) return json({ error: "Not allowed" }, { status: 403, headers: h });
  const uid = await liveUser(env, request);
  if (!uid) return json({ error: "Sign in first." }, { status: 401, headers: h });
  const b = await request.json().catch(() => ({}));
  const l = String(b.label || "").toLowerCase(), f = String(b.film || "").toLowerCase();
  if (!/^[a-z0-9-]{1,30}$/.test(l) || !/^[a-z0-9-]{1,120}$/.test(f)) return json({ error: "Bad film" }, { status: 400, headers: h });
  let items = (await load(env, uid)).filter(x => !(x.l === l && x.f === f));
  if (b.on) items.unshift({ l, f, t: Date.now() });
  items = items.slice(0, MAX);
  await env.DB.prepare("INSERT INTO picklists (uid, items, updated) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET items = excluded.items, updated = excluded.updated")
    .bind(uid, JSON.stringify(items), Date.now()).run();
  return json({ ok: true, items }, { headers: h });
}
