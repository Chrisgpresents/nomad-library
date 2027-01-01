// Real-browser checks of the site's catalog loading, with the whole network mocked (nothing leaves the machine).
//   node test/browser.mjs [scenario-name-fragment]
// Needs Chrome (CHROME_PATH, or the usual Mac/Linux install) and puppeteer-core (npm install). Run tools/fetch_data.sh first. Large fixtures use the real catalogs published for
// the six finished libraries when available (set FIXTURE_DIR), otherwise generated rows.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL, fileURLToPath } from "node:url";

let puppeteer;
try { puppeteer = createRequire(import.meta.url)("puppeteer-core"); }
catch { puppeteer = createRequire(path.join(os.homedir(), "node_modules") + "/")("puppeteer-core"); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");   // works on Windows too
const PUBLIC = path.join(ROOT, "public");
const { shape } = await import(pathToFileURL(path.join(ROOT, "lib/core.js")).href);
const { onRequestGet: libraryApi } = await import(pathToFileURL(path.join(ROOT, "functions/api/library.js")).href);
// The real /api/library runs here in Node against a fake internet: library homepages from W.websites / W.pages,
// and BiblioCommons answering only for the libraries in W.libs.
const cacheStore = new Map();
globalThis.caches = { default: { async match(k) { return cacheStore.get(k.url)?.clone(); }, async put(k, r) { cacheStore.set(k.url, r.clone()); } } };
async function realLibraryApi(W, url) {
  cacheStore.clear();
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(String(input?.url || input));
    const g = u.href.match(/gateway\.bibliocommons\.com\/v2\/libraries\/([a-z0-9-]+)$/);
    if (g) { const hit = W.libs.find(l => l[0] === g[1]); return hit ? Response.json({ entities: { libraries: { [hit[0]]: { longName: hit[1], cmsUrl: `https://www.${Object.keys(W.websites).find(h => W.websites[h] === hit[0]) || hit[0] + ".org"}` } } } }) : new Response("{}", { status: 404 }); }
    const host = u.hostname.replace(/^www\./, "");
    const html = W.pages[host] ?? (W.websites[host] ? `<a href="https://${W.websites[host]}.bibliocommons.com/v2/search">Catalog</a>` : null);
    if (html == null) return new Response("nope", { status: 404 });
    const r = new Response(html, { status: W.walled?.[host] ? 403 : 200, headers: { "content-type": "text/html" } });
    Object.defineProperty(r, "url", { value: u.href });
    return r;
  };
  try {
    const env = { DB: { prepare: () => ({ bind: (...a) => ({ first: async () => { const hit = W.libs.find(l => l[0] === a[0]); return hit ? { slug: hit[0], name: hit[1] } : null; }, run: async () => ({}) }) }) } };
    const res = await libraryApi({ request: new Request(url), env, waitUntil() {} });
    return { status: res.status, body: await res.text() };
  } finally { globalThis.fetch = realFetch; }
}
const CHROME = process.env.CHROME_PATH || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p => fs.existsSync(p));
const FIXTURE_DIR = process.env.FIXTURE_DIR || "";
const ONLY = process.argv[2] || "";
const HOST = "library.nomadovernormal.com", SNAPHOST = "nomad-library-copies.pages.dev";
let pass = 0, fail = 0;
const results = [];
const ok = (c, msg) => { c ? pass++ : fail++; console.log(`  ${c ? "pass" : "FAIL"}: ${msg}`); };
const note = (k, v) => { results.push([k, v]); console.log(`  measure: ${k} = ${v}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", png: "image/png", woff2: "font/woff2", svg: "image/svg+xml", webmanifest: "application/manifest+json", ico: "image/x-icon", txt: "text/plain" };
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

// ---- fixtures ---------------------------------------------------------------------------------------
function makeRows(slug, n, { games = 0, prefix = slug.toUpperCase() } = {}) {
  const G = ["horror", "comedy", "drama", "action,thriller", "scifi", "family,animation", "documentary", "romance", "horror,foreign"];
  const rows = [];
  for (let i = 0; i < n; i++) {
    const g = i >= n - games;
    rows.push([`S${slug}C${i}`, g ? `${prefix} Game ${i}` : `${prefix} Movie ${i} ${["Alpha", "Bravo", "Charlie", "Delta"][i % 4]}`, "", g ? "g" : i % 2 ? "b" : "d",
      2000 + (i % 25), "", i % 3 ? 1 : 0, i % 5, g ? "" : G[i % G.length], !g && i % 40 === 7 ? 1 : 0, g ? ["Switch", "PS5", "Xbox One"][i % 3] : "",
      g ? 0 : +(4 + (i % 50) / 10).toFixed(1), g ? 0 : 1000 + i * 3, g ? "" : `tt${1000000 + i}`, g ? 0 : 1990 + (i % 35)]);
  }
  return rows;
}
const snapBody = (rows, finished = Date.now()) => zlib.gzipSync(JSON.stringify({ ver: finished, finished, total: rows.length, sc: "", rows }));
const copyStatusFile = libraries => ({ type: "application/json", body: JSON.stringify({ libraries }) });
function realRows(slug) {
  if (!FIXTURE_DIR) return null;
  for (const f of [`${slug}.json`, `${slug}.json.gz`]) {
    const p = path.join(FIXTURE_DIR, f);
    if (fs.existsSync(p)) { const b = fs.readFileSync(p); return JSON.parse(f.endsWith("gz") ? zlib.gunzipSync(b) : b); }
  }
  return null;
}

const DIR_DEFAULT = [
  ["Alpha Public Library", "Alphaville", "AA", 1000, "alpha"], ["Beta Public Library", "Betatown", "BB", 900, "beta"], ["Gamma Public Library", "Gammaburg", "GG", 800, "gamma"],
  ["Burlington County Library", "Westampton", "NJ", 363983, "bclsnj"], ["Chicago Public Library", "Chicago", "IL", 2746388, "chipublib"], ["Seattle Public Library", "Seattle", "WA", 762500, "seattle"],
  ["San Francisco Public Library", "San Francisco", "CA", 873965, "sfpl"], ["Alameda County Library", "Fremont", "CA", 400000, "aclibrary"], ["Algonquin Area Public Library District", "Algonquin", "IL", 30000, "aapld"],
  ["New York Public Library", "New York", "NY", 8800000, "nypl"],
  ["Roxbury Public Library", "Succasunna", "NJ", 22950, 0], ["Roxbury Library Association", "Roxbury", "NY", 2247, 0], ["Roxbury Free Public Library", "Roxbury", "VT", 1030, 0],
  ["Denville Free Public Library", "Denville", "NJ", 17107, 0], ["Free Library of Philadelphia", "Philadelphia", "PA", 1603797, 0],
  ["Robeson County Public Library", "Lumberton", "NC", 130000, 0], ["Malden Public Library", "Malden", "MA", 60000, 0],
  ["Pottsville Free Public Library", "Pottsville", "PA", 60113, 0], ["Pottstown Regional Public Library", "Pottstown", "PA", 45318, 0],
];
const TYPED = { alpha: "Alpha Public", beta: "Beta Public", gamma: "Gamma Public", bclsnj: "Burlington County", chipublib: "Chicago Public", seattle: "Seattle Public", sfpl: "San Francisco", aclibrary: "Alameda County", aapld: "Algonquin", nypl: "New York Public" };

// ---- the mocked world ---------------------------------------------------------------------------------
function world(over = {}) {
  return {
    libs: [["bclsnj", "Burlington County Library System"], ["alpha", "Alpha Public Library"], ["beta", "Beta Public Library"], ["gamma", "Gamma Public Library"], ["seattle", "The Seattle Public Library"], ["chipublib", "Chicago Public Library"], ["nypl", "The New York Public Library"]],
    snap: {},                    // slug -> { status, body, delay, headers }
    dir: DIR_DEFAULT, websites: {}, pages: {}, walled: {}, learned: {}, requests: [],
    me: { uid: null }, puts: [], wants: [], reqs: [], snapReqs: [], searchReqs: [], availReqs: [], oldSnapCalls: 0, searchFail: false, ...over,
  };
}
function liveItem(slug, id) {
  const n = +String(id).replace(/\D/g, "") || 0;
  return shape(slug, `L${slug}${n}`, { briefInfo: { title: `${slug.toUpperCase()} Live ${n}`, subtitle: "", format: n % 2 ? "BLURAY" : "DVD", publicationDate: "2011", subjectHeadings: [], genreForm: [] }, availability: { status: "AVAILABLE", availableCopies: 1, totalCopies: 2, heldCopies: 0 } });
}

async function newPage(browser, W, { ctx, seedState, idbBroken, viewport, askEmail } = {}) {
  const context = ctx || (await browser.createBrowserContext());
  const page = await context.newPage();
  await page.setViewport(viewport || { width: 1280, height: 900 });
  await page.setRequestInterception(true);
  const cdp = await page.createCDPSession(); await cdp.send("Network.setBypassServiceWorker", { bypass: true });
  await page.evaluateOnNewDocument((seed, broken, askEmail) => {
    if (navigator.serviceWorker) navigator.serviceWorker.register = () => new Promise(() => {});
    if (seed && !localStorage.getItem("nl")) localStorage.setItem("nl", JSON.stringify(seed));
    if (!askEmail) { localStorage.setItem("nl-email-asked", "1"); localStorage.setItem("nl-updates-done", "1"); } else window.__nlAskMs = 1500;   // the one-time updates prompt stays out of other tests
    if (broken) Object.defineProperty(window, "indexedDB", { get() { throw new Error("storage blocked"); } });
  }, seedState || null, !!idbBroken, !!askEmail);
  page.errors = [];
  page.on("pageerror", e => page.errors.push(String(e)));
  page.on("request", async req => {
    const u = new URL(req.url()), t0 = Date.now();
    const done = (status, body, type = "application/json", extra = {}) => req.respond({ status, contentType: type, body, headers: { "access-control-allow-origin": "*", ...extra } }).catch(() => {});
    try {
      if (u.hostname === SNAPHOST && W.realSnapHost) return req.continue();   // let this one go to the real GitHub host
      if (u.hostname === SNAPHOST) {
        const slug = decodeURIComponent(u.pathname.split("/").pop()).replace(/\.json\.gz$/, "");
        W.snapReqs.push({ slug, t: t0 });
        const f = W.snap[slug];
        if (!f) return done(404, "Not Found", "text/html");
        if (f.wait) await f.wait;
        if (f.delay) await sleep(f.delay);
        if (f.abort) return req.abort("connectionfailed").catch(() => {});
        return done(f.status || 200, f.body ?? Buffer.alloc(0), f.type || "application/gzip");
      }
      if (u.hostname.includes("syndetics") && W.pics) { W.coverReqs.push(u.search); if (W.pics.some(n => u.search.includes(n))) return done(200, fs.readFileSync(path.join(PUBLIC, "icons/icon-192.png")), "image/png"); }
      if (u.hostname.includes("contentcafe") && W.cafe) {   // value -> how many errors before the picture ("blank": no cover)
        const v = u.searchParams.get("Value"), k = (W.cafeReqs[v] = (W.cafeReqs[v] || 0) + 1);
        if (W.cafe[v] === "blank") return done(200, GIF, "image/gif");
        return k > (W.cafe[v] ?? 0) ? done(200, fs.readFileSync(path.join(PUBLIC, "icons/icon-192.png")), "image/png") : done(200, "UserID is not set to active.", "text/plain");
      }
      if (u.pathname === "/ix/covers.json") { W.altReqs = (W.altReqs || 0) + 1; return done(200, JSON.stringify(W.alt || {})); }
      if (u.hostname !== HOST) return u.pathname.match(/\.(gif|jpe?g|png)$/i) || u.hostname.includes("syndetics") ? done(200, GIF, "image/gif") : done(204, "");
      W.reqs.push(u.pathname);
      if (u.pathname.startsWith("/api/")) {
        const p = u.pathname;
        if (p === "/api/me") { if (req.method() === "PUT") { const b = JSON.parse(req.postData() || "{}"); W.puts.push(b); if (W.me.uid) W.me.data = b.data; return done(200, '{"ok":true}'); } return done(200, JSON.stringify(W.me)); }
        if (p === "/api/libs") return done(200, JSON.stringify(W.libs));
        if (p === "/api/library") { const r = await realLibraryApi(W, u.href); return done(r.status, r.body); }
        if (p === "/api/request") {
          const b = JSON.parse(req.postData() || "{}"); W.requests.push(b);
          if (b.name && b.st && b.url && !W.learned[`${b.name}|${b.st}`]) W.learned[`${b.name}|${b.st}`] = b.url;
          return done(200, '{"ok":true}');
        }
        if (p === "/api/catalogs") return done(200, JSON.stringify(W.learned));
        if (p === "/api/notify") { (W.notifies ||= []).push(JSON.parse(req.postData() || "{}")); return done(200, '{"ok":true}'); }
        if (p === "/api/auth/code-signup") { W.signup = JSON.parse(req.postData() || "{}"); W.me = { uid: "new1", data: W.signup.data || {}, passkeys: 0 }; return done(200, JSON.stringify({ ok: true, code: "ABCD-EFGH-JKLM-NPQR" })); }
        if (p === "/api/want") { W.wants.push(JSON.parse(req.postData() || "{}").lib); return done(200, '{"ok":true}'); }
        if (p === "/api/visit") { (W.visits ||= []).push(JSON.parse(req.postData() || "{}")); return done(200, '{"ok":true}'); }
        if (p === "/api/snap") { W.oldSnapCalls++; return done(200, '{"ver":0,"building":true}'); }
        if (p === "/api/search") {
          W.searchReqs.push(u.search);
          if (W.searchFail) return done(502, JSON.stringify({ error: "The library's catalog didn't answer. Try again in a minute." }));
          const lib = u.searchParams.get("lib"), pg = +u.searchParams.get("page") || 1;
          if (W.searchDelay) await sleep(W.searchDelay);
          return done(200, JSON.stringify({ total: 100, page: pg, pages: 4, rows: Array.from({ length: 25 }, (_, i) => liveItem(lib, (pg - 1) * 25 + i)) }));
        }
        if (p === "/api/avail" && W.availDown) { W.availReqs.push(u.search); return done(200, "{}"); }   // the gateway refusing our server
        if (p === "/api/avail") { W.availReqs.push(u.search); const out = {}; for (const id of (u.searchParams.get("ids") || "").split(",")) out[id] = { avail: false, copies: 0, total: 3, holds: 7 }; return done(200, JSON.stringify(out)); }
        return done(404, JSON.stringify({ error: "not mocked" }));
      }
      if (u.pathname === "/directory.json") return done(200, JSON.stringify({ v: 1, libs: W.dir }), "application/json", { "cache-control": "no-store" });
      let rel = u.pathname === "/" ? "/index.html" : u.pathname;
      let file = path.join(PUBLIC, rel);
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = fs.existsSync(file + ".html") ? file + ".html" : path.join(PUBLIC, "index.html");
      const ext = path.extname(file).slice(1);
      return done(200, fs.readFileSync(file), MIME[ext] || "application/octet-stream", { "cache-control": "no-store" });
    } catch (e) { req.abort().catch(() => {}); }
  });
  return { page, context };
}

async function openSaved(page) {          // every visit opens on the home page; a saved library gets a "Back to" button
  await page.waitForSelector("#resume:not([hidden])", { timeout: 15000 });
  await page.click("#resume");
}
const cards = page => page.$$eval("#grid .card", els => els.length);
const status = page => page.$eval("#status", e => e.textContent).catch(() => "");
async function waitCards(page, min = 1, timeout = 20000) {
  const t0 = Date.now();
  await page.waitForFunction(m => document.querySelectorAll("#grid .card").length >= m, { timeout, polling: 20 }, min);
  const t = Date.now() - t0;
  await page.evaluate(() => { const d = document.querySelector("#guestIntro"); if (d?.open) d.close(); });   // the one-time explanation for libraries we can't read
  if (await page.evaluate(() => history.state?.nl === "dialog")) await sleep(150);
  return t;
}
const titles = page => page.$$eval("#grid .card", els => els.slice(0, 40).map(e => e.textContent));
async function pickLibrary(page, slug) {
  await page.waitForSelector("#pickInput", { visible: true });
  await page.type("#pickInput", `https://${slug}.bibliocommons.com/v2/search`);
  await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
}

// The shelf shows one card per film (DVD, Blu-ray and reissues fold together; the first record speaks for the card).
// Written out here on its own so the expected counts don't come from the app's code.
function oneCardPerFilm(rows) {
  const art = /^(the|a|an|le|la|les|el|los|il)\s+/i;
  const nm = t => String(t || "").toLowerCase().trim().replace(/\s*[:(\[].*$/, "").replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(art, "").replace(/\s+/g, " ").trim();
  const seen = new Set(), out = [];
  for (const r of rows) {
    if (r[3] === "g") continue;
    const k = nm(r[1]) + "|" + (r[13] || r[4] || "") + "|" + (r[9] ? nm(r[2]) : "");
    if (!seen.has(k)) { seen.add(k); out.push(r); }
  }
  return out;
}

// ---- scenarios -----------------------------------------------------------------------------------------
const SCENARIOS = [];
const scenario = (name, fn) => SCENARIOS.push([name, fn]);

scenario("cold first visit, large real catalog: usable shelf time, then search/filters/games/detail", async b => {
  const rows = realRows("bclsnj") ? realRows("bclsnj").rows : makeRows("bclsnj", 28000, { games: 1600 });
  const W = world({ snap: { bclsnj: { body: snapBody(rows.length ? rows : []), delay: 700 } } });
  W.snap.bclsnj.body = snapBody(rows);
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  const t0 = Date.now(); await pickLibrary(page, "bclsnj");
  const tCards = await waitCards(page, 12);
  await page.waitForFunction(() => /\d[\d,]* titles/.test(document.querySelector("#status").textContent), { timeout: 20000 });
  const tUsable = Date.now() - t0;
  note("cold first usable shelf (ms, incl. 700 ms simulated host latency, 1 copy of " + rows.length + " rows)", tUsable);
  const st = await status(page);
  const n = +st.match(/([\d,]+) titles/)[1].replace(/,/g, "");
  ok(n > 10000 && !/loads live|copied|background/.test(st), `instant mode: "${st.slice(0, 80)}"`);
  ok(tUsable < 4500, `first usable shelf under 4.5 s (${tUsable} ms)`);
  ok(W.oldSnapCalls === 0 && W.searchReqs.length === 0, "no live search or old /api/snap call was needed");
  // search is local and instant
  const t1 = Date.now(); await page.type("#q", "zzzunlikely"); await page.waitForFunction(() => /^0 titles|Nothing/.test(document.querySelector("#status").textContent + document.querySelector("#more").textContent), { timeout: 5000 });
  note("local search response (ms)", Date.now() - t1);
  await page.$eval("#q", e => { e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForFunction(() => /\d[\d,]* titles/.test(document.querySelector("#status").textContent), { timeout: 5000 });
  // games tab
  await page.click('#fmt button[data-fmt="games"]');
  await page.waitForFunction(() => /games/.test(document.querySelector("#status").textContent), { timeout: 5000 });
  const gs = await status(page); ok(/\d[\d,]* games/.test(gs), `games tab: ${gs.slice(0, 40)}`);
  await page.click('#fmt button[data-fmt="all"]');
  // filters dialog opens and applies
  await page.click("#filtBtn"); await sleep(150);
  ok(await page.$eval("#filters", d => d.open), "filters dialog opens");
  await page.evaluate(() => document.querySelector("#filters").close()); await sleep(100);
  // detail + live availability
  await page.waitForSelector("#grid .card");
  await page.click("#grid .card"); await sleep(400);
  ok(await page.$eval("#detail", d => d.open), "detail opens");
  ok(W.availReqs.length === 0, "opening a title asks the gateway that refuses us nothing");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("a few old titles kept at the end don't make the whole shelf's date old (Las Vegas)", async b => {
  const full = Date.UTC(2026, 9, 23, 12), read = Date.UTC(2026, 11, 27, 18);
  const body = zlib.gzipSync(JSON.stringify({ ver: read, finished: read, full, adds: [[read, 390]], total: 400, sc: "", rows: makeRows("bclsnj", 400) }));
  const { page } = await newPage(b, world({ snap: { bclsnj: { body } }, availDown: true }));
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "bclsnj"); await waitCards(page, 12);
  await page.waitForFunction(() => /titles/.test(document.querySelector("#status").textContent), { timeout: 20000 });
  const st = await status(page);
  ok(/updated Dec 27/.test(st) && !/shelf status as of/.test(st), `most of it was read on Dec 27, so that's the date ("${st.slice(0, 90)}")`);
});

scenario("shelf status says how old it is when the live check can't answer", async b => {
  const full = Date.UTC(2026, 9, 24, 12), top = Date.UTC(2026, 10, 21, 18);
  const old = makeRows("bclsnj", 400), fresh = makeRows("bclsnj", 10, { prefix: "NEW" }).map((r, i) => (r[0] = `SbclsnjC9${i}000`, r[3] = "d", r));
  const body = zlib.gzipSync(JSON.stringify({ ver: top, finished: top, full, adds: [[top, 10]], total: 410, sc: "", rows: [...fresh, ...old] }));
  const W = world({ snap: { bclsnj: { body } }, availDown: true });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "bclsnj"); await waitCards(page, 12);
  await page.waitForFunction(() => /titles/.test(document.querySelector("#status").textContent), { timeout: 20000 });
  const st = await status(page);
  ok(/shelf status as of Oct 24/.test(st), `the shelf names the oldest status date, not the top-up's ("${st.slice(0, 90)}")`);
  ok(/updated Nov 21/.test(st), `the shelf says when the library was last read ("${st.slice(0, 90)}")`);
  const open = async (id, title) => {
    await page.click(`#grid .card[data-id="${id}"]`); await page.waitForSelector("#liveAv", { timeout: 5000 }); await sleep(600);
    const t = await page.$eval("#liveAv", e => e.textContent);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/asof-${title.replace(/\W+/g, "")}.png` });
    await page.evaluate(() => document.querySelector("#detail").close()); await sleep(100);
    return t;
  };
  const tNew = await open("SbclsnjC90000", "NEW Movie 0"), tOld = await open("SbclsnjC399", "BCLSNJ Movie 399");
  ok(/as of Nov 21/.test(tNew) && !/right now/.test(tNew), `a new arrival says when the top-up read it ("${tNew}")`);
  ok(/as of Oct 24/.test(tOld) && !/right now/.test(tOld), `an older title says the full copy's date ("${tOld}")`);
  ok(W.availReqs.length === 0, "and the gateway is not asked");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("genres combine: picked genres widen, Foreign and TV narrow, with the year range; chips remove one at a time", async b => {
  const real = realRows("chipublib");
  const rows = real ? real.rows : makeRows("chipublib", 6000);
  // Chicago's Polaris copy has no Foreign tag. Keep a known overlap in this filter test.
  rows.push(["foreign-horror", "Test foreign horror", "", "d", 1977, "", 1, 0, "horror,foreign", 0, "", 0, 0, "", 0]);
  const W = world({ snap: { chipublib: { body: snapBody(rows) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "chipublib");
  await waitCards(page, 12);
  await page.waitForFunction(() => /\d[\d,]* titles/.test(document.querySelector("#status").textContent), { timeout: 20000 });
  // the expected counts come straight from the rows, without the app's code
  const G = r => new Set(r[8] ? r[8].split(",") : []), Y = r => r[14] || r[4] || 0;
  const films = oneCardPerFilm(rows);
  const expect = (pick, y0 = 0, y1 = 9999) => {
    const narrow = pick.filter(g => g === "foreign" || g === "tv"), wide = pick.filter(g => !narrow.includes(g));
    return films.filter(r => { const g = G(r), y = Y(r);
      return (!y0 || (y && y >= y0)) && (y1 === 9999 || (y && y <= y1)) && narrow.every(n => g.has(n)) && (!wide.length || wide.some(w => g.has(w))); }).length;
  };
  const shown = async () => { const t = await status(page); const m = t.match(/([\d,]+) titles/); return m ? +m[1].replace(/,/g, "") : -1; };
  const pick = async k => { await page.click(`#filtBody [data-genre="${k}"]`); await sleep(60); };
  const setYears = (a, z) => page.evaluate((a, z) => {
    const y0 = document.querySelector("#y0"), y1 = document.querySelector("#y1");
    y0.value = a; y0.dispatchEvent(new Event("input", { bubbles: true })); y1.value = z; y1.dispatchEvent(new Event("input", { bubbles: true }));
  }, a, z);
  const close = async () => { await page.evaluate(() => document.querySelector("#filters").close()); await sleep(250); };
  // horror + thriller + crime, 1950 to 1985
  await page.click("#filtBtn"); await sleep(150);
  for (const k of ["horror", "thriller", "crime"]) await pick(k);
  const pressed = await page.$$eval('#filtBody [data-genre][aria-pressed="true"]', e => e.map(x => x.dataset.genre));
  ok(pressed.join() === "horror,thriller,crime", `three genres stay picked together (${pressed})`);
  await setYears(1950, 1985);
  const btn = await page.$eval("#filtShow", e => e.textContent);
  await close();
  const e1 = expect(["horror", "thriller", "crime"], 1950, 1985), s1 = await shown();
  ok(s1 === e1 && e1 > 0, `horror or thriller or crime, 1950 to 1985: ${s1} shown, ${e1} expected`);
  ok(btn.includes(e1.toLocaleString()), `the Show button counted the same (${btn})`);
  const tags = await page.$$eval("#active .tag", e => e.map(x => x.textContent.replace("×", "").trim()));
  ok(tags.join("|") === "Horror|Thriller|Crime|1950 to 1985", `one chip per genre plus the years (${tags.join("|")})`);
  // removing one chip removes only that genre
  await page.click('#active [data-clear="genre:thriller"]'); await sleep(250);
  const e2 = expect(["horror", "crime"], 1950, 1985), s2 = await shown();
  ok(s2 === e2, `thriller chip removed: horror or crime ${s2} shown, ${e2} expected`);
  // foreign + horror = foreign horror films
  await page.click("#filtBtn"); await sleep(150);
  await page.click('#filtBody [data-genre=""]'); await sleep(60);
  await pick("foreign"); await pick("horror"); await setYears(1920, new Date().getFullYear());
  await close();
  const e3 = expect(["foreign", "horror"]), s3 = await shown();
  ok(s3 === e3 && e3 > 0 && e3 < expect(["horror"]), `foreign horror: ${s3} shown, ${e3} expected (horror alone ${expect(["horror"])})`);
  // comedy + romance widen
  await page.click("#filtBtn"); await sleep(150);
  await page.click('#filtBody [data-genre=""]'); await sleep(60);
  await pick("comedy"); await pick("romance"); await pick("romance"); await pick("romance");
  await close();
  const e4 = expect(["comedy", "romance"]), s4 = await shown();
  ok(s4 === e4 && e4 > expect(["comedy"]), `comedy or romance (romance toggled off and on): ${s4} shown, ${e4} expected`);
  // Movies only narrows to non-TV rows, and picking TV shows unpicks it
  await page.click("#filtBtn"); await sleep(150);
  await pick("movies");
  await close();
  const isTv = r => !!r[9] || G(r).has("tv");
  const e5 = expect(["comedy", "romance"]) - oneCardPerFilm(rows).filter(r => isTv(r) && (G(r).has("comedy") || G(r).has("romance"))).length, s5 = await shown();
  ok(s5 === e5 && e5 > 0 && e5 <= e4, `comedy or romance, movies only: ${s5} shown, ${e5} expected`);
  await page.click("#filtBtn"); await sleep(150);
  await pick("tv");
  const p5 = await page.$$eval('#filtBody [data-genre][aria-pressed="true"]', e => e.map(x => x.dataset.genre));
  ok(p5.includes("tv") && !p5.includes("movies"), `TV shows and Movies only exclude each other (${p5})`);
  await close();
  // a collection narrows the shelf in the browser and keeps the genres picked
  await page.click("#filtBtn"); await sleep(150);
  const before = await page.$$eval('#filtBody [data-genre][aria-pressed="true"]', e => e.length);
  await page.click('#filtBody [data-coll="criterion"]'); await sleep(300);
  ok((await page.$$eval('#filtBody [data-genre][aria-pressed="true"]', e => e.length)) === before, "picking a collection keeps the genres");
  ok(await page.$eval('#filtBody [data-coll="criterion"]', e => e.getAttribute("aria-pressed")) === "true", "the collection chip is on");
  await close();
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("search finds actors, directors and genres", async b => {
  const real = realRows("chipublib");
  if (!real) { ok(true, "skipped: needs FIXTURE_DIR with chipublib.json.gz (real IMDb ids)"); return; }
  const rows = real.rows;
  const W = world({ snap: { chipublib: { body: snapBody(rows) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "chipublib");
  await waitCards(page, 12);
  await page.waitForFunction(() => /\d[\d,]* titles/.test(document.querySelector("#status").textContent), { timeout: 20000 });
  const count = async () => { const m = (await status(page)).match(/([\d,]+) titles/); return m ? +m[1].replace(/,/g, "") : -1; };
  const titles = () => page.$$eval("#grid .ttl", e => e.map(x => x.firstChild.textContent));
  const search = async q => { await page.$eval("#q", e => { e.value = ""; }); await page.type("#q", q); await sleep(1200); };
  // expected answers straight from the data files, without the app's code
  const films = oneCardPerFilm(rows), num = r => r[13] ? +String(r[13]).replace(/\D+/g, "") : 0;
  const people = k => JSON.parse(fs.readFileSync(path.join(PUBLIC, "ix/people", k + ".json"), "utf8"));
  const spielberg = new Set(people("sp")["steven spielberg"]);
  const want = films.filter(r => spielberg.has(num(r))).length;
  await search("spielberg");
  ok(want > 3 && (await count()) >= want, `"spielberg" finds his films (${await count()} shown, ${want} directed or acted in by him)`);
  await search("steven spielberg");
  const t2 = await titles();
  ok(t2.length > 3 && t2.some(t => /jaws|jurassic|raiders|e\.t\./i.test(t)), `"steven spielberg" shows his films (${t2.slice(0, 4).join(" | ")})`);
  const hanks = new Set(people("ha")["tom hanks"]);
  await search("tom hanks");
  try { await page.screenshot({ path: path.join(os.tmpdir(), "nl-search-tom-hanks.png") }); } catch {}
  const nh = await count(), wantH = films.filter(r => hanks.has(num(r))).length;
  ok(wantH > 3 && nh >= wantH && nh < wantH * 2, `"tom hanks" finds his films (${nh} shown, ${wantH} with him)`);
  await search("horror");
  const nHorror = films.filter(r => (r[8] || "").split(",").includes("horror")).length;
  ok((await count()) >= nHorror && nHorror > 50, `typing "horror" finds the horror genre (${await count()} shown, ${nHorror} tagged horror)`);
  await search("godfather");
  const wantG = films.filter(r => /godfather/i.test(r[1] + " " + r[2])).length;
  ok((await count()) === wantG, `"godfather" still finds titles only (${await count()} shown, ${wantG} titles or subtitles say Godfather)`);
  await search("zzzunlikely");
  ok((await count()) === 0, "nonsense still finds nothing");
});

scenario("a genre saved before genres could combine still opens as that one genre", async b => {
  const real = realRows("chipublib");
  const rows = real ? real.rows : makeRows("chipublib", 6000);
  const W = world({ snap: { chipublib: { body: snapBody(rows) } } });
  const { page } = await newPage(b, W, { seedState: { lib: "chipublib", libName: "Chicago Public Library", fmt: "all", genre: "western" } });
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await openSaved(page);
  await page.waitForFunction(() => /\d[\d,]* titles/.test(document.querySelector("#status").textContent), { timeout: 20000 });
  const n = oneCardPerFilm(rows).filter(r => (r[8] || "").split(",").includes("western")).length;
  const t = await status(page);
  ok(t.startsWith(n.toLocaleString() + " titles"), `old saved 'western' still filters (${t.slice(0, 30)}, expected ${n})`);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nl")));
  ok(Array.isArray(saved.genres) && saved.genres.join() === "western" && !("genre" in saved), `saved as a list now (${JSON.stringify(saved.genres)})`);
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("REAL copy host: the six finished libraries each open from GitHub in a fresh browser, then again warm", async b => {
  const libs = [["bclsnj", "Burlington County Library System", 28749], ["chipublib", "Chicago Public Library", 33453], ["seattle", "The Seattle Public Library", 19268], ["sfpl", "San Francisco Public Library", 41180], ["aclibrary", "Alameda County Library", 24201], ["aapld", "Algonquin Area Public Library", 16474]];
  const counts = {};
  // copies grow (and a library read through its own catalog can change size), so compare against today's copy
  const live = await fetch(`https://${SNAPHOST}/snap/index.json`).then(r => r.json()).catch(() => ({}));
  for (const [slug, name, fallback] of libs) {
    const total = live[slug]?.total || fallback;
    const W = world({ realSnapHost: true, libs: libs.map(l => [l[0], l[1]]) });
    const { page, context } = await newPage(b, W);          // a brand new browser profile: nothing cached
    await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#pickInput", { visible: true }); await page.type("#pickInput", `https://${slug}.bibliocommons.com/`);
    const t0 = Date.now(); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
    await page.waitForFunction(n => document.querySelector("#libBtn").textContent.includes(n) && /\d[\d,]* titles/.test(document.querySelector("#status").textContent) && document.querySelectorAll("#grid .card").length >= 12, { timeout: 30000 }, name.split(" ")[0]);
    const dt = Date.now() - t0, st = await status(page), n = +st.match(/([\d,]+) titles/)[1].replace(/,/g, "");
    counts[slug] = n;
    note(`cold ${slug} (${total.toLocaleString()} titles) first usable shelf from the real GitHub host (ms)`, dt);
    ok(n > total * 0.5 && n <= total && !/live|copied|background/.test(st), `${slug}: instant mode with ${n.toLocaleString()} titles (copy has ${total.toLocaleString()} rows)`);
    ok(W.searchReqs.length === 0 && W.oldSnapCalls === 0, `${slug}: no live search or old snapshot call`);
    await sleep(900);                                          // let it finish saving to the device
    await page.close();
    W.realSnapHost = false; W.snap[slug] = { abort: true };   // now the copy host is unreachable
    const p2 = (await newPage(b, W, { ctx: context })).page;
    await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
    const t1 = Date.now(); await openSaved(p2);
    await p2.waitForFunction(() => /\d[\d,]* titles/.test(document.querySelector("#status").textContent) && document.querySelectorAll("#grid .card").length >= 12, { timeout: 15000 });
    note(`warm ${slug} repeat visit, tap Back to library -> shelf, host unreachable (ms)`, Date.now() - t1);
    const n2 = +(await status(p2)).match(/([\d,]+) titles/)[1].replace(/,/g, "");
    ok(n2 === counts[slug], `${slug}: warm visit shows the same ${n2.toLocaleString()} titles`);
    await context.close();
  }
});

scenario("repeat visit: device copy opens at once, even with the copy host unreachable", async b => {
  const rows = makeRows("alpha", 8000, { games: 300 });
  const W = world({ snap: { alpha: { body: snapBody(rows), delay: 300 } } });
  const { page, context } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "alpha"); await waitCards(page, 12);
  await sleep(600);   // let the copy finish saving to this device
  await page.close();
  W.snap.alpha = { abort: true };                         // now the copy host is unreachable
  W.snapReqs.length = 0;
  const p2 = (await newPage(b, W, { ctx: context })).page;
  const t0 = Date.now(); await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await openSaved(p2); await waitCards(p2, 12);
  note("repeat visit: open site + tap Back to library -> shelf, host unreachable (ms)", Date.now() - t0);
  const st = await status(p2);
  ok(Date.now() - t0 < 2500, `opened from the device copy in under 2.5 s (${Date.now() - t0} ms)`);
  ok(/\d[\d,]* titles/.test(st) && !/live|copied/.test(st), `instant mode: "${st.slice(0, 60)}"`);
  ok(W.searchReqs.length === 0, "no live search needed");
});

scenario("old device copy (30 days) still opens immediately offline; refreshes when the host is back", async b => {
  const old = Date.now() - 30 * 864e5;
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 3000), old) } } });
  const { page, context } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "alpha"); await waitCards(page, 12); await sleep(500); await page.close();
  W.snap.alpha = { delay: 400, body: snapBody(makeRows("alpha", 3500), Date.now()) };
  const p2 = (await newPage(b, W, { ctx: context })).page;
  const t0 = Date.now(); await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await openSaved(p2); await waitCards(p2, 12);
  ok(Date.now() - t0 < 2500, `a 30 day old copy is used immediately (${Date.now() - t0} ms)`);
  ok(/3,000 titles|\d,\d{3} titles/.test(await status(p2)), "shows the saved copy first");
  await sleep(1500);
  W.snap.alpha = { abort: true };
  const p3 = (await newPage(b, W, { ctx: context })).page;
  await p3.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" }); await openSaved(p3); await waitCards(p3, 12);
  const s3 = await status(p3);
  ok(/3,500 titles/.test(s3) || /3,[45]\d\d titles/.test(s3), `the background refresh was saved (${s3.slice(0, 30)})`);
});

scenario("uncopied BiblioCommons library: popular shelf at once, one copy request, its own shelf when the copy lands", async b => {
  // the gateway refuses our server since 11.2026, so a library without a copy can't be browsed live any more
  const W = world({ snap: { "status.json": copyStatusFile({ beta: { state: "in progress", pagesDone: 5, pagesKnown: 50, formatsKnown: 1 } }) } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  const t0 = Date.now(); await pickLibrary(page, "beta");
  await page.waitForSelector("#guestIntro[open] progress", { timeout: 8000 });
  const intro = await page.$eval("#guestIntro", e => e.textContent.replace(/\s+/g, " "));
  ok(intro.includes("5 catalog pages collected") && !intro.includes("%"), "no percentage before all formats are known");
  ok(/We're copying/.test(intro), `the pop-up says it's being copied: "${intro.slice(2, 70)}"`);
  await page.evaluate(() => document.querySelector("#guestIntro").close());
  await waitCards(page, 12);
  note("uncopied library first shelf (ms)", Date.now() - t0);
  ok(Date.now() - t0 < 4000, `a shelf right away (${Date.now() - t0} ms)`);
  ok(/popular movies/.test(await status(page)), "meanwhile: the popular shelf");
  await page.click("#grid .card .cover"); await sleep(400);
  const check = await page.$eval("#detailBody", e => [...e.querySelectorAll("a.btn")].find(a => /Check at/.test(a.textContent))?.href);
  ok(check && check.startsWith("https://beta.bibliocommons.com/v2/search?query="), `Check at searches the library's own catalog (${check})`);
  await page.evaluate(() => document.querySelector("#detail").close()); await sleep(300);
  ok(W.wants.filter(w => w === "beta").length === 1, `one copy request (${JSON.stringify(W.wants)})`);
  ok(W.searchReqs.length === 0, "no live gateway search");
  W.snap.beta = { body: snapBody(makeRows("beta", 60)) };
  await page.reload({ waitUntil: "domcontentloaded" });
  await openSaved(page).catch(() => {});
  await page.waitForFunction(() => /\d+ titles/.test(document.querySelector("#status")?.textContent || ""), { timeout: 15000 });
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem("nl")).lib) === "beta", "once the copy lands, the library's own shelf");
  ok(W.oldSnapCalls === 0, "old /api/snap never called");
});

scenario("copy host unreachable on a first visit: live shelf, registered once, no loop", async b => {
  const W = world({ snap: { gamma: { abort: true } } });
  const { page, context } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  const t0 = Date.now(); await pickLibrary(page, "gamma"); await waitCards(page, 12);
  ok(Date.now() - t0 < 3500, `live shelf anyway (${Date.now() - t0} ms)`);
  await sleep(2500);
  ok(W.wants.length === 1 && W.wants[0] === "gamma", `registered once despite a transient failure (${W.wants.length})`);
  ok(W.snapReqs.length === 1, `one attempt, not a retry loop (${W.snapReqs.length} requests)`);
  const tt = await page.$eval("#copyToast", e => e.textContent).catch(() => "");
  ok(/Couldn't reach the saved collection/.test(tt), `corner card is honest: "${tt.slice(0, 70)}"`);
});

scenario("slow copy: browse live at once, copy joins later without yanking a search", async b => {
  const rows = makeRows("alpha", 6000);
  const W = world({ snap: { alpha: { body: snapBody(rows), delay: 5000 } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  const t0 = Date.now(); await pickLibrary(page, "alpha"); await waitCards(page, 12);
  ok(Date.now() - t0 < 3500, `live shelf shown before the slow copy (${Date.now() - t0} ms)`);
  ok((await titles(page))[0].includes("Live"), "showing live results");
  await page.waitForFunction(() => /6,000 titles|\d,\d{3} titles/.test(document.querySelector("#status").textContent) && !document.querySelector("#grid .card").textContent.includes("Live"), { timeout: 12000 });
  ok(!(await page.$("#copyToast")), "switched to the instant copy once it arrived (no search was active), and the card is gone");
  // second half: an active search must not be replaced
  const W2 = world({ snap: { beta: { body: snapBody(makeRows("beta", 6000)), delay: 5000 } } });
  const p2 = (await newPage(b, W2)).page;
  await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(p2, "beta"); await waitCards(p2, 12);
  await p2.type("#q", "Live 3"); await p2.evaluate(() => document.querySelector("#searchForm").requestSubmit()); await sleep(900);
  const before = await titles(p2);
  await sleep(6000);
  const after = await titles(p2);
  ok(JSON.stringify(before) === JSON.stringify(after) && (await p2.$eval("#q", e => e.value)) === "Live 3", "an active search is left alone when the copy arrives");
  const ready = await p2.$eval("#copyToast", e => e.textContent).catch(() => "");
  ok(/ready/.test(ready) && /Open it/.test(ready), `a ready card appears instead (${ready.slice(0, 50)})`);
  await p2.$eval("#q", e => { e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); }); await sleep(300);
  await p2.click("#openReadyCopy"); await p2.waitForFunction(() => /\d,\d{3} titles/.test(document.querySelector("#status").textContent), { timeout: 8000 });
  ok(!(await p2.$("#copyToast")), "opening the full collection removes the card");
});

scenario("bad static data: corrupt, wrong shape, HTML 200, truncated gzip all fall back to live and are never saved", async b => {
  const good = JSON.stringify({ ver: 1, finished: Date.now(), total: 2, sc: "", rows: makeRows("alpha", 2) });
  const cases = { corrupt: Buffer.from("not json at all"), htmlok: Buffer.from("<html>home</html>"), shape: zlib.gzipSync(JSON.stringify({ rows: [[1, 2, 3]], finished: Date.now() })), trunc: zlib.gzipSync(good).subarray(0, 20), empty: zlib.gzipSync(JSON.stringify({ rows: [], finished: Date.now() })) };
  for (const [name, body] of Object.entries(cases)) {
    const W = world({ snap: { alpha: { body } } });
    const { page, context } = await newPage(b, W);
    await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
    await pickLibrary(page, "alpha"); await waitCards(page, 12);
    ok((await titles(page))[0].includes("Live"), `${name}: falls back to live results`);
    await sleep(300); await page.close();
    const p2 = (await newPage(b, W, { ctx: context })).page;
    await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" }); await openSaved(p2); await waitCards(p2, 12);
    ok((await titles(p2))[0].includes("Live"), `${name}: nothing bad was saved on the device`);
    await p2.close();
  }
});

scenario("IndexedDB unavailable: site still works, copy re-downloaded", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 3000)), delay: 200 } } });
  const { page } = await newPage(b, W, { idbBroken: true });
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "alpha"); await waitCards(page, 12);
  await page.waitForFunction(() => /\d,\d{3} titles/.test(document.querySelector("#status").textContent), { timeout: 8000 });
  ok(true, "instant copy works without any storage");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("rapid library switching: a slow copy for the library you left never replaces the current one", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 3000)), delay: 6000 }, beta: { body: snapBody(makeRows("beta", 3000)), delay: 100 } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "alpha"); await sleep(300);
  await page.evaluate(() => document.querySelector("#libBtn").click()); await sleep(200); await page.evaluate(() => document.querySelector("#addLib")?.click()); await sleep(300);
  // back on the home page: choose the other library
  await page.waitForSelector("#pickInput", { visible: true });
  await page.$eval("#pickInput", e => { e.value = ""; }); await page.type("#pickInput", "https://beta.bibliocommons.com/");
  await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await waitCards(page, 12);
  await page.waitForFunction(() => /\d,\d{3} titles/.test(document.querySelector("#status").textContent), { timeout: 8000 });
  await sleep(7000);   // alpha's slow copy has arrived by now
  const t = await titles(page);
  ok(t.every(x => x.includes("BETA")), `still showing Beta after Alpha's copy arrived (${t[0]})`);
  ok(await page.$eval("#libBtn", e => /Beta/.test(e.textContent)), "header still names Beta");
});

scenario("favorites, watchlist and account state: a signed-in account's data is shown and saved, nothing is deleted", async b => {
  const fav = { id: "Salphac3", title: "ALPHA Movie 3 Delta", sub: "", f: "d", fmt: "DVD", disc: 2003, img: null, avail: true, holds: 0, genres: [], tv: false, plat: "", r: 0, v: 0, imdb: null, fy: null, url: "https://alpha.bibliocommons.com/v2/record/Salphac3", n: 3, lib: "alpha", added: Date.now() };
  const data = { lib: "alpha", libName: "Alpha Public Library", faves: { "alpha:Salphac3": fav }, watch: null };
  const W = world({ me: { uid: "u1", data, passkeys: 1 }, snap: { alpha: { body: snapBody(makeRows("alpha", 400)) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await openSaved(page); await waitCards(page, 12, 15000);
  ok(await page.$eval("#acctBtn", e => !/Sign in/.test(e.textContent)), "account button shows signed-in state");
  await page.evaluate(() => document.querySelector('[data-tab="faves"]').click()); await sleep(500);
  ok((await page.$$eval("#favGrid .card", e => e.length)) >= 1, "the saved favorite is listed");
  await page.evaluate(() => document.querySelector('[data-tab="browse"]').click()); await sleep(200);
  await page.click("#grid .card"); await sleep(300);
  await page.click("#detailBody [data-fav]"); await sleep(3800);     // saves are batched for 3 s
  ok(W.puts.length >= 1, `saved to the account (${W.puts.length} PUT)`);
  const last = W.puts[W.puts.length - 1].data || {};
  ok(Object.keys(last.faves || {}).length >= 2 && !!last.faves["alpha:Salphac3"], `the earlier favorite is kept alongside the new one (${Object.keys(last.faves || {}).length} total)`);
  ok(!W.reqs.some(r => /delete|logout/.test(r)), "no delete or sign-out request was made");
});

scenario("home page: one box for the catalog link, three steps, a pasted link opens by itself", async b => {
  const W = world({ snap: { seattle: { body: snapBody(makeRows("seattle", 800)) } } });
  const { page } = await newPage(b, W, { viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true }); await sleep(400);
  const home = await page.evaluate(() => ({
    inputs: [...document.querySelectorAll("#pick .hero-card input")].filter(e => e.offsetParent).length,
    buttons: [...document.querySelectorAll("#pick button")].filter(e => e.offsetParent && /open/i.test(e.textContent)).length,
    label: document.querySelector("#pickForm label").textContent, steps: [...document.querySelectorAll(".how-steps li")].map(l => l.textContent),
    list: !!document.querySelector("#libList"), dir: performance.getEntriesByType("resource").some(r => r.name.includes("directory.json")) }));
  ok(home.inputs === 1 && home.buttons === 1, `one box and one Open button (${home.inputs} / ${home.buttons})`);
  ok(home.label === "Paste your library's catalog link" && home.steps.length === 3, `label and 3 steps: "${home.label}"`);
  ok(!home.list && !home.dir, "no town search and no library directory download");
  try { await page.screenshot({ path: path.join(os.tmpdir(), "nl-home-one-box.png") }); } catch {}
  // a name is not a link: a clear line pointing at the steps
  await page.type("#pickInput", "Potsdam Public Library"); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit()); await sleep(200);
  ok(/doesn't look like a link/.test(await page.$eval("#pickErr", e => e.textContent)), "a typed name gets pointed at the 3 steps");
  // pasting a link opens it with no button press
  await page.$eval("#pickInput", e => { e.value = ""; e.focus(); });
  await page.evaluate(() => { const i = document.querySelector("#pickInput"); i.value = "https://roxbury.aspendiscovery.org/?browseCategory=x"; i.dispatchEvent(new ClipboardEvent("paste", { bubbles: true })); });
  await waitCards(page, 12);
  ok(/Roxbury/.test(await page.$eval("#libBtn", e => e.textContent)), "a pasted link opened by itself");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("a library we cannot read yet: browse the nationwide shelf and check titles at your library", async b => {
  const W = world({ pages: { "denville.aspendiscovery.org": "<title>Denville Free Public Library</title>" } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true });
  await page.type("#pickInput", "https://denville.aspendiscovery.org/"); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  const t0 = Date.now();
  await page.waitForSelector("#guestIntro[open]", { timeout: 8000 });
  const intro = await page.$eval("#guestIntro", e => e.textContent.replace(/\s+/g, " "));
  ok(/We can't read Denville's catalog yet/.test(intro) && /Check at Denville/.test(intro) && /Show me the movies/.test(intro), `a clear pop-up explains it: "${intro.slice(2, 90)}"`);
  await waitCards(page, 12);
  note("guest mode: paste a catalog link -> first movies (ms)", Date.now() - t0);
  ok(/Denville/.test(await page.$eval("#libBtn", e => e.textContent)), "header names the library");
  const st = await status(page); ok(/\d[\d,]* popular movies/.test(st), `a real nationwide shelf: "${st.trim().slice(0, 40)}"`);
  ok((await page.$$("#grid .avail")).length === 0, "no on-the-shelf / all-out labels (we cannot know)");
  ok(!/DVD|Blu-ray/.test((await page.$$eval("#grid .meta", e => e.slice(0, 20).map(x => x.textContent))).join(" ")), "no format shown either");
  ok(await page.$eval("#fmt", e => getComputedStyle(e).display === "none"), "the Both / Blu-ray / DVD / Games switch is hidden");
  ok(await page.$eval("#sort", e => e.value === "pop" && e.options[0].textContent === "Most popular"), "opens on Most popular");
  ok(!(await page.$("#copyToast")), "no corner card on top of the movies");
  ok(/popular movies · Tap one to check it at Denville/.test(await status(page)), `a reminder above the movies: "${(await status(page)).slice(0, 80)}"`);
  await page.type("#q", "godfather"); await sleep(600);
  const sl = await page.$eval("#status a", a => [a.textContent, a.href]).catch(() => null);
  ok(sl && /Search Denville for “godfather”/.test(sl[0]) && sl[1].includes("denville.aspendiscovery.org/Search/Results?lookfor=godfather"), `a search offers the library's own catalog (${sl?.[0]})`);
  await page.$eval("#q", e => { e.value = ""; e.dispatchEvent(new Event("input")); }); await sleep(500);
  await page.click("#filtBtn"); await sleep(200);
  ok(!(await page.$("#onShelfF")), "the filters have no 'On the shelf now' toggle");
  await page.evaluate(() => document.querySelector("#filters").close()); await sleep(500);
  await page.click("#grid .card .cover"); await sleep(400);
  const d = await page.$eval("#detailBody", e => ({ links: [...e.querySelectorAll("a")].map(a => [a.textContent.trim(), a.href]), text: e.textContent }));
  const check = d.links.find(l => /^Check at/.test(l[0]));
  ok(check && check[0] === "Check at Denville" && check[1].startsWith("https://denville.aspendiscovery.org/Search/Results?lookfor="), `detail button searches the catalog: "${check?.[0]}"`);
  ok(!/Place a hold|Get in line|On the shelf|All checked out/.test(d.text), "no hold button and no shelf status");
  ok(d.links.some(l => /Trailer/.test(l[0])) && d.links.some(l => /IMDb/.test(l[0])), "trailer and IMDb are still there");
  ok(W.searchReqs.length === 0 && W.availReqs.length === 0 && W.wants.length === 0 && W.oldSnapCalls === 0, "no live search, availability, copy request or old snapshot call");
  // each catalog system: the button searches that library's own catalog, never a web search
  for (const [pasted, expectStart] of [["https://denville.aspendiscovery.org/", "https://denville.aspendiscovery.org/Search/Results?lookfor="],
    ["https://mclinc.polarislibrary.com/polaris/logon.aspx?ctx=1.1033.0.0.1&Header=1", "https://mclinc.polarislibrary.com/polaris/search/searchresults.aspx?ctx=1.1033.0.0.1&type=Keyword&term="],
    ["https://pottsville.chilipac.com/r1s/eg/opac/home", "https://pottsville.chilipac.com/r1s/eg/opac/results?query="],
    ["https://catalog.lacountylibrary.org/client/en_US/default", "https://catalog.lacountylibrary.org/client/en_US/default/search/results?qu="],
    ["https://mdpls.na.iiivega.com/", "https://mdpls.na.iiivega.com/search?query="], ["catalog.freelibrary.org", "https://catalog.freelibrary.org/"]]) {
    await page.evaluate(() => document.querySelector("#detail").close()).catch(() => {}); await sleep(500);
    await page.evaluate(() => document.querySelector("#libBtn").click()); await sleep(200); await page.evaluate(() => document.querySelector("#addLib")?.click()); await page.waitForSelector("#pickInput", { visible: true });
    await page.$eval("#grid", e => { e.innerHTML = ""; });
    await page.$eval("#pickInput", e => { e.value = ""; }); await page.type("#pickInput", pasted); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
    await waitCards(page, 12); await sleep(300); await page.click("#grid .card .cover"); await sleep(400);
    const href = await page.$eval("#detailBody", e => [...e.querySelectorAll("a")].find(a => /^Check at/.test(a.textContent))?.href);
    ok(href && href.startsWith(expectStart) && !/google/.test(href), `${pasted.slice(0, 40)}: searches the library's own catalog (${href?.slice(0, 80)})`);
  }
  ok(!(await page.evaluate(() => document.documentElement.innerHTML)).includes("google.com/search"), "no Google search link anywhere");
  await page.evaluate(() => document.querySelector("#detail").close()).catch(() => {}); await sleep(500);
  await page.evaluate(() => document.querySelector("#libBtn").click()); await sleep(200); await page.evaluate(() => document.querySelector("#addLib")?.click()); await page.waitForSelector("#pickInput", { visible: true });
  await page.$eval("#pickInput", e => { e.value = ""; }); await page.type("#pickInput", "https://denville.aspendiscovery.org/"); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await sleep(1500);
  ok(!(await page.$("#guestIntro[open]")), "the pop-up shows once per library, not every visit");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

for (const [host, path, item] of [
  ["beds-arena.culturalservices.net", "/web/arena/search", "BX00118847"],
  ["hagen.arena.axiell.de", "/suche", "12345678-abcd-4abc-8def-123456789abc"],
  ["www.stadtbibliothek.freiburg.de", "/suche", "99999999-abcd-4abc-8def-123456789abc"],
]) scenario("Axiell Arena: paste " + host + ", request a copy, then open DVDs and the record", async b => {
  const id = "axiell." + host, url = "https://" + host + path, de = path === "/suche";
  const W = world(), { page } = await newPage(b, W);
  W.snap["status.json"] = copyStatusFile({ [id]: { state: "in progress", pagesDone: 3, pagesKnown: 12, formatsKnown: 3 } });
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true });
  const sent = [];
  page.on("request", r => sent.push(r.url() + (r.postData() || "")));
  await page.type("#pickInput", url + ";jsessionid=old?p_auth=secret&query=private");
  await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await page.waitForSelector("#guestIntro[open] progress");
  const intro = await page.$eval("#guestIntro", e => e.textContent);
  ok(de ? /mehrere Tage/.test(intro) && /Filme anzeigen/.test(intro) : /a day or more/.test(intro), "copy time in the catalog's language");
  const count = de ? "25 % geladen" : "25% collected";
  ok(intro.includes(count) && await page.$eval("#guestIntro progress", el => el.position === 0.25), "measured progress in the pop-up");
  await waitCards(page, 12);
  ok((await status(page)).includes(count), "progress stays visible above the popular shelf");
  ok(W.wants.filter(w => w === id).length === 1, "one copy request");
  ok(!sent.some(s => /jsessionid|p_auth|secret|private/.test(s)), "no session or personal query sent to Nomad");
  await page.click("#grid .card .cover");
  await page.waitForSelector("#detailBody a.btn");
  const [search, label] = await page.$eval("#detailBody a.btn", a => [a.href, a.textContent]);
  ok(de ? label === "Im Katalog suchen" : label.startsWith("Check at"), "catalog search button");
  ok(search.startsWith(url + "?") && new URL(search).searchParams.get("p_r_p_arena_urn:arena_facet_queries") === "mediaClass_facet=dvd", "Check at searches DVDs while waiting");
  await page.evaluate(() => document.querySelector("#detail").close());
  await page.waitForFunction(() => history.state?.nl === "shelf");   // the dialog closes by going Back
  const rec = url.replace(/(search|suche)$/, "results") + "?p_p_id=crDetailWicket_WAR_arenaportlet&p_p_lifecycle=1&p_p_state=normal&p_r_p_arena_urn%3Aarena_search_item_id={id}";
  const rows = [
    [item, "Knives out", "", "d", 2020, "https://example.org/cover.jpg", 1, 0, "crime", 0, "", 7.9, 500000, "tt8946378", 2019],
    ["out", "Babylon Berlin", de ? "Staffel 5" : "Season 5", "d", 2026, "", 0, 1, "drama", 1, "", 8.4, 34039, "tt4378376", 2017],
  ];
  const first = new Date(2026, 0, 7, 12).getTime();
  W.snap[id] = { body: zlib.gzipSync(JSON.stringify({ ver: Date.now(), finished: Date.now(), total: rows.length, sc: "", sys: "axiell", rec, rows,
    full: first, adds: [[first, 1], [Date.now(), 1]] })) };
  await page.reload({ waitUntil: "domcontentloaded" });
  const card = `.card[data-id="${item}"]`;
  await page.waitForSelector(card + ", #resume:not([hidden])");
  if (await page.$("#resume:not([hidden])")) await openSaved(page);
  await page.waitForSelector(card);
  ok((await page.$eval(card + " .avail", e => e.textContent)) === (de ? "Verfügbar" : "On the shelf"), "available DVD");
  const out = await page.$eval('.card[data-id="out"]', e => e.textContent);
  ok(de ? /Nicht verfügbar.*1 Vormerkung/.test(out) : /All out.*1 hold/.test(out), "unavailable DVD with a reservation");
  ok(out.includes(de ? "Staffel 5" : "Season 5"), "season keeps its original language");
  await page.click(card + " .cover");
  await page.waitForSelector("#detailBody a.btn");
  const links = await page.$$eval("#detailBody a", as => as.map(a => [a.href, a.rel]));
  ok(links.some(([url, rel]) => url === rec.replace("{id}", item) && rel.includes("noreferrer") && rel.includes("noopener")), "opens the public record");
  ok(links.some(([url]) => url.includes("tt8946378")), "the matched film links to IMDb");
  await page.waitForSelector("#detailBody .cover .noimg");   // mock posters are one-pixel GIFs
  ok(sent.includes(rows[0][5]) && (await page.$eval("#detailBody .cover .noimg b", e => e.textContent)) === rows[0][1], "requests the poster and replaces a one-pixel image with its title");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/arena-${host.split(".")[1]}.png` });
  const text = await page.$eval("#detailBody", e => e.textContent);
  ok(de ? /Stand 7\. Jan/.test(text) : /as of Jan 7/.test(text), "availability is dated to its batch");
  ok(text.includes(de ? "Im Katalog öffnen" : "Place a hold"), "catalog record button");
  ok(de ? text.includes("Film 2019 · DVD 2020 · ★ 7,9") : text.includes("2019 film, 2020 disc · DVD · ★ 7.9"), "film year, disc year and rating");
  ok(!W.searchReqs.length && !W.availReqs.length && !page.errors.length, "no BiblioCommons calls or page errors " + [W.searchReqs.length, W.availReqs.length, ...page.errors].join(" | "));
});

const beds = "axiell.beds-arena.culturalservices.net", hagen = "axiell.hagen.arena.axiell.de";
for (const [id, state] of [[beds, "waiting after failures"], [hagen, "failing"], ["axiell.www.stadtbibliothek.freiburg.de", "stuck"]]) {
  scenario("Guest copy (#114): " + state + " keeps the catalog usable on " + id, async b => {
    const W = world(), de = id !== beds, { page } = await newPage(b, W);
    const { promise, resolve } = Promise.withResolvers();
    W.snap["status.json"] = { ...copyStatusFile({ [id]: { state, attempts: 7, error: "UND_ERR_CONNECT_TIMEOUT" } }), wait: promise };
    await page.goto("https://" + HOST + "/?lib=" + id, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#guestIntro[open]");
    await page.waitForSelector("#grid .card");
    const intro = () => page.$eval("#guestIntro", e => e.textContent);
    const claims = /copying|day or more|within the hour|Wir laden|mehrere Tage|UND_ERR/;
    ok(!claims.test(await intro()), "no promise before the status arrives");
    await page.type("#guestIntro input[type=email]", "reader@example.com");
    const received = page.waitForResponse(r => r.url().endsWith("/status.json"), { timeout: 5000 });
    resolve(); await received;
    const delayed = de ? "derzeit nicht verfügbar" : "delayed";
    await page.waitForFunction(s => document.querySelector("#guestIntro").textContent.includes(s), { timeout: 5000 }, delayed);
    const message = await intro();
    ok(message.includes(delayed) && !claims.test(message), "delay shown in the library's language without raw errors or an ETA");
    ok(await page.$eval("#guestIntro input[type=email]", e => e.value === "reader@example.com" && e === document.activeElement), "typing and focus survive the update");
    await waitCards(page, 12);
    ok((await status(page)).includes(delayed), "delay still visible after the one-time dialog closes");
    await page.type("#q", "Dune"); await page.waitForSelector("#status a");
    const href = new URL(await page.$eval("#status a", a => a.href));
    ok(href.hostname === id.slice(7) && href.searchParams.get("p_r_p_arena_urn:arena_search_query") === "Dune", "title search stays at the selected library");
    ok(W.wants.length === 1 && W.snapReqs.filter(r => r.slug === id).length === 1, "one request and one check for a copy");
    ok(!page.errors.length, "no page errors");
  });
}

scenario("Guest copy (#114): a saved card marked noCopy can recover", async b => {
  const name = "My DVDs", guest = { name, noCopy: true, reader: beds, catalog: { system: "axiell", host: beds.slice(7), url: "https://beds-arena.culturalservices.net/web/arena/search" } };
  const seedState = { lib: "shelf", libName: name, guest, libs: [{ lib: "shelf", name, guest }] };
  const { promise, resolve } = Promise.withResolvers();
  const W = world({ snap: { [beds]: { body: snapBody(makeRows("beds", 30)), wait: promise } } });
  const { page } = await newPage(b, W, { seedState });
  await page.goto("https://" + HOST + "/", { waitUntil: "domcontentloaded" });
  await openSaved(page); await waitCards(page, 12);
  await page.click("#home");
  const ready = page.waitForResponse(r => r.url().endsWith(beds + ".json.gz"), { timeout: 5000 });
  resolve(); await ready;
  await page.type("#pickInput", "example.org", { delay: 15 });
  ok(await page.$eval("#shelf", e => e.hidden), "a late copy cannot pull the visitor away from the home page");
  await openSaved(page);
  await page.waitForFunction(id => JSON.parse(localStorage.nl).lib === id, { timeout: 8000 }, beds);
  await waitCards(page, 12);
  const saved = await page.evaluate(() => JSON.parse(localStorage.nl));
  ok(saved.lib === beds && saved.libs.length === 1 && saved.libs[0].lib === beds && saved.libName === name, "one saved card upgraded with its own name");
  ok((await status(page)).includes("30 titles") && !W.wants.length, "opens the recovered collection without another copy request");
  ok(!page.errors.length, "no page errors");
});

scenario("Guest copy (#114): a late response cannot change another library", async b => {
  const W = world(), { page } = await newPage(b, W);
  const { promise, resolve } = Promise.withResolvers();
  W.snap["status.json"] = { ...copyStatusFile({ [beds]: { state: "failing", attempts: 7 } }), wait: promise };
  await page.goto("https://" + HOST + "/?lib=" + beds, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#guestIntro[open]"); await waitCards(page, 12);
  ok(W.snapReqs.some(r => r.slug === "status.json"), "the first library's status request is still pending");
  await page.click("#home");
  W.snap["status.json"] = copyStatusFile({ [hagen]: { state: "in progress", pagesDone: 2, pagesKnown: 5, formatsKnown: 3 } });
  await page.type("#pickInput", "https://hagen.arena.axiell.de/suche");
  await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await page.waitForSelector("#guestIntro[open] progress");
  await waitCards(page, 12);
  const received = page.waitForResponse(r => r.url().endsWith("/status.json"));
  resolve(); await (await received).text();
  await page.type("#q", "Dune"); await page.waitForSelector("#status a");
  ok((await status(page)).includes("40 % geladen"), "the second library keeps its own progress through a search");
  ok(!(await page.$("#guestIntro[open]")) && !page.errors.length, "no reopened dialog or page errors");
});

scenario("Guest copy (#114): an unavailable status file leaves the popular shelf usable", async b => {
  const W = world({ snap: { "status.json": { status: 503, ...copyStatusFile({ [beds]: { state: "in progress" } }) } } });
  const { page } = await newPage(b, W);
  const received = page.waitForResponse(r => r.url().endsWith("/status.json"));
  await page.goto("https://" + HOST + "/?lib=" + beds, { waitUntil: "domcontentloaded" });
  await received; await page.waitForSelector("#guestIntro[open]");
  const intro = await page.$eval("#guestIntro", e => e.textContent);
  ok(/Check at/.test(intro) && !/copying|delayed|day or more/.test(intro), "an HTTP error makes no claim about copy progress");
  await waitCards(page, 12);
  ok((await status(page)).includes("popular movies") && !page.errors.length, "the shelf still opens");
});

scenario("a Vega catalog: not copied yet = popular shelf + one copy request, then its own shelf when the copy lands", async b => {
  const ID = "vega.sdpl.na5.iiivega.com";
  const rows = makeRows("v", 60).map((r, i) => { r[0] = `fg-${i}-uuid`; return r; });
  const body = zlib.gzipSync(JSON.stringify({ ver: Date.now(), finished: Date.now(), total: rows.length, sc: "", rec: "https://sdpl.na5.iiivega.com/search/card?id={id}&entityType=FormatGroup", sys: "vega", rows }));
  const W = world({ snap: { "status.json": copyStatusFile({ [ID]: { state: "in progress", pagesDone: 9, pagesKnown: 9, formatsKnown: 3 } }) } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true });
  await page.type("#pickInput", "https://sdpl.na5.iiivega.com/search?query=alien"); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await page.waitForSelector("#guestIntro[open] progress", { timeout: 8000 });
  const intro = await page.$eval("#guestIntro", e => e.textContent.replace(/\s+/g, " "));
  ok(intro.includes("99% collected") && await page.$eval("#guestIntro progress", el => el.position === 0.99), "never says complete until the copy arrives");
  ok(/We're copying your library's shelves now/.test(intro) && /within the hour/.test(intro), `the pop-up says it's being copied: "${intro.slice(2, 70)}"`);
  await waitCards(page, 12); await sleep(800);
  ok(/popular movies/.test(await status(page)), "meanwhile: the popular shelf");
  ok(W.wants.filter(w => w === ID).length === 1, `one copy request for ${ID} (${JSON.stringify(W.wants)})`);
  ok(W.searchReqs.length === 0 && W.availReqs.length === 0, "no BiblioCommons live calls for a Vega library");
  // the copy lands: the next visit moves the visitor onto the library's own shelf
  W.snap[ID] = { body };
  await page.reload({ waitUntil: "domcontentloaded" });
  await openSaved(page).catch(() => {});   // the address now carries the catalog link (#95), so a reload can go straight to the shelf
  await page.waitForFunction(() => /titles/.test(document.querySelector("#status")?.textContent || ""), { timeout: 15000 });
  await waitCards(page, 12);
  ok(/\d+ titles/.test(await status(page)), `its own shelf: "${(await status(page)).slice(0, 40)}"`);
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem("nl")).lib) === ID, "the saved library is now the Vega library");
  const libs = await page.evaluate(() => JSON.parse(localStorage.getItem("nl")).libs.map(e => e.lib));
  ok(libs.filter(l => l === "shelf").length === 0 && libs.includes(ID), `the waiting entry was replaced, not duplicated (${libs})`);
  await page.click("#filtBtn"); await sleep(200);
  ok(!!(await page.$("[data-coll]")), "collections work at every library, Vega included");
  await page.evaluate(() => document.querySelector("#filters").close()); await sleep(400);
  await page.click("#grid .card .cover"); await sleep(400);
  const hold = await page.$eval("#detailBody", e => [...e.querySelectorAll("a.btn")].find(a => /Place a hold|Get in line/.test(a.textContent))?.href);
  ok(hold && hold.startsWith("https://sdpl.na5.iiivega.com/search/card?id=fg-"), `hold button opens the record at the library (${hold})`);
  await sleep(500);
  ok(W.searchReqs.length === 0 && W.availReqs.length === 0, `still no BiblioCommons live calls (${W.searchReqs.length}, ${W.availReqs.length})`);
  await page.evaluate(() => document.querySelector("#detail").close()); await sleep(300);
  await page.type("#q", "movie 3"); await sleep(600);
  const sl = await page.$eval("#status a", a => a.href).catch(() => "");
  ok(sl.startsWith("https://sdpl.na5.iiivega.com/search?query=movie%203"), `searching offers the library's own catalog (${sl})`);
  // a shared link to the Vega library opens it directly
  const { page: p2 } = await newPage(b, W);
  await p2.goto(`https://${HOST}/?lib=${ID}`, { waitUntil: "domcontentloaded" });
  await waitCards(p2, 12);
  ok(/\d+ titles/.test(await status(p2)), "a shared ?lib= link opens the copied Vega library");
  ok(page.errors.length === 0 && p2.errors.length === 0, `no page errors ${page.errors.concat(p2.errors).slice(0, 1)}`);
  // a catalog that reports no shelf status (older LS2 PAC): no "all checked out" anywhere
  const NA = "carl.lima.tlcdelivers.com", naRows = makeRows("n", 60).map(r => { r[6] = 0; return r; });
  W.snap[NA] = { body: zlib.gzipSync(JSON.stringify({ ver: Date.now(), finished: Date.now(), total: 60, sc: "", rec: "https://lima.tlcdelivers.com/#section=resource&resourceid={id}", sys: "carl", na: 1, rows: naRows })) };
  const { page: p3 } = await newPage(b, W);
  await p3.goto(`https://${HOST}/?lib=${NA}`, { waitUntil: "domcontentloaded" });
  await waitCards(p3, 12);
  ok((await p3.$$("#grid .avail")).length === 0, "no shelf labels on cards when the catalog doesn't report them");
  await p3.click("#grid .card .cover"); await sleep(400);
  const t3 = await p3.$eval("#detailBody", e => e.textContent);
  ok(!/All checked out|Get in line|Place a hold/.test(t3) && /See it at/.test(t3), "movie page: no shelf status, a plain 'See it at' link");
  ok(await p3.$$eval("#detailBody a", a => a.some(x => /lima\.tlcdelivers\.com\/\?section=resource&resourceid=/.test(x.href))), "a CARL link opens the record on old versions too (?section=)");
  // a BiblioCommons library read through its own catalog, whose copy forgot to say it has no shelf status (#110)
  W.snap.acl = { body: zlib.gzipSync(JSON.stringify({ ver: Date.now(), finished: Date.now(), total: 60, sc: "", src: "sierra", rows: naRows })) };
  W.libs.push(["acl", "Allegheny County Libraries"]);
  const { page: p4 } = await newPage(b, W);
  await p4.goto(`https://${HOST}/?lib=acl`, { waitUntil: "domcontentloaded" });
  await waitCards(p4, 12);
  ok((await p4.$$("#grid .avail")).length === 0, "not one title on the shelf in the whole copy: no 'All out' labels (#110)");
  await p4.click("#grid .card .cover"); await sleep(400);
  ok(!/All checked out|all out/.test(await p4.$eval("#detailBody", e => e.textContent)), "and the movie page doesn't say checked out");
  // a handful on the shelf out of thousands is no shelf status either (Eastern Shore MD: 4 of 28,050); a real shelf keeps its labels
  for (const [lib, onShelf, want] of [["few", 2, false], ["some", 30, true]]) {
    const rows = makeRows(lib, 1500).map((r, i) => { r[6] = i < onShelf ? 1 : 0; return r; });
    W.snap[lib] = { body: zlib.gzipSync(JSON.stringify({ ver: Date.now(), finished: Date.now(), total: 1500, sc: "", src: "sierra", rows })) };
    W.libs.push([lib, lib + " Library"]);
    const { page: p5 } = await newPage(b, W);
    await p5.goto(`https://${HOST}/?lib=${lib}`, { waitUntil: "domcontentloaded" });
    await waitCards(p5, 12);
    ok(((await p5.$$("#grid .avail")).length > 0) === want, `${onShelf} of 1,500 on the shelf: ${want ? "a real shelf status, shown" : "no 'All out' labels"}`);
  }
});

scenario("a disc without a picture shows the film's usual disc from the same library's cover service", async b => {
  const rows = makeRows("alpha", 40).map((x, i) => { x[5] = `~~8000000000${String(i).padStart(2, "0")}~`; x[8] = "drama"; x[9] = 0; return x; });
  rows[39][5] = ""; rows[38][9] = 1; rows[37][13] = ""; rows[36][5] = "~~777777777777~";
  const W = world({ snap: { alpha: { body: zlib.gzipSync(JSON.stringify({ ver: Date.now(), finished: Date.now(), total: 40, sc: "alphacl", rows })) } },
    pics: ["777777777777", "111111111111"], coverReqs: [], alt: Object.fromEntries(rows.map((x, i) => [String(1000000 + i), i === 35 ? "999999999999,111111111111" : i === 34 ? "999999999999,888888888888" : "111111111111"])) });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" });
  await waitCards(page, 30); await sleep(1200);
  const box = i => page.$eval(`#grid .card[data-id="SalphaC${i}"] .cover`, e => [e.className.replace("cover", "").trim(), e.querySelector("img")?.src || ""]);
  const own = await box(36), noImg = await box(39), tv = await box(38), noFilm = await box(37), second = await box(35), never = await box(34);
  ok(/got/.test(own[0]) && own[1].includes("777777777777"), "a disc with its own picture keeps it");
  ok(/got/.test(noImg[0]) && noImg[1].includes("111111111111") && noImg[1].includes("client=alphacl"), `no cover link at all: the usual disc, asked with the library's own account (${noImg[1].slice(-90)})`);
  ok(/got/.test(second[0]) && second[1].includes("111111111111"), "the second number is tried when the first has no picture");
  ok(/none/.test(never[0]) && !never[1], "no picture anywhere: the title card stays");
  ok(!tv[1], "TV seasons don't borrow a cover"); ok(!noFilm[1], "a title we couldn't match to a film doesn't either");
  ok(W.altReqs === 1, `the list of numbers is fetched once (${W.altReqs})`);
  ok(W.coverReqs.every(q => /client=alphacl/.test(q)), "every picture was asked with this library's account");
  await page.click('#grid .card[data-id="SalphaC35"] .cover'); await sleep(500);
  ok((await page.$eval("#detailBody .cover", e => e.className + (e.querySelector("img")?.src || ""))).includes("111111111111"), "the movie page shows the same picture");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("a Content Cafe cover that answers an error is asked again, twice at most", async b => {
  const rows = makeRows("alpha", 20).map((x, i) => { x[5] = `https://contentcafe2.btol.com/ContentCafe/Jacket.aspx?Return=T&Type=S&Value=8000000000${String(i).padStart(2, "0")}&userID=A&password=B`; return x; });
  const v = i => `8000000000${String(i).padStart(2, "0")}`;
  const W = world({ snap: { alpha: { body: zlib.gzipSync(JSON.stringify({ ver: Date.now(), finished: Date.now(), total: 20, sc: "", rows })) } },
    cafe: { [v(19)]: 1, [v(18)]: 2, [v(17)]: 99, [v(16)]: "blank" }, cafeReqs: {} });
  const { page } = await newPage(b, W);
  await page.evaluateOnNewDocument(() => { window.__nlCoverMs = [1500, 1500]; });
  await page.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" });
  await waitCards(page, 20);
  const box = i => page.$eval(`#grid .card[data-id="SalphaC${i}"] .cover`, e => [e.className.replace("cover", "").trim(), e.querySelector("img")?.src || ""]);
  await page.evaluate(() => document.querySelectorAll("#grid img").forEach(i => { i.loading = "eager"; }));
  await sleep(700);
  ok(/none/.test((await box(19))[0]), "the title card shows while it waits");
  await sleep(4500);
  const a = await box(19), c = await box(18), dead = await box(17), blank = await box(16), fine = await box(15);
  ok(/got/.test(a[0]) && !/none/.test(a[0]), `the picture shows after 1 error (${a[0]})`);
  ok(/got/.test(c[0]), `and after 2 (${c[0]})`);
  ok(/none/.test(dead[0]) && !dead[1] && W.cafeReqs[v(17)] === 3, `an account that's off is left alone after 3 requests (${W.cafeReqs[v(17)]})`);
  ok(/none/.test(blank[0]) && !blank[1] && W.cafeReqs[v(16)] === 1, `a blank means no cover: asked once (${W.cafeReqs[v(16)]})`);
  ok(/got/.test(fine[0]) && W.cafeReqs[v(15)] === 1, "a picture that loads is asked once");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("games: several consoles at once, one chip each (#78)", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 90, { games: 30 })) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" });
  await waitCards(page, 12);
  await page.click('#fmt button[data-fmt="games"]'); await sleep(300);
  ok(/^30 games/.test(await status(page)), `30 games (${await status(page)})`);
  await page.click("#filtBtn"); await sleep(200);
  await page.click('#filtBody [data-plat="Switch"]'); await sleep(60); await page.click('#filtBody [data-plat="PS5"]'); await sleep(60);
  const on = await page.$$eval('#filtBody [data-plat][aria-pressed="true"]', e => e.map(x => x.dataset.plat).sort().join());
  ok(on === "PS5,Switch", `both stay picked (${on})`);
  await page.click("#filtShow"); await sleep(400);
  ok(/^20 games/.test(await status(page)), `games for either console (${await status(page)})`);
  ok((await page.$$("#active [data-clear^=\"plat:\"]")).length === 2, "one chip per console");
  await page.click('#active [data-clear="plat:PS5"]'); await sleep(300);
  ok(/^10 games/.test(await status(page)), `removing one keeps the other (${await status(page)})`);
});

scenario("bigger tiles: about 4 a row, remembered on this device (#84)", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 60)) } } });
  const { page, context } = await newPage(b, W);
  await page.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" });
  await waitCards(page, 12);
  const perRow = p => p.$eval("#grid", e => getComputedStyle(e).gridTemplateColumns.split(" ").length);
  const before = await perRow(page);
  await page.click("#filtBtn"); await sleep(200);
  await page.click("#bigF"); await page.click("#filtShow"); await sleep(300);
  const after = await perRow(page);
  ok(before === 7 && after === 4, `${before} a row, then ${after}`);
  const { page: p2 } = await newPage(b, W, { ctx: context });
  await p2.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" }); await waitCards(p2, 12);
  ok(await perRow(p2) === 4, "still bigger on the next visit");
  await p2.setViewport({ width: 390, height: 844 }); await sleep(200);
  ok(await perRow(p2) === 1 && await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "one a row on a phone, no sideways scrolling");
});

