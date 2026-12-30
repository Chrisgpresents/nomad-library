// Maintainer only. After a deploy (tools/deploy.sh runs it), and daily: does the live site still work?
// node tools/check_live.cjs [site] [lib,lib]  -> exit 0 = fine, 1 = broken (the reason is printed)
// Checks: the home page and app.js load; with a browser (puppeteer-core + Edge or Chrome on this computer), each test
// library opens with title cards on the first screen and real cover images loaded. Without a browser: HTTP checks only.
const SITE = (process.argv[2] || "https://library.nomadovernormal.com").replace(/\/$/, "");
const LIBS = (process.argv[3] || "chipublib,bclsnj").split(",");
const fs = require("fs"), os = require("os"), path = require("path");
const problems = [];
(async () => {
  for (const p of ["/", "/app.js"]) {
    try { const r = await fetch(SITE + p + "?check=" + Date.now()); const t = await r.text(); if (r.status !== 200 || t.length < 500) problems.push(`${p} answered ${r.status} (${t.length} bytes)`); }
    catch (e) { problems.push(`${p} did not load (${e.message})`); }
  }
  let pptr = null;
  for (const m of ["puppeteer-core", path.join(os.homedir(), "node_modules", "puppeteer-core")]) { try { pptr = require(m); break; } catch {} }
  const exe = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(f => fs.existsSync(f));
  if (!problems.length && pptr && exe) {
    // drawn without the graphics chip: on 12.26.26 Edge on the iX9 drew nothing for its first 13 s, on any page, so no cover was
    // asked for and a site that worked was reported as broken
    const b = await pptr.launch({ executablePath: exe, headless: "new", args: ["--disable-gpu"] });
    for (const lib of LIBS) {
      const p = await b.newPage(), errs = [];
      p.on("pageerror", e => errs.push(String(e.message || e).slice(0, 120)));
      await p.setViewport({ width: 1400, height: 1000 });
      try {
        await p.goto(`${SITE}/?lib=${encodeURIComponent(lib)}`, { waitUntil: "networkidle2", timeout: 60000 });
        await new Promise(r => setTimeout(r, 4000));
        const look = () => p.evaluate(() => {
          const cards = document.querySelectorAll(".got, .none").length;
          const imgs = [...document.querySelectorAll("img")].filter(i => i.complete && i.naturalWidth > 20 && !/brand|logo|icon/i.test(i.src));
          return { cards, covers: imgs.length };
        });
        let r = await look();
        for (let t = 0; t < 8 && !(r.cards && r.covers); t++) { await new Promise(z => setTimeout(z, 1000)); r = await look(); }   // a slow cover service gets 8 s more
        if (!r.cards) problems.push(`${lib}: no titles on the first screen`);
        else if (!r.covers) problems.push(`${lib}: ${r.cards} titles but no cover loaded`);
        if (errs.length) problems.push(`${lib}: page error ${errs[0]}`);
        console.log(lib, JSON.stringify(r));
      } catch (e) { problems.push(`${lib}: did not open (${e.message.slice(0, 80)})`); }
      await p.close();
    }
    await b.close();
  } else if (!problems.length) console.log("no browser here: HTTP checks only");
  if (problems.length) { console.log("BROKEN: " + problems.join("; ")); process.exit(1); }
  console.log("live site OK");
})();
