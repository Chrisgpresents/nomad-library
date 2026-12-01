# Rhode Island: Ocean State Libraries (Aspen Discovery)

Rhode Island's public libraries run Aspen Discovery on per-library hosts under oslri.net. The site side is done: West Warwick works through its catalog link and Check at. No shelf copy exists, because the catalog refuses non-browser clients from every address tried, including a GitHub Actions runner. The copier side is written and fixture-tested; no live run has got past the wall.

## What the library runs

- catalog.oslri.net is a chooser page listing 50 member catalogs, each at `https://<sub>.oslri.net/`. Evidence: `aspen.js` and `AspenDiscovery 26.10.00.47` on wwpl.oslri.net, version string `26.10.00.47`.
- `/robots.txt` allows everything except AI-training bots.
- `/API/SearchAPI?method=search` answers HTTP 403 with Aspen's own page: "Forbidden" / "API requests from <address> are forbidden." That is the operator's allow list, not a bot challenge.
- A member host serves the consortium, not just that city. On wwpl.oslri.net results, records appear with "Available from another library" and copy counts for other libraries. So one member-host copy is the statewide collection.

## What the site does now (nomad-library, branch `aspen-oslri`)

- `public/catalog.js`: `.oslri.net` added to the Aspen detection; "aspen" added to `READER_SYSTEMS`; `readerId()` maps every oslri.net host (member or chooser) to the single id `aspen.catalog.oslri.net` because one copy covers the state, and it sits behind `OSLRI_COPY`, which is off by default. Other Aspen hosts get no copy id, so the site does not promise them a copy.
- `functions/api/library.js`: `.oslri.net` added to the catalog-link scan, so pasting a RI library's own website finds its catalog.
- `public/catalogs.json`: 48 entries, one per RI public library in `public/directory.json` (the IMLS FY2022 list). Names match `directory.json` exactly and map to the right host where OSLRI's display name differs: Providence Community Library to clpvd, Mayor Salvatore Mancini Union Free Library to nprovlib, Westerly Public Library to westerlylibrary, Cross' Mills Public Library to crossmills, Pascoag Free Public Library to pascoaglibrary, Libraries of Foster to fosterlibraries, Glocester Manton Free Public Library and Harmony Library both to glocesterlibraries, Maury Loontjens Memorial Library (narragansett) to narlib, Brownell Library, Home of Little Compton to brownell-libraryri. Skipped on purpose: olis (state agency), stgeorges (school library), researchprovlib (Providence Public Library special collections), catalog.oslri.net (chooser), ezone (donation page).
- Behavior today: a visitor picks the library, gets its own catalog link, browses the national shelf, and every Check at and hold button opens that library's own Aspen host in their browser.
- Copies are off by default through `OSLRI_COPY` in `public/catalog.js`, so an RI library shows its catalog link and Check at and nothing else.

## What the copier does now (nomad-library-data, branch `aspen-oslri`)

- `readers/aspen.mjs` keeps the Search API path and adds a page mode entered only on an HTTP 403 from the API. It reads the public `/Search/Results` page and its `&view=rss` output.
- Labels: discovered from the page's own facet markup and the per-record format badges, always unioned with a fixed list (Blu-ray, Blu-Ray, DVD, Video Game). A label the catalog does not recognise returns an empty page and the task is dropped, which was measured: `format:"Blu-Ray"` 5,748 results, `format:"Blu-ray"` 0.
- Paging is count-independent: keep requesting page N until an empty page or a page that adds no new grouped-work ids, capped at 400 pages. A page 2 that repeats page 1 raises a retryable error instead of shipping a 20-title shelf, because the RSS view was never confirmed to honour `page=`.
- Rows carry `avail 0`, so copies are marked `na` and the site says shelf status is not reported rather than claiming everything is on the shelf. Holds and subjects are empty; the copier adds IMDb genres.
- `libFromUrl("https://wwpl.oslri.net/")` returns id `aspen.catalog.oslri.net`, host `wwpl.oslri.net`.
- `readers/aspen.md` records the measurements. Whether one shared copy or 48 ids are published is stated as the repo owner's scheduling call.

## What was measured

| What was tried | Answer |
| --- | --- |
| API search on wwpl.oslri.net and catalog.oslri.net | 403, Aspen's own "API requests from <address> are forbidden" |
| Public `/Search/Results` page with the copier's client (`NomadLibrary/1.0`) | A bot wall: 429 "Please try again \| Library access" with Retry-After 9 to 59 on repeated probes, later a 403 on the first page request |
| `filter[]=format:"DVD"` on an ordinary page, read through a browser-class fetcher | Honoured, first results are DVDs ("A", Facets Video 2006; "... And justice for all") |
| `filter[]=format:"Blu-Ray"` | 5,748; `format:"Blu-ray"` 0 (so a wrong label is empty, not everything) |
| RSS view | Server-rendered XML, one `<item>` per grouped work with title, `/GroupedWork` link, author, pubDate year, `bookcover.php` cover, 20 items per page |