scenario("4K Ultra HD discs are named, and can be picked on their own (#20)", async b => {
  const rows = makeRows("alpha", 60).map((x, i) => { if (i % 2 && i < 12) x[10] = "4K"; return x; });     // 6 marked by the copier
  rows[21][1] = "ALPHA Dune (4K Ultra HD)"; rows[23][2] = "4K restoration"; rows[25][1] = "Napping &#x59EB;";
  const W = world({ snap: { alpha: { body: snapBody(rows) }, beta: { body: snapBody(makeRows("beta", 60)) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" });
  await waitCards(page, 12);
  await page.click("#filtBtn"); await sleep(200); await page.click("#k4F"); await page.click("#filtShow"); await sleep(400);
  ok(/^7 titles/.test(await status(page)), `6 marked and 1 named in its title (${await status(page)})`);
  ok((await page.$$eval("#grid .card .meta", e => e.every(x => /4K Blu-ray/.test(x.textContent)))), "each card says 4K Blu-ray");
  await page.click('#active [data-clear="k4"]'); await sleep(300);
  ok(/^60 titles/.test(await status(page)), "the chip takes it off again");
  ok((await titles(page)).join(" ").includes("Napping \u59EB") , "coded letters in a title are shown as letters");
  const { page: p2 } = await newPage(b, W);
  await p2.goto(`https://${HOST}/?lib=beta`, { waitUntil: "domcontentloaded" }); await waitCards(p2, 12);
  await p2.click("#filtBtn"); await sleep(200);
  ok(!(await p2.$("#k4F")), "not offered where the catalog doesn't name them");
});

scenario("download favorites as a spreadsheet (#47)", async b => {
  const rows = makeRows("alpha", 60); rows[59][1] = 'Say "Hi", Dune'; rows[58][1] = "=SUM(1)";
  const W = world({ snap: { alpha: { body: snapBody(rows) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" });
  await waitCards(page, 12);
  for (const i of [59, 58]) { await page.click(`#grid .card[data-id="SalphaC${i}"] .heart`); await sleep(80); }
  await page.evaluate(() => { URL.createObjectURL = x => { window.__csv = x.text(); return "blob:x"; }; HTMLAnchorElement.prototype.click = function () { window.__name = this.download; }; document.querySelector('[data-tab="faves"], #tabFaves, nav button:nth-child(2)')?.click(); });
  await sleep(300);
  await page.evaluate(() => document.querySelector('[data-csv="faves"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const csv = await page.evaluate(() => window.__csv), name = await page.evaluate(() => window.__name);
  const lines = csv.replace(/^\ufeff/, "").trim().split("\r\n");
  ok(name === "nomad-library-favorites.csv" && lines[0] === "imdbID,Title,Year,Format,Library,Link", `${name}: ${lines[0]}`);
  ok(lines.length === 3 && lines.some(l => l.includes('"Say ""Hi"", Dune"')), "2 titles, quotes and commas kept whole");
  ok(lines.some(l => l.includes(",'=SUM(1)")), "a title that looks like a formula stays text");
});

scenario("a shared link shows a library name, not our id", async b => {
  const body = name => ({ body: zlib.gzipSync(JSON.stringify({ ver: 1, finished: Date.now(), total: 60, sc: "", rec: "https://x/{id}", sys: "vega", ...(name ? { name } : {}), rows: makeRows("v", 60) })) });
  const W = world({ snap: { "vega.sdpl.na5.iiivega.com": body("San Diego Public Library"), "polaris.catalog.phoenixpubliclibrary.org": body(""), "vega.acpl.na4.iiivega.com": body("") } });
  const btn = async lib => { const { page } = await newPage(b, W); await page.goto(`https://${HOST}/?lib=${lib}`, { waitUntil: "domcontentloaded" }); await waitCards(page, 12); await sleep(200); return page.$eval("#libBtn", e => e.textContent); };
  ok(await btn("vega.sdpl.na5.iiivega.com") === "San Diego Public Library", "the name its copy carries");
  const p = await btn("polaris.catalog.phoenixpubliclibrary.org"), v = await btn("vega.acpl.na4.iiivega.com");
  ok(p === "phoenixpubliclibrary.org" && v === "acpl", `else its short address (${p}, ${v})`);
});

scenario("finding your library: paste any catalog link or website, no second paste", async b => {
  const W = world({ websites: { "spl.org": "seattle" }, libs: [["seattle", "The Seattle Public Library"], ["alpha", "Alpha Public Library"]], snap: { seattle: { body: snapBody(makeRows("seattle", 800)) } },
    pages: { "pottstownlibrary.org": `<title>Home | Pottstown Regional Public Library</title><a href="https://mclinc.polarislibrary.com/polaris/logon.aspx?ctx=1.1033.0.0.1">Catalog</a>`,
      "smalltownlib.org": `<title>Smalltown Library</title><p>Hours and events</p>`,
      "find.minlib.net": `<title>Attention Required! | Cloudflare</title> find.minlib.net used aspendiscovery` }, walled: { "find.minlib.net": 1 } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true });
  const paste = async v => {
    if (!(await page.$eval("#pick", e => !e.hidden))) { await page.evaluate(() => document.querySelector("#libBtn").click()); await sleep(200); await page.evaluate(() => document.querySelector("#addLib")?.click()); await page.waitForSelector("#pickInput", { visible: true }); }
    await page.$eval("#grid", e => { e.innerHTML = ""; });      // so the next wait sees the new shelf, not the last one
    await page.$eval("#pickInput", e => { e.value = ""; }); await page.type("#pickInput", v); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  };
  const checkHref = async () => { await page.click("#grid .card .cover"); await sleep(400); const h = await page.$eval("#detailBody", e => { const a = [...e.querySelectorAll("a")].find(a => /^Check at/.test(a.textContent)); return a && [a.textContent, a.href]; }); await page.evaluate(() => document.querySelector("#detail").close()); await sleep(500); return h; };
  // Chris's own example: an Aspen catalog behind a bot wall
  await paste("https://roxbury.aspendiscovery.org/?browseCategory=roxbury_new_york_times_best_sellers");
  await waitCards(page, 12);
  ok(!(await page.$("#nope")), "the Roxbury link goes straight to movies, no second screen");
  ok(/Roxbury/.test(await page.$eval("#libBtn", e => e.textContent)), "named from the link: Roxbury");
  let h = await checkHref();
  ok(h && h[0] === "Check at Roxbury" && h[1].startsWith("https://roxbury.aspendiscovery.org/Search/Results?lookfor="), `Check at Roxbury searches its catalog (${h?.[1]?.slice(0, 70)})`);
  await sleep(300);
  ok(W.requests.some(r => r.host === "roxbury.aspendiscovery.org" && r.vendor === "aspen"), "counted with its catalog system");
  // a library website (not the catalog): we read it, find the catalog, and use the library's name from the page
  await paste("pottstownlibrary.org"); await waitCards(page, 12);
  h = await checkHref();
  ok(h && h[0] === "Check at Pottstown Regional Public Library" && h[1].includes("mclinc.polarislibrary.com/polaris/search/searchresults.aspx"), `a homepage finds its Polaris catalog (${h?.[0]})`);
  // a catalog on its own domain that blocks programs: its block page still names the system
  await paste("find.minlib.net"); await waitCards(page, 12);
  h = await checkHref();
  ok(h && h[1].startsWith("https://find.minlib.net/Search/Results?lookfor="), `a walled catalog on its own domain still gets a title search (${h?.[1]?.slice(0, 60)})`);
  // a website with no catalog link: we ask for the catalog itself, and skipping still works
  await paste("smalltownlib.org");
  await page.waitForSelector("#browseAnyway", { timeout: 4000 });
  ok(/If that's your library's website, open its catalog/.test(await page.$eval("#pickErr", e => e.textContent)), "a website without a catalog link asks for the catalog link, in the same box");
  await page.click("#browseAnyway"); await waitCards(page, 12);
  h = await checkHref();
  ok(h && h[1].startsWith("https://smalltownlib.org"), `skipping still opens movies; Check opens their website (${h?.[1]})`);
  // a BiblioCommons library website opens its real shelf
  await paste("https://www.spl.org/"); await waitCards(page, 12);
  ok(/Seattle/.test(await page.$eval("#libBtn", e => e.textContent)), "pasting a normal library website opens that library");
  // nonsense: a helpful line, nothing counted
  const n0 = W.requests.length;
  await paste("qqzzxxww"); await sleep(400);
  const err = await page.$eval("#pickErr", e => e.textContent);
  ok(/link/.test(err) && !/not found/i.test(err) && W.requests.length === n0, `nonsense gets a helpful line: "${err}"`);
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("sign-up: a new account sets up any library, saves it, and another device opens to it", async b => {
  const W = world({ pages: { "mclinc.polarislibrary.com": "<title>MCLINC Library Catalog</title>" } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true });
  await page.click("#acctBtn"); await page.waitForSelector("#account[open]");
  const signup = await page.$("#mkCode");
  ok(!!signup, "the sign-in window offers an account");
  await page.evaluate(() => document.querySelector("#mkCode").click()); await sleep(200);
  ok(!W.signup && /email/.test(await page.$eval("#acctErr", e => e.textContent)), "no account without an email, and it says so");
  await page.type("#acctEmail", "reader@example.com");
  await page.evaluate(() => document.querySelector("#mkCode").click());
  await page.waitForFunction(() => /Save this code/.test(document.querySelector("#acctBody")?.textContent || ""), { timeout: 5000 });
  ok(W.signup?.email === "reader@example.com" && W.signup.from === "library", "account made with the email, backup code shown");
  await page.evaluate(() => document.querySelector("#savedCode").click()); await sleep(300);
  const step = await page.$eval("#acctBody", e => e.textContent).catch(() => "");
  ok(/set up your library/.test(step) && !!(await page.$("#findLib")), `the library step appears and works: "${step.replace(/\s+/g, " ").slice(0, 60)}"`);
  await page.evaluate(() => document.querySelector("#findLib").click()); await sleep(600);
  ok(await page.$eval("#pickInput", e => document.activeElement === e && !document.querySelector("#account").open), "it hands over to the library search with the box ready");
  await page.type("#pickInput", "https://mclinc.polarislibrary.com/polaris/logon.aspx?ctx=1.1033.0.0.1"); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await waitCards(page, 12); await sleep(500);
  const last = W.puts[W.puts.length - 1]?.data || {};
  ok(last.lib === "shelf" && last.guest?.catalog?.url?.includes("mclinc.polarislibrary.com") && last.libName === "MCLINC Library Catalog", `the library and its catalog are saved to the account right away (${JSON.stringify({ lib: last.lib, name: last.libName })})`);
  ok(/saved to your account/.test(await page.evaluate(() => document.querySelector(".toast")?.textContent || "")), "a short confirmation");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
  // another device: signs in, opens straight to the same library with the same Check link
  const W2 = world({ me: { uid: "new1", data: W.me.data, passkeys: 0 } });
  const p2 = (await newPage(b, W2)).page;
  await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await openSaved(p2); await waitCards(p2, 12);
  ok(/MCLINC/.test(await p2.$eval("#libBtn", e => e.textContent)), "the other device opens to the same library");
  await p2.click("#grid .card .cover"); await sleep(400);
  const href = await p2.$eval("#detailBody", e => [...e.querySelectorAll("a")].find(a => /^Check at/.test(a.textContent))?.href);
  ok(href?.includes("mclinc.polarislibrary.com/polaris/search/"), "and its Check button searches the same catalog");
  ok(p2.errors.length === 0, `no page errors ${p2.errors.slice(0, 1)}`);
});

scenario("email sign-ups: the lower-right card, the footer link, the can't-read pop-up, and a one-time prompt on the shelf", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 400)) } } });
  const { page, context } = await newPage(b, W, { askEmail: true });
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true });
  ok(!(await page.$(".updates-box")), "no sign-up box crowding the home page");
  // the little card arrives on its own after a while, lower right
  await page.waitForSelector("#updToast", { timeout: 6000 });
  const pos = await page.$eval("#updToast", e => { const r = e.getBoundingClientRect(); return { right: innerWidth - r.right, bottom: innerHeight - r.bottom, w: r.width }; });
  ok(pos.right < 40 && pos.bottom < 40 && pos.w <= 340, `a small card in the lower right (${JSON.stringify(pos)})`);
  await page.type("#updToast input[type=email]", "not-an-email"); await page.click("#updToast button[type=submit]"); await sleep(200);
  ok(/doesn't look right/.test(await page.$eval("#updToast .err", e => e.textContent)), "a bad email gets a clear line, nothing sent");
  await page.$eval("#updToast input[type=email]", e => { e.value = ""; }); await page.type("#updToast input[type=email]", "reader@example.com"); await page.click("#updToast button[type=submit]"); await sleep(400);
  ok(W.notifies?.length === 1 && W.notifies[0].email === "reader@example.com" && W.notifies[0].kind === "updates", `the card saves an updates sign-up (${JSON.stringify(W.notifies?.[0])})`);
  ok(/on the list/.test(await page.$eval("#updToast .err", e => e.textContent)), "and says thanks");
  await sleep(2800);
  ok(!(await page.$("#updToast")), "then tucks itself away");
  // no Updates button in the nav; the footer link brings the same little card back
  ok(!(await page.$("#updatesBtn, #updatesDlg")), "no Updates button or sign-up dialog, only the card");
  await page.evaluate(() => document.querySelector("#updatesFoot").click());
  await page.waitForSelector("#updToast", { timeout: 2000 });
  const pos2 = await page.$eval("#updToast", e => { const r = e.getBoundingClientRect(); return { right: innerWidth - r.right, bottom: innerHeight - r.bottom, focused: document.activeElement === e.querySelector("input[type=email]") }; });
  ok(pos2.right < 40 && pos2.bottom < 40 && pos2.focused, `the footer's Get updates link pops the same card, ready to type (${JSON.stringify(pos2)})`);
  await page.click("#updToast .ct-x"); await sleep(200);
  // a library we can't read: the pop-up has a notify box, with an optional updates tick
  await page.type("#pickInput", "https://roxbury.aspendiscovery.org/"); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await page.waitForSelector("#guestIntro[open] .email-form");
  await page.type("#guestIntro input[type=email]", "fan@example.com"); await page.click("#guestIntro input[name=updates]"); await page.click("#guestIntro .email-form button[type=submit]"); await sleep(500);
  const lib = W.notifies.find(n => n.kind === "library"), upd = W.notifies.filter(n => n.email === "fan@example.com" && n.kind === "updates");
  ok(lib && lib.email === "fan@example.com" && lib.lib.url.startsWith("https://roxbury.aspendiscovery.org") && lib.lib.name === "Roxbury" && upd.length === 1, "the pop-up saves 'tell me when Roxbury is ready' with its catalog link, plus updates when ticked");
  ok(/email you when Roxbury's shelves are ready/.test(await page.$eval("#guestIntro .email-form .err", e => e.textContent)), "and says what happens next");
  await page.close();
  // a new device on a real library: the prompt shows once, a little while in
  const W2 = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 400)) } } });
  const p2 = (await newPage(b, W2, { askEmail: true })).page;
  await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(p2, "alpha"); await waitCards(p2, 12);
  await p2.waitForSelector("#updToast", { timeout: 6000 });
  ok(true, "a one-time sign-up prompt appears on the shelf after a short while");
  await p2.type("#updToast input[type=email]", "later@example.com"); await p2.click("#updToast button[type=submit]"); await sleep(400);
  ok(W2.notifies?.[0]?.email === "later@example.com", "the prompt saves the email");
  await p2.click("#updToast .ct-x"); await sleep(200);
  await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" }); await openSaved(p2); await waitCards(p2, 12); await sleep(3000);
  ok(!(await p2.$("#updToast")), "and never shows again on that device");
  ok(p2.errors.length === 0, `no page errors ${p2.errors.slice(0, 1)}`);
});

