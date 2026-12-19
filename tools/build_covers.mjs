// Cover numbers per film: public/ix/covers.json = { "<IMDb digits>": "<upc or isbn>,<upc or isbn>" }, the disc numbers of
// that film most libraries hold. When a library's own disc has no picture (brand new or rare pressings), the page asks
// the SAME library's cover service for one of these instead. Nothing here is a picture, and no other service is used.
// TV is left out: a season's cover must be that season's.
//   node --max-old-space-size=8000 tools/build_covers.mjs <folder with the published <id>.json.gz copies>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData as dir } from "node:worker_threads";

const isbnOk = s => s.length === 10 ? [...s].reduce((t, c, i) => t + (10 - i) * (/x/i.test(c) ? 10 : +c), 0) % 11 === 0 : /^97[89]\d{10}$/.test(s);
function numberOf(c) {
  let isbn = "", upc = "";
  if (c[0] === "~") [, isbn, upc] = c.split("~");
  else if (/syndetics\.com/i.test(c)) { upc = (c.match(/[?&]upc=(\d+)/i) || [])[1] || ""; isbn = (c.match(/[?&]isbn=(\w+)/i) || [])[1] || ""; }
  return /^\d{11,13}$/.test(upc) ? upc : isbnOk(isbn) ? isbn : "";
}
if (isMainThread) {
  const from = process.argv[2], files = fs.readdirSync(from).filter(f => f.endsWith(".gz")), held = new Map();
  let i = 0, live = 8;
  for (let w = 0; w < 8; w++) {
    const W = new Worker(new URL(import.meta.url), { workerData: from });
    const next = () => W.postMessage(i < files.length ? files.slice(i, i += 30) : null);
    W.on("message", m => { for (const [k, n] of m) held.set(k, (held.get(k) || 0) + n); next(); });
    W.on("exit", () => { if (--live) return; write(); });
  }
  function write() {
    const films = new Map();
    for (const [k, n] of held) { const [t, num] = k.split("|"); if (!films.has(t)) films.set(t, []); films.get(t).push([n, num]); }
    const out = {};
    // a number only 1 library has is usually that library's own problem disc
    for (const [t, a] of films) { const best = a.filter(x => x[0] > 1).sort((x, y) => y[0] - x[0] || (x[1] < y[1] ? -1 : 1)).slice(0, 2); if (best.length) out[t] = best.map(x => x[1]).join(","); }
    const body = JSON.stringify(out), file = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/ix/covers.json");
    fs.writeFileSync(file, body);
    console.log(`${Object.keys(out).length} films from ${files.length} copies, ${(body.length / 1e6).toFixed(2)} MB, ${(zlib.gzipSync(body).length / 1e6).toFixed(2)} MB gz`);
  }
} else parentPort.on("message", files => {
  if (!files) process.exit(0);
  const n = new Map();
  for (const f of files) {
    let d; try { d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, f)))); } catch { continue; }
    const seen = new Set();
    for (const r of d.rows || []) {
      if (!r[13] || !r[5] || r[9] || r[3] === "g") continue;
      const num = numberOf(r[5]), k = String(r[13]).replace(/^tt0*/, "") + "|" + num;
      if (num && !seen.has(k)) { seen.add(k); n.set(k, (n.get(k) || 0) + 1); }
    }
  }
  parentPort.postMessage([...n]);
}), parentPort.postMessage([]);