The full set, with statuses and response bodies, lives in `nomad-library-data/readers/aspen.md`, so the two files do not drift.

### The GitHub Actions runner

The authenticated account cannot push to Chrisgpresents/nomad-library-data (HTTP 403, pull only), so with permission the probe branch `probe/oslri` (commit 1079604) was pushed once to the fork https://github.com/daxtron2/nomad-library-data, and the workflow ran there.

Run https://github.com/daxtron2/nomad-library-data/actions/runs/46595856687 failed in 7 seconds. The artifact log says, in order: the search API was refused, then `permanent: aspen catalog answered with a bot wall`, `RESULT: blocked`. Stages for RSS page 1/2, page size and a full dry copy never ran.

## Attempts, in order, and what each proved

1. Assumed BiblioCommons, because the site's directory flow is BiblioCommons-first. Wrong: raw HTML showed `aspen.js`.
2. Tried the Aspen JSON API: 403 by the operator's allow list, so the existing reader could never work on OSLRI.
3. Found the public search page and its RSS view, which are server-rendered. This is the only path into OSLRI.
4. Measured format filters by hand: DVD is honoured, Blu-Ray casing matters, a wrong label returns zero.
5. Chased a reported "DVD returns 50,898 of 53,890, so the filter is ignored" claim and disproved it by reading the filtered page. The lesson is that the reported count, not the filter, is unreliable.
6. Removed count-based paging after that; added page-until-empty with a cap and a page-2 repeat guard.
7. Removed a hard failure on a missing format facet once measurement showed an unknown label is harmless.
8. Tried the copier's own client repeatedly and after idle windows: 429s, then a 403 on the first page request. No user-agent rotation, cookies, proxies, archive.org or browser automation were used, and none should be: `readers/README.md` forbids working around bot protection.
9. Ran the real copier once, dry, for one library: immediate permanent 403, no copy, no state file.
10. Decided on one shared copy id instead of 48 near-identical 50,000-title copies once a member host was shown to serve the consortium.

## What is blocked, and by what

- The block is a 403 to non-browser clients, on both the API and the public search pages. It is not a rate limit to wait out; a 25-minute idle window still answered 429/403.
- A GitHub Actions runner address is refused too. Run 46595856687 got the search API 403, then `permanent: aspen catalog answered with a bot wall` on the public page, `RESULT: blocked`. There is no remaining delivery path inside the copier.
- Page mode has therefore never run against a live catalog. Unmeasured: real page size, whether `page=` is honoured, whether `pageSize=100` is honoured, paging depth, and per-format counts. The 400-page cap stays, and it fails closed. The page-2 repeat stays retryable.
- [inference] For an allowed run, if the RSS view returns 20 items per page and the state catalogue is around 50,000 grouped works in one format, a full copy would need roughly 2,500 page requests at 1 request per second. The 400-page cap would stop well before that, so the cap or a query split would have to change.

## How to finish it

The runner step is done and failed: no copy exists or will be produced from a GitHub runner either.

What remains is OSLRI themselves allowing access, through the draft email in `docs/oslri-request.md`, which has not been sent. Nothing else is outstanding.

Until they answer, the site works only through the catalog link and Check at, and the reader is dormant. Nothing promises a shelf that does not exist, because the copier fails closed.

What an allowed run would look like (one library, dry, writes outside the repo):

```sh
ONLY_URLS="aspen.catalog.oslri.net|https://wwpl.oslri.net/" node crawl.mjs --out /tmp/oslri-try --state /tmp/oslri-try/state --only aspen.catalog.oslri.net --budget-min 40 --dry
```

- If it copies: check per-format counts, the `na` flag, 5 sample DVD rows for mislabelled books, and whether the 400-page cap line appears. Then decide shared copy versus 48 ids. Then queue RI: flip `OSLRI_COPY` to true in `public/catalog.js` first, then open one library on the site so `/api/want` records it.

## Files and checks

- nomad-library: `public/catalog.js`, `functions/api/library.js`, `public/catalogs.json`, `test/resolver.mjs`; `node --test test/resolver.mjs` 16 pass, 0 fail.
- nomad-library-data: `readers/aspen.mjs`, `readers/aspen.md`, `test/aspen.mjs`; `node --test test/aspen.mjs` 25 pass, 0 fail.
- Committed on branch `aspen-oslri` in both repos.
- Probe branch `probe/oslri` is local, with the workflow and probe script, and was pushed once to the fork https://github.com/daxtron2/nomad-library-data only. Nothing pushed to Chrisgpresents/nomad-library or Chrisgpresents/nomad-library-data, nothing published or deployed.

Last measured: 2026-12-01.