scenario("visit counter: one anonymous tick per device per day, new vs returning, silent without storage", async b => {
  const W = world({});
  const { page, context } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" }); await sleep(600);
  ok(W.visits?.length === 1 && W.visits[0].new === true, `first ever visit sends one tick marked new (${JSON.stringify(W.visits)})`);
  const body = JSON.stringify(W.visits[0]);
  ok(body === '{"new":true}', `the tick carries nothing else (${body})`);
  await page.reload({ waitUntil: "domcontentloaded" }); await sleep(500);
  ok(W.visits.length === 1, "a reload the same day does not count again");
  await page.close();
  const p2 = (await newPage(b, W, { ctx: context })).page;
  await p2.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" }); await sleep(500);
  ok(W.visits.length === 1, "another tab the same day does not count again");
  await p2.evaluate(() => localStorage.setItem("nl-day", "2000-01-01")); await p2.reload({ waitUntil: "domcontentloaded" }); await sleep(600);
  ok(W.visits.length === 2 && W.visits[1].new === false, `next day: counted again, as a returning device (${JSON.stringify(W.visits[1])})`);
  const W2 = world({});
  const p3 = (await newPage(b, W2)).page;
  await p3.evaluateOnNewDocument(() => { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); });
  await p3.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" }); await sleep(600);
  ok(!(W2.visits?.length), "storage blocked: no tick at all, so no device is counted over and over");
});

