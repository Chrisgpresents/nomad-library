// The website check (/api/library) with the network mocked: pasting any normal library website should find the catalog.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readCatalogLink, readerId, isReaderLib, readerCatalog, searchLink } from "../public/catalog.js";
import { onRequestGet as library } from "../functions/api/library.js";
import { onRequestPost as want } from "../functions/api/want.js";
import { onRequestPost as request } from "../functions/api/request.js";
import { onRequestPost as notify } from "../functions/api/notify.js";
import { onRequestGet as unsubscribe } from "../functions/api/unsubscribe.js";

const stored = new Map();
globalThis.caches = { default: { async match(k) { return stored.get(k.url)?.clone(); }, async put(k, r) { stored.set(k.url, r.clone()); } } };
const original = globalThis.fetch;
const bc = (slug, site) => Response.json({ entities: { libraries: { [slug]: { longName: `${slug} library`, cmsUrl: site } } } });
// a fake internet: pages by URL, BiblioCommons answers for known slugs
function internet(pages, known) {
  globalThis.fetch = async (url) => {
    const u = String(url);
    const g = u.match(/gateway\.bibliocommons\.com\/v2\/libraries\/([a-z0-9-]+)$/);
    if (g) return known[g[1]] ? bc(g[1], known[g[1]]) : new Response("{}", { status: 404 });
    const p = pages[u] || pages[u.replace(/\/$/, "")];
    if (!p) return new Response("nope", { status: 404 });
    if (p.redirect) { const r = new Response(p.html || "<html></html>", { headers: { "content-type": "text/html" } }); Object.defineProperty(r, "url", { value: p.redirect }); return r; }
    if (p.status) return new Response("blocked", { status: p.status });
    return new Response(p.html, { headers: { "content-type": "text/html" } });
  };
}
const env = (libs = {}) => ({ DB: { prepare: sql => ({ bind: (...a) => ({ first: async () => (libs[a[0]] ? { slug: a[0], name: libs[a[0]] } : null), run: async () => ({}) }) }) } });
const ask = async (q, e = env()) => { const r = await library({ request: new Request("https://x/api/library?q=" + encodeURIComponent(q)), env: e, waitUntil() {} }); return { status: r.status, body: await r.json() }; };