scenario("narrow phone layout: no sideways scrolling on home, shelf, detail", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 3000, { games: 100 })) } } });
  const { page } = await newPage(b, W, { viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } });
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pickInput", { visible: true }); await sleep(500);
  const ov = () => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  let o = await ov(); ok(o.sw <= o.cw, `home: no overflow (${o.sw} vs ${o.cw})`);
  await pickLibrary(page, "alpha"); await waitCards(page, 12); await sleep(500);
  o = await ov(); ok(o.sw <= o.cw, `shelf: no overflow (${o.sw} vs ${o.cw})`);
  const logo = await page.$eval(".brand img", img => {
    const { width, height } = img.getBoundingClientRect();
    return { width, height };
  });
  ok(logo.width === 32 && logo.height === 32, `shelf logo: 32 × 32 (${logo.width} × ${logo.height})`);
  await page.click("#grid .card"); await sleep(500);
  const d = await page.$eval("#detail", e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
  ok(d.l >= -1 && d.r <= d.w + 1, `detail sheet fits the screen (${Math.round(d.l)}..${Math.round(d.r)} of ${d.w})`);
  await page.evaluate(() => document.querySelector("#detail").close()); await sleep(500);   // closing a dialog triggers a delayed history.back()
  await page.evaluate(() => document.querySelector("#libBtn").click()); await sleep(200);
  const lm = await page.$eval("#account", e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
  ok(lm.l >= -1 && lm.r <= lm.w + 1, `library list fits the screen (${Math.round(lm.l)}..${Math.round(lm.r)} of ${lm.w})`);
  await page.evaluate(() => document.querySelector("#addLib")?.click());
  await page.waitForSelector("#pickInput", { visible: true }); await page.type("#pickInput", "https://beta.bibliocommons.com/"); await page.evaluate(() => document.querySelector("#pickForm").requestSubmit());
  await page.waitForSelector("#guestIntro[open]", { timeout: 8000 });
  const m = await page.$eval("#guestIntro", e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; });
  ok(m.l >= -1 && m.r <= m.w + 1 && m.b <= m.h + 1, `the copying pop-up fits a phone screen (${Math.round(m.l)}..${Math.round(m.r)} of ${m.w})`);
  try { await page.screenshot({ path: path.join(os.tmpdir(), "nl-mobile-toast.png") }); } catch {}
});

scenario("several library cards: the list remembers each library, All my libraries merges them, a hold button per library", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 300, { prefix: "FILM" })) }, beta: { body: snapBody(makeRows("beta", 200, { prefix: "FILM" })) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "alpha"); await waitCards(page, 12);
  await page.evaluate(() => document.querySelector("#libBtn").click()); await sleep(200);
  ok(!(await page.$("[data-lib-mine]")), "one library: no combined option yet");
  await page.evaluate(() => document.querySelector("#addLib").click());
  await pickLibrary(page, "beta");
  await page.waitForFunction(() => /Beta/.test(document.querySelector("#libBtn").textContent) && !document.querySelector("#shelf").hidden, { timeout: 20000 }); await waitCards(page, 12);
  await page.evaluate(() => document.querySelector("#libBtn").click()); await sleep(200);
  const names = await page.$$eval("[data-lib-i]", bs => bs.map(x => x.textContent));
  ok(names.length === 2, `both libraries listed (${names.join(" | ")})`);
  await page.evaluate(() => document.querySelector("[data-lib-mine]").click());
  await page.waitForFunction(() => /from 2 libraries/.test(document.querySelector("#status").textContent), { timeout: 20000 });
  const st = await page.$eval("#status", e => e.textContent);
  ok(/^300 titles/.test(st), `films both libraries carry become one card (${st})`);
  ok(/All my libraries/.test(await page.$eval("#libBtn", e => e.textContent)), "header says All my libraries");
  await page.type("#q", "film movie 7 delta"); await sleep(600);
  await page.evaluate(() => [...document.querySelectorAll("#grid .card")].find(c => c.querySelector(".ttl").textContent.trim() === "FILM Movie 7 Delta").querySelector(".cover").click()); await sleep(500);
  const holds = await page.$$eval("#detailBody .actions a.btn", as => as.filter(a => /at /.test(a.textContent)).map(a => a.href));
  ok(holds.length === 2 && holds.some(h => h.includes("alpha.")) && holds.some(h => h.includes("beta.")), `a hold button for each library (${holds.length})`);
  await page.evaluate(() => document.querySelector("#detail").close()); await sleep(500);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => /from 2 libraries/.test(document.querySelector("#status")?.textContent || ""), { timeout: 20000 }).catch(() => {});
  ok(/All my libraries/.test(await page.$eval("#libBtn", e => e.textContent)), "a reload stays on All my libraries");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("rename libraries: save, cancel, reject blank names, persist and switch", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 40)) }, beta: { body: snapBody(makeRows("beta", 40)) } } });
  const { page } = await newPage(b, W, { seedState: {
    lib: "alpha", libName: "Alpha Public Library", libs: [
      { lib: "alpha", name: "Alpha Public Library" }, { lib: "beta", name: "Beta Public Library" }
    ]
  } });
  await page.goto(`https://${HOST}/?lib=alpha`, { waitUntil: "domcontentloaded" });
  await waitCards(page, 12);
  await page.click("#libBtn");
  await page.click('[data-lib-rename="0"]');
  await page.$eval("#libraryName", e => { e.value = "   "; });
  await page.$eval("#renameLibForm", e => e.requestSubmit());
  ok(await page.$eval("#renameLibErr", e => !!e.textContent), "blank names are rejected");
  await page.$eval("#libraryName", e => { e.value = '  My <local> library  '; });
  await page.$eval("#renameLibForm", e => e.requestSubmit());
  ok(await page.$eval("#libBtn", e => e.textContent) === "My <local> library", "active header uses the trimmed name");
  ok(await page.$eval('[data-lib-i="0"]', e => e.textContent) === "My <local> library", "the name is rendered as text");
  await page.click('[data-lib-rename="1"]');
  await page.$eval("#libraryName", e => { e.value = "Discard this"; });
  await page.click("#cancelRenameLib");
  ok(await page.$eval('[data-lib-i="1"]', e => e.textContent) === "Beta Public Library", "cancel leaves the name unchanged");
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitCards(page, 12);
  ok(await page.$eval("#libBtn", e => e.textContent) === "My <local> library", "the custom name survives catalog lookup after reload");
  await page.click("#libBtn");
  await page.click('[data-lib-i="1"]');
  await page.waitForFunction(() => document.querySelector("#libBtn").textContent === "Beta Public Library");
  await page.click("#libBtn");
  await page.click('[data-lib-i="0"]');
  await page.waitForFunction(() => document.querySelector("#libBtn").textContent === "My <local> library");
  ok(true, "switching libraries keeps their separate names");
  ok(page.errors.length === 0, `no page errors ${page.errors.slice(0, 1)}`);
});