await test("a pasted catalog address works as before", async () => {
  internet({}, { chipublib: "https://www.chipublib.org" });
  const r = await ask("https://chipublib.bibliocommons.com/v2/search?query=x");
  assert.equal(r.status, 200); assert.equal(r.body.slug, "chipublib");
});
await test("a normal library website: the catalog link on its homepage is followed", async () => {
  internet({
    "https://smalltown.org": { html: '<a href="/about">About</a> <a href="https://catalog.smalltown.org/search">Search the catalog</a>' },
    "https://catalog.smalltown.org/search": { redirect: "https://smalltown.bibliocommons.com/v2/search", html: "" },
  }, { smalltown: "https://smalltown.org" });
  const r = await ask("smalltown.org");
  assert.equal(r.status, 200); assert.equal(r.body.slug, "smalltown");
});
await test("a homepage that only links to BiblioCommons somewhere in its text", async () => {
  internet({ "https://lib.example.org": { html: '<script>var u="https://eastport.bibliocommons.com/v2/home"</script>' } }, { eastport: "https://lib.example.org" });
  assert.equal((await ask("https://lib.example.org")).body.slug, "eastport");
});
await test("a guess from the web address is believed only when the library's own site agrees", async () => {
  internet({ "https://nypl.org": { html: "<html>no links</html>" }, "https://spl.org": { html: "<html>no links</html>" } },
    { nypl: "https://nypl.bibliocms.com", spl: "http://bibliocms.com/" });
  assert.equal((await ask("nypl.org")).body.slug, "nypl", "nypl.org -> nypl, its own site is nypl.bibliocms.com");
  const wrong = await ask("spl.org");
  assert.equal(wrong.status, 404, "spl.org must NOT open BiblioCommons' unrelated 'spl' (Stratford)"); assert.equal(wrong.body.unsupported, true);
});
await test("a known library website whose homepage hides its catalog still opens", async () => {
  internet({ "https://vpl.ca": { status: 403 } }, { vpl: "http://bibliocms.com/" });
  assert.equal((await ask("https://www.vpl.ca/")).body.slug, "vpl");
});
await test("another catalog system is recognized from the link alone, with a title search for it", async () => {
  internet({ "https://roxbury.aspendiscovery.org": { status: 403 } }, {});
  const r = await ask("https://roxbury.aspendiscovery.org/?browseCategory=x");
  assert.equal(r.status, 404); assert.equal(r.body.unsupported, true);
  assert.equal(r.body.vendor, "aspen"); assert.equal(r.body.host, "roxbury.aspendiscovery.org"); assert.equal(r.body.name, "Roxbury");
  assert.equal(r.body.catalog.find, "https://roxbury.aspendiscovery.org/Search/Results?lookfor={q}&searchIndex=Keyword&searchSource=local");
  assert.doesNotMatch(r.body.error, /catalog|BiblioCommons/i, "the message never uses jargon");
  // a homepage whose "Catalog" link leads to a Polaris catalog on another domain
  internet({ "https://freelibrary.org": { html: '<title>Home | Free Library of Somewhere</title><a href="https://catalog.freelibrary.org/">Catalog</a>' },
    "https://catalog.freelibrary.org/": { html: '<a href="/polaris/search/default.aspx?ctx=3.1033.0.0.6">Search</a> PowerPAC' } }, {});
  const p = await ask("freelibrary.org");
  assert.equal(p.status, 404); assert.equal(p.body.vendor, "polaris"); assert.equal(p.body.name, "Free Library of Somewhere");
  assert.match(p.body.catalog.find, /^https:\/\/catalog\.freelibrary\.org\/polaris\/search\/searchresults\.aspx\?ctx=1\.1033\.0\.0\.1&type=Keyword&term=\{q\}/);
  // nothing recognizable: the website itself is the fallback, flagged as unknown so the page asks for the catalog link
  internet({ "https://tinylib.org": { html: "<title>Tiny Library</title><p>Hours</p>" } }, {});
  const t = await ask("tinylib.org");
  assert.equal(t.status, 404); assert.equal(t.body.unknown, true); assert.equal(t.body.catalog.url, "https://tinylib.org");
});
await test("Corvina WebPac and the Monguz portal (Szabó Ervin Library, Budapest) are recognized, each with a title search", async () => {
  internet({}, {});
  // not read as Sierra, even though the address has "/WebPac/"
  const a = await ask("https://saman.fszek.hu/WebPac/CorvinaWeb?action=advancedsearchpage");
  assert.equal(a.status, 404); assert.equal(a.body.vendor, "corvina"); assert.equal(a.body.host, "saman.fszek.hu");
  assert.equal(a.body.catalog.find, "https://saman.fszek.hu/WebPac/CorvinaWeb?action=find&index0=ZUTY&text0={q}&textlogic0=and&pagesize=10");
  const b = await ask("https://fszekonline.fszek.hu/search/-/search/clearform");
  assert.equal(b.status, 404); assert.equal(b.body.vendor, "monguz"); assert.equal(b.body.host, "fszekonline.fszek.hu");
  assert.equal(b.body.catalog.find, "https://fszekonline.fszek.hu/search?p_p_id=GenericSearch_WAR_akfweb&p_p_lifecycle=1&p_p_state=normal&p_p_mode=view&_GenericSearch_WAR_akfweb_searchType=simple&term={q}&type=allFields&dbid=solr");
  // a library homepage that links to either one
  internet({ "https://fszek.hu": { html: '<title>Home | Fővárosi Szabó Ervin Könyvtár</title><a href="https://fszekonline.fszek.hu/search/-/search/clearform">Katalógus</a>' } }, {});
  const h = await ask("fszek.hu");
  assert.equal(h.body.vendor, "monguz"); assert.match(h.body.catalog.find, /term=\{q\}/);
});
const arena = await import("../../nomad-library-data/readers/axiell.mjs").catch(() => null);
for (const [host, path, name] of [
  ["beds-arena.culturalservices.net", "/web/arena/search", "Bedfordshire Libraries"],
  ["hagen.arena.axiell.de", "/suche", "Stadtbücherei Hagen"],
  ["www.stadtbibliothek.freiburg.de", "/suche", "Stadtbibliothek Freiburg"],
]) await test("Axiell Arena: " + name + " uses one DVD search and copy id, without the visitor's session", async () => {
  const home = "https://" + host, url = home + path, id = "axiell." + host;
  const record = url.replace(/(search|suche)$/, "results;jsessionid=abc?p_auth=secret#old");
  internet({ "https://example.org": { html: '<a href="' + url + '">Catalogue</a>' } }, {});
  for (const input of [home, url, record, "http://" + host.replace(/^www\./, ""), "https://example.org"]) {
    const { body } = await ask(input);
    assert.equal(body.vendor, "axiell"); assert.equal(body.name, name);
    assert.equal(body.catalog.url, url); assert.equal(readerId(body.catalog), id);
    if (arena) assert.equal(arena.libFromUrl(body.catalog.url).id, id);
  }
  let stored;
  const db = { prepare: () => ({ bind: (...args) => ({ first: async () => null, run: async () => { stored = args; } }), first: async () => ({ n: 0 }) }) };
  const save = url => want({ request: new Request("https://x/api/want", { method: "POST", body: JSON.stringify({ lib: id, url }) }), env: { DB: db } });
  assert.equal((await save("https://wrong.example.org/web/arena/search")).status, 400);
  assert.equal((await save(record)).status, 200);
  assert.equal(stored[3], url);
  const link = new URL(searchLink(readerCatalog(id), "Chéri & the Order [DVD]"));
  assert.equal(link.origin + link.pathname, url);
  assert.equal(link.searchParams.get("p_r_p_arena_urn:arena_facet_queries"), "mediaClass_facet=dvd");
  assert.equal(link.searchParams.get("p_r_p_arena_urn:arena_search_query"), "Chéri & the Order");
  assert.equal(link.searchParams.get("p_r_p_arena_urn:arena_search_type"), "solr");
});
await test("Arena portlets on other hosts keep their scope without claiming unrelated searches", () => {
  assert.equal(readCatalogLink("https://example.org/web/events/search").system, "");
  assert.equal(readCatalogLink("https://example.org/suche").system, "");
  assert.equal(readCatalogLink("https://user:pass@library.example.org/web/arena/search"), null);
  assert.equal(readCatalogLink("https://hagen.arena.axiell.de.example.org/").system, "");
  for (const input of ["https://lib.example.org/catalog/web/arena/results", "https://lib.example.org/web/town/search?p_p_id=searchResult_WAR_arenaportlet"]) {
    const cat = readCatalogLink(input);
    assert.equal(cat.system, "axiell"); assert.ok(cat.find.includes("{q}"));
    assert.equal(readerId(cat), "", "an Arena catalog nobody has tried gets Check at, not a promised copy");
  }
});
await test("a Corvina catalog gets a copy id the copier's reader agrees with (nomad-library-data/readers/corvina.mjs libFromUrl)", () => {
  const id = u => readerId(readCatalogLink(u));
  assert.equal(id("https://saman.fszek.hu/WebPac/CorvinaWeb?action=advancedsearchpage"), "corvina.saman.fszek.hu");
  assert.equal(id("https://saman.fszek.hu/WebPac/CorvinaWeb;jsessionid=AB12?action=find"), "corvina.saman.fszek.hu");
  assert.equal(id("https://x.hu/katalogus/CorvinaWeb"), "corvina.x.hu_katalogus-corvinaweb");
  assert.ok(isReaderLib("corvina.saman.fszek.hu"));
  assert.equal(readerCatalog("corvina.saman.fszek.hu").find, "https://saman.fszek.hu/WebPac/CorvinaWeb?action=find&index0=ZUTY&text0={q}&textlogic0=and&pagesize=10");
});
await test("a Koha catalog gets a copy id the copier's reader agrees with (nomad-library-data/readers/koha.mjs libFromUrl)", async () => {
  const id = u => readerId(readCatalogLink(u));
  assert.equal(id("https://catalog.cclsny.org/cgi-bin/koha/opac-detail.pl?biblionumber=576758"), "koha.catalog.cclsny.org");
  assert.equal(id("https://catalog.cclsny.org/cgi-bin/koha/opac-search.pl?q=dune&limit=branch:FRANKLNVIL"), "koha.catalog.cclsny.org_franklnvil");
  assert.ok(isReaderLib("koha.catalog.cclsny.org_franklnvil"));
  // a bare catalog home page is named by its Koha links
  internet({ "https://catalog.fargolibrary.org": { html: '<title>Fargo Public Library catalog</title><form action="/cgi-bin/koha/opac-search.pl"></form>' } }, {});
  const a = await ask("https://catalog.fargolibrary.org/");
  assert.equal(a.body.vendor, "koha"); assert.equal(a.body.host, "catalog.fargolibrary.org");
  const ko = await import("../../nomad-library-data/readers/koha.mjs").catch(() => null);   // both repos side by side: ids must match
  if (ko) for (const u of ["https://catalog.cclsny.org/cgi-bin/koha/opac-detail.pl?biblionumber=1", "https://catalog.cclsny.org/cgi-bin/koha/opac-search.pl?q=x&limit=branch:FRANKLNVIL"])
    assert.equal(ko.libFromUrl(u).id, id(u));
});
await test("a Sierra WebPAC catalog gets a copy id the copier's reader agrees with (nomad-library-data/readers/sierra.mjs libFromUrl)", async () => {
  const id = u => readerId(readCatalogLink(u));
  assert.equal(id("https://classic.cincinnatilibrary.org/record=b1935053"), "sierra.classic.cincinnatilibrary.org");
  assert.equal(id("https://marinet.lib.ca.us/search~S3/X?SEARCH=alien"), "sierra.marinet.lib.ca.us_s3");
  assert.equal(id("https://www.coolcat.org/search/X"), "sierra.coolcat.org");
  assert.ok(isReaderLib("sierra.marinet.lib.ca.us_s3"));
  const si = await import("../../nomad-library-data/readers/sierra.mjs").catch(() => null);   // both repos side by side: ids must match
  if (si) for (const u of ["https://classic.cincinnatilibrary.org/record=b1935053", "https://marinet.lib.ca.us/search~S3/X?SEARCH=alien", "https://www.coolcat.org/search/X", "https://catalog.plsinfo.org/patroninfo~S12", "https://library.cityofdenton.com/search/X?searchscope=4"])
    assert.equal(si.libFromUrl(u).id, id(u));
});
await test("an Atriuum catalog gets a copy id the copier's reader agrees with (nomad-library-data/readers/atriuum.mjs libFromUrl)", async () => {
  const id = u => readerId(readCatalogLink(u));
  assert.equal(id("https://mylpl.booksys.net/opac/lpl/index.html#/search"), "atriuum.mylpl.booksys.net_lpl");
  assert.equal(id("https://rogersplar.booksys.net/"), "atriuum.rogersplar.booksys.net");
  assert.equal(id("https://www.booksys.net/"), "");
  const at = await import("../../nomad-library-data/readers/atriuum.mjs").catch(() => null);
  if (at) for (const u of ["https://mylpl.booksys.net/opac/lpl/index.html#/search", "https://rogersplar.booksys.net/", "https://narls.booksys.net/opac/greene/"])
    assert.equal(at.libFromUrl(u).id, id(u));
});
await test("an Apollo catalog gets a copy id the copier's reader agrees with (nomad-library-data/readers/apollo.mjs libFromUrl)", async () => {
  const id = u => readerId(readCatalogLink(u));
  assert.equal(id("https://killeen.biblionix.com/catalog/"), "apollo.killeen.biblionix.com");
  assert.equal(id("https://www.biblionix.com/"), "");
  const ap = await import("../../nomad-library-data/readers/apollo.mjs").catch(() => null);
  if (ap) for (const u of ["https://killeen.biblionix.com/catalog/", "https://sims.biblionix.com/catalog/?search_biblio=12"]) assert.equal(ap.libFromUrl(u).id, id(u));
});
await test("an Evergreen catalog gets a copy id the copier's reader agrees with (nomad-library-data/readers/evergreen.mjs libFromUrl)", async () => {
  const id = u => readerId(readCatalogLink(u));
  assert.equal(id("https://evgcatalog.kcls.org/eg/opac/record/535851"), "evergreen.evgcatalog.kcls.org");
  assert.equal(id("https://evgcatalog.kcls.org/eg/opac/results?query=alien&locg=1492"), "evergreen.evgcatalog.kcls.org_1492");
  assert.equal(id("https://gapines.org/eg/opac/home?locg=1"), "evergreen.gapines.org");
  const ev = await import("../../nomad-library-data/readers/evergreen.mjs").catch(() => null);
  if (ev) for (const u of ["https://evgcatalog.kcls.org/eg/opac/record/535851", "https://evgcatalog.kcls.org/eg/opac/results?query=alien&locg=1492", "https://gapines.org/eg/opac/home?locg=1", "https://www.nccardinal.org/eg/opac/home?locg=309:12", "https://bridgeport.biblio.org/eg2/opac/home"])
    assert.equal(ev.libFromUrl(u).id, id(u));
});
await test("an Aspen catalog that links to a sister catalog keeps its own address (Marion County, #89)", async () => {
  internet({ "https://librarycat.marionfl.org": { html: '<title>Marion County Public Library System</title><form action="/Search/Results"></form><a href="/MyAccount/Home">Account</a><a href="https://marionkids.aspendiscovery.org/">Kids catalog</a>' } }, {});
  const a = await ask("https://librarycat.marionfl.org/");
  assert.equal(a.body.vendor, "aspen"); assert.equal(a.body.host, "librarycat.marionfl.org");
});
await test("an Ocean State Libraries catalog (Rhode Island's Aspen) is recognized, with copies off by default", async () => {
  const c = readCatalogLink("https://wwpl.oslri.net/");
  assert.equal(c.system, "aspen"); assert.equal(c.host, "wwpl.oslri.net");
  assert.equal(c.find, "https://wwpl.oslri.net/Search/Results?lookfor={q}&searchIndex=Keyword&searchSource=local");
  assert.equal(readerId(c), "", "its catalog refuses programs, so no copy is promised");
  // a library website whose catalog link is its *.oslri.net host
  internet({ "https://westwarwicklibrary.org": { html: '<title>Home | West Warwick Public Library</title><a href="https://wwpl.oslri.net/">Catalog</a>' } }, {});
  const r = await ask("westwarwicklibrary.org");
  assert.equal(r.status, 404); assert.equal(r.body.unsupported, true);
  assert.equal(r.body.catalog.system, "aspen"); assert.equal(r.body.catalog.url, "https://wwpl.oslri.net/");
});
await test("an Aspen catalog outside Rhode Island gets no copy id, so the site promises nothing", async () => {
  const root = readCatalogLink("https://roxbury.aspendiscovery.org/");
  assert.equal(root.system, "aspen"); assert.equal(readerId(root), "");
  const walls = readCatalogLink("https://roxbury.aspendiscovery.org/?browseCategory=roxbury_new_york_times_best_sellers");
  assert.equal(walls.system, "aspen", "the catalog is still recognized, so Check at works");
  assert.equal(readerId(walls), "", "a walled Aspen host is never copied, so it is never promised");
  // only a real dot before oslri.net counts: a lookalike host is not the consortium
  const near = readCatalogLink("https://evil-oslri.net/?browseCategory=x");
  assert.equal(near.system, "aspen"); assert.equal(readerId(near), "");
});
await test("a German OCLC OPEN catalog is recognized from its link, its pages, or a library website's Katalog link", async () => {
  internet({ "https://katalog.stadtbuecherei.frankfurt.de": { status: 403 } }, {});
  const a = await ask("https://katalog.stadtbuecherei.frankfurt.de/Mediensuche/Einfache-Suche?id=2461829");
  assert.equal(a.body.vendor, "open");
  assert.equal(a.body.catalog.find, "https://katalog.stadtbuecherei.frankfurt.de/Permalink.aspx?search={q}");
  // the catalog's bare home page: named by the OPEN scripts it loads
  internet({ "https://katalog.stadtbuecherei.frankfurt.de": { html: '<title>Startseite - Katalogportal - Stadtbücherei Frankfurt am Main</title><script src="/DesktopModules/OCLC.OPEN.PL.DNN.BaseLibrary/x.js"></script>' } }, {});
  const b = await ask("katalog.stadtbuecherei.frankfurt.de");
  assert.equal(b.body.vendor, "open"); assert.equal(b.body.host, "katalog.stadtbuecherei.frankfurt.de");
  // a library website whose "Katalog" link leads to the catalog
  internet({ "https://stadtbuecherei.example.de": { html: '<title>Stadtbücherei Beispielstadt</title><a href="https://katalog.example.de/">Katalog</a>' },
    "https://katalog.example.de/": { html: '<a href="http://katalog.example.de/Mediensuche/ErweiterteSuche.aspx">Erweiterte Suche</a>' } }, {});
  const c = await ask("stadtbuecherei.example.de");
  assert.equal(c.body.vendor, "open"); assert.equal(c.body.host, "katalog.example.de");
});
const bern = "https://katalog.kob.ch/NetBiblio/";
const oberland = "https://biblio-oberland-ost.info/NetBiblio/katalog/";
await test("NetBiblio (#41) keeps the catalogue and branch, dropping searches, account and waiting-room details", async () => {
  const calls = [];
  globalThis.fetch = async url => { calls.push(String(url)); return new Response("", { status: 403 }); };
  for (const [input, root, name] of [
    ["katalog.kob.ch", bern, "Bern"],
    [bern + "bp/wr?ticket=private", bern, "Bern"],
    [bern + "search/shortview?searchTerm=private&return=https://seattle.bibliocommons.com", bern, "Bern"],
    [oberland + "interlaken", oberland + "interlaken/", "Interlaken"],
    [oberland.toLowerCase() + "interlaken/search/fullview?searchResultId=123&searchTerm=private#old", oberland + "interlaken/", "Interlaken"],
    [oberland + "grindelwald/account/login?token=private", oberland + "grindelwald/", "Grindelwald"],
  ]) {
    const { status, body } = await ask(input);
    assert.equal(status, 404); assert.equal(body.vendor, "netbiblio"); assert.equal(body.unknown, false);
    assert.ok(body.name.includes(name)); assert.equal(body.catalog.url, root);
    assert.equal(readerId(body.catalog), "");
    assert.doesNotMatch(JSON.stringify(body), /private|ticket|searchResultId|#old/);
    const form = root === bern ? "fromStartPage=True" : "searchForm=StartPage";
    assert.equal(searchLink(body.catalog, "Chéri & Co [DVD]"), root + "search/shortview?searchField=W&searchType=Simple&searchTerm=Ch%C3%A9ri%20%26%20Co&" + form);
  }
  assert.deepEqual(calls, []);
  for (const input of ["https://example.org/?next=/NetBiblio/", "https://example.org/NetBiblioHelp/", "https://katalog.kob.ch.example.org/"])
    assert.notEqual(readCatalogLink(input)?.system, "netbiblio");
  assert.equal(readCatalogLink("https://reader:password@katalog.kob.ch/NetBiblio/"), null);
  assert.equal(readCatalogLink(oberland + "bad%2Fname/"), null);
});
await test("NetBiblio homepage search forms and links keep the branch without calling the catalogue", async () => {
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (url === "https://www.kob.ch") return new Response('<form method="get" action="' + bern + 'search/shortview?searchField=W&amp;searchType=Simple&amp;fromStartPage=True"><input name="searchTerm"></form>');
    if (url === "https://example.ch") return new Response('<a href="/NetBiblio/katalog/west/">Katalog</a>');
    return new Response('<a href="' + oberland + 'interlaken">Katalogsuche</a><a href="https://biblio-oberland-ost.info/NetBiblio">Verbund</a>');
  };
  assert.equal((await ask("www.kob.ch")).body.catalog.url, bern);
  const { body } = await ask("boedeli-bibliothek.ch");
  assert.equal(body.catalog.url, oberland + "interlaken/");
  assert.match(body.name, /Interlaken/);
  assert.equal((await ask("example.ch")).body.catalog.url, "https://example.ch/NetBiblio/katalog/west/");
  assert.deepEqual(calls, ["https://www.kob.ch", "https://boedeli-bibliothek.ch", "https://example.ch"]);
});
await test("NetBiblio requests and notifications distinguish two libraries at the same host", async () => {
  const keys = [], subscriptions = [], saved = [];
  const db = { prepare: sql => ({ first: async () => ({ n: 0 }), bind: (...args) => ({
    run: async () => {
      if (sql.startsWith("INSERT INTO requests")) keys.push(args[0]);
      if (sql.startsWith("INSERT INTO emails")) { subscriptions.push(args[2]); saved.push(args[4]); }
    }
  }) }) };
  const post = (fn, body) => fn({ request: new Request("https://x/api", { method: "POST", body: JSON.stringify(body) }), env: { DB: db } });
  for (const branch of ["interlaken", "grindelwald", "interlaken"]) {
    const url = oberland + branch + "/";
    await post(request, { host: new URL(url).host, vendor: "netbiblio", url });
    await post(notify, { kind: "library", email: "reader@example.com", lib: { url: url + "account/login?ticket=oldticket" } });
    assert.equal(saved.at(-1), url);
  }
  assert.equal(keys.length, 3); assert.notEqual(keys[0], keys[1]); assert.equal(keys[0], keys[2]);
  assert.deepEqual(subscriptions, keys);
});
await test("a site that is down or slow returns a controlled answer", async () => {
  globalThis.fetch = async () => { throw new DOMException("timeout", "TimeoutError"); };
  const r = await ask("down.example.org"); assert.equal(r.status, 404); assert.equal(r.body.unsupported, true);
});
await test("counting a request: validated, clipped, one statement", async () => {
  let sql = "", args = [];
  const e = { DB: { prepare: s => ({ first: async () => ({ n: 3 }), bind: (...a) => { sql = s; args = a; return { run: async () => ({}), first: async () => ({ n: 3 }) }; } }) } };
  const post = body => request({ request: new Request("https://x/api/request", { method: "POST", body: JSON.stringify(body) }), env: e });
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ name: "Denville Free Public Library", city: "Denville", st: "nj", vendor: "Aspen Discovery" })).status, 200);
  assert.match(sql, /ON CONFLICT\(key\) DO UPDATE SET n = n \+ 1/); assert.equal(args[3], "NJ");
  await post({ name: "x".repeat(900) }); assert.ok(args[1].length <= 120);
});
await test("email sign-ups: checked, robots ignored, a duplicate is one row, the library's catalog is kept", async () => {
  const rows = new Map();
  const e = { DB: { prepare: sql => ({
    first: async () => ({ n: rows.size }),
    bind: (...a) => ({
      run: async () => { if (/^INSERT INTO emails/.test(sql)) { const k = a.slice(0, 3).join("|"); if (!rows.has(k)) rows.set(k, a); } if (/^DELETE FROM emails/.test(sql)) for (const [k, r] of rows) if (r[0] === a[0]) rows.delete(k); return {}; },
      first: async () => [...rows.values()].find(r => r[6] === a[0]) ? { email: [...rows.values()].find(r => r[6] === a[0])[0] } : null }) }) } };
  const post = body => notify({ request: new Request("https://x/api/notify", { method: "POST", body: JSON.stringify(body) }), env: e });
  assert.equal((await post({ email: "nope" })).status, 400);
  assert.equal((await post({ email: "bot@example.com", website: "http://spam" })).status, 200); assert.equal(rows.size, 0, "the hidden robot field saves nothing");
  assert.equal((await post({ email: " Fan@Example.com ", kind: "library", lib: { name: "Roxbury", url: "https://roxbury.aspendiscovery.org/?browseCategory=x" } })).status, 200);
  await post({ email: "fan@example.com", kind: "library", lib: { name: "Roxbury", url: "https://roxbury.aspendiscovery.org/" } });
  await post({ email: "fan@example.com", kind: "updates" });
  assert.equal(rows.size, 2, "the same library twice is one row; updates is its own row");
  const lib = [...rows.values()].find(r => r[1] === "library");
  assert.deepEqual(lib.slice(0, 6), ["fan@example.com", "library", "roxbury.aspendiscovery.org", "Roxbury", "https://roxbury.aspendiscovery.org/?browseCategory=x", "aspen"]);
  assert.match(lib[6], /^[A-Za-z0-9_-]{24}$/, "each row has an unsubscribe token");
  const r = await unsubscribe({ request: new Request("https://x/api/unsubscribe?t=" + lib[6]), env: e });
  assert.match(await r.text(), /unsubscribed/); assert.equal(rows.size, 0, "unsubscribe deletes every row for that address");
});
globalThis.fetch = original;

test("a library that switched Encore off is searched, and copied, through its classic catalog (#29)", () => {
  const c = readCatalogLink("https://catalog.npl.org/iii/encore/home?lang=eng");
  assert.equal(c.system, "sierra"); assert.equal(readerId(c), "sierra.catalog.npl.org");
  assert.equal(searchLink(c, "Dark Knight"), "https://catalog.npl.org/search/X?SEARCH=Dark%20Knight&SORT=D");
  assert.equal(readerCatalog("encore.catalog.npl.org", "https://catalog.npl.org/iii/encore/").find, c.find);   // visitors who saved it before
  assert.equal(readCatalogLink("https://encore.delco.lib.pa.us/iii/encore/").system, "encore");
});

test("requests to libraries carry our own name, never a browser's", async () => {
  const { readFileSync } = await import("node:fs");
  for (const f of ["functions/api/library.js", "lib/core.js", "tools/find_libraries.py"]) {
    const s = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.ok(!/Mozilla|Chrome\//.test(s), f + " uses a browser's name");
    assert.ok(s.includes("NomadLibrary/1.0 (+https://library.nomadovernormal.com/for-libraries)"), f + " says who we are");
  }
});