scenario("shelf pagination: scrolling loads by itself for a few pages, then a button lets the reader reach the footer", async b => {
  const W = world({ snap: { alpha: { body: snapBody(makeRows("alpha", 600)) } } });
  const { page } = await newPage(b, W);
  await page.goto(`https://${HOST}/`, { waitUntil: "domcontentloaded" });
  await pickLibrary(page, "alpha");
  await waitCards(page, 12);
  for (let i = 0; i < 8; i++) { await page.$eval(".foot", e => e.scrollIntoView({ block: "end" })); await sleep(400); }
  const auto = await cards(page);
  ok(auto === 240, `scrolling filled in 4 pages by itself, then stopped (${auto} cards)`);
  const more = await page.$("#loadMore");
  ok(!!more, "there is an explicit Load more results button");
  if (!more) return;
  await more.click();
  await waitCards(page, auto + 1);
  ok(await cards(page) > auto, "Load more results appends the next page");
});

// ---- run ------------------------------------------------------------------------------------------------
// SHARD=2/6 runs every 6th scenario, starting at the 2nd: 6 of them side by side cover the whole file in about a minute
const [SHARD, SHARDS] = (process.env.SHARD || "1/1").split("/").map(Number);
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-first-run", "--disable-gpu", ...(process.env.CI ? ["--no-sandbox"] : [])] });
try {
  for (const [i, [name, fn]] of [...SCENARIOS].entries()) {
    if (i % SHARDS !== SHARD - 1) continue;
    if (ONLY && !name.includes(ONLY)) continue;
    console.log(`\n== ${name}`);
    try { await Promise.race([fn(browser), sleep(120e3).then(() => { throw new Error("scenario timed out"); })]); }
    catch (e) { fail++; console.log("  FAIL: scenario error:", e.message.split("\n")[0]); }
  }
} finally { await browser.close().catch(() => {}); }
console.log(`\n${pass} passed, ${fail} failed`);
if (results.length) console.log("measurements:", JSON.stringify(Object.fromEntries(results)));
process.exit(fail ? 1 : 0);
