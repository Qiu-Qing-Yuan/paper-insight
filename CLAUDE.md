# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Paper Insight — an AI & CS paper analysis platform: a Vue 3 SPA over static JSON (one file per conference-year), plus an Express server that adds importing, translation and the admin backend. Covers ACL, EMNLP, NeurIPS, ICML and ICLR, 2023–2026 (NeurIPS 2026 was not online yet as of 2026-12).

## Commands

```bash
# Install all dependencies (root + client)
npm run install:all

# Start production server (client + API on port 8000, or $PORT); builds the client first if it is missing or stale
npm start

# Development — run both in separate terminals:
npm start                     # API server on :8000
cd client && npm run dev      # Vite dev server on :5173 (proxies /api → :8000)

# Build client for production
npm run build                 # runs vue-tsc + vite build → client/dist/

# Python data pipeline (run in order, requires requests + beautifulsoup4)
python scripts/crawl_acl2025.py
python scripts/get_abstracts.py
python scripts/translate_continue.py
python scripts/add_venue_and_translate.py

# Import proceedings (same code as the /library page)
node scripts/import.js                   # list new volumes online
node scripts/import.js --auto            # import all of them, then rebuild the star map
node scripts/import.js ICML 2026         # one volume; --file x.bib to read a local file, --limit MB, --no-atlas
node scripts/export-data.js              # reports/*.md → papers.json and keyword files (ACL 2025 only)

# Star map data (needs numpy, scipy, scikit-learn, numba; ~1 min, deterministic)
python scripts/build_atlas.py            # writes client/public/data/atlas/
python scripts/build_atlas.py --inspect  # prints region keywords, for naming
```

Rerun `build_atlas.py` whenever any volume JSON changes (importing does it): the atlas files store papers by position. When papers are only added or removed, the old positions and the 72 region names in `scripts/atlas_regions.json` are kept and the new papers are settled among them. If it has to lay the map out from scratch, names no longer match the fingerprint and English keywords are used until they are rewritten.

Optional `.env` keys (never commit it): `TRANSLATE_API_URL` / `TRANSLATE_API_KEY` / `TRANSLATE_MODEL` (any OpenAI-compatible chat API), `ADMIN_USER` / `ADMIN_PASSWORD`, `KV_REST_API_URL` / `KV_REST_API_TOKEN`. For tests against scratch folders: `PAPER_DATA_DIR`, `PAPER_STATE_DIR`, `PAPER_DESK_DIR`.

No test suite or linter configured.

## Architecture

**Two-app structure**: Express backend (`server/`) + Vue 3 SPA (`client/`).

### Server (`server/`)

- `index.js` — Express entry point. Serves `client/dist/` as static files, exposes REST API. Missing files under `/data`, `/assets` and `/api` return 404, not the SPA page.
- `preflight.js` — runs before anything else: checks that dependencies are installed and runs the client build when `client/dist/` is missing or older than the client sources. If a rebuild fails, the previous build is served.
- `parser.js` — Parses `reports/*.md` markdown into structured paper objects. Each paper has: title, venue, authors, id, abstract_en, abstract_zh.
- `cache.js` — `DataCache` class that invalidates on file mtime change. No manual cache clear needed.
- `keywords.js` — Noun-only keyword extraction using predefined dictionaries (`NOUN_SET`, `ZH_NOUN_SET`).
- `classify.js` — `SUB_RULES`: ~50 regex rules matching paper titles to subcategories. `categorize()` applies them; JS rules override markdown categories. The only copy of the rules: the client gets finished categories from `slim.js`.
- `slim.js` — the light data the client loads, computed from the volume files: `/data/list/<KEY>.json` (titles, authors, categories, no abstracts), `/data/text/<KEY>/<n>.json` (64 abstracts each) and `/data/words/<KEY>.json` (terms per paper, for the word cloud). `KEY` is like `ICML-2026`. Express makes them on request and remakes them when a volume or its `zh/` file changes; `vite build` writes them to `dist/data/`; nothing is stored in git.

- `library.js` — importing, capacity and eviction. The oldest year is removed **only when space runs out** (limit, or less than 500 MB of free disk), after the user confirms; `--auto` / auto mode does it unasked. Settings and partial downloads live in `data/library/`. `sources.js` has one reader per official site; OpenReview is not used, its API now demands a human check.
- `translate.js` — engines in order: `.env` model, then Google's public endpoint (unofficial, often unreachable). Terms are corrected with `client/src/glossary.json`, results go to `client/public/data/zh/`. `net.js` does all outgoing requests (system proxy, retries, generic User-Agent).
- `desk.js` — the admin backend, shared by Express and the Vercel function `api/desk/[do].js`. `store.js` keeps its data in files under `data/desk/` or in Redis over REST; on Vercel without Redis it is `null` and every desk endpoint answers 503. `places.js` works out country and coarse coordinates.
  - Rules to keep: no cookies for visitors, no IP stored (ids are hashes with a salt that changes daily), Do Not Track respected, coordinates rounded to 1°. The account can only be created from localhost; online it comes from env vars.

### API Endpoints

- `GET /api/papers` — all papers from reports/*.md
- `GET /api/paper?id=xxx` — single paper
- `GET /api/keywords?lang=en|zh&sub=xxx` — noun keywords, optional subcategory filter
- `GET /api/refresh` — clear server cache
- `GET /api/progress` — data loading progress
- `GET /api/translate?v=CONF-YEAR&id=xxx` — Chinese title and abstract of one paper (also a Vercel function)
- `/api/library/*` — volumes, check, import, translate, settings; writes are accepted from localhost only
- `/api/desk/*` — public: `hit`, `say`, `board`, `site`, `me`, `setup`, `login`, `logout`; the rest needs the login cookie

### Client (`client/`)

Vue 3 + TypeScript + Vite. Pinia for state, Vue Router (hash history, lazy routes). The client reads static JSON from `client/public/data/`, so it runs without the Express API; importing, server translation, messages and `/admin` then say they are unavailable.

- `src/conf.ts` — conference names, shelf order, tier rules (`tierOf`, `venueLabel`). `src/dates.ts` — schedule date helpers.
- `src/stores/papers.ts` — one *volume* (conference + year) loaded at a time. Routes with `meta.data` trigger `ensureLoaded()`; the home page only fetches the current list in idle time. `stores/library.ts` — favorites and history in localStorage.
- `src/composables/` — `usePaperQuery` (papers page; the URL query is the source of truth), `usePaperFilter` (word cloud), `usePagination`, `usePickVolume`, `useTheme`.
- `src/texts.ts` — abstracts arrive separately: `abstract_en` is `undefined` until `loadText(p)` (one paper) or `store.loadTexts()` (whole volume, only for searches) has run. Use `useText()` in components; papers are not reactive.
- `index.html` — its inline script preloads the code and data of the opened route before the bundle arrives; `vite.config.ts` fills in the file names at `/*PAGES*/`. A new page that loads data early belongs there. The Chinese serif font is loaded after the data (`main.ts`). Downloads share one line and Vercel ignores fetch priority, so a page registers what the reader waits for with `putFirst()` (`ui.ts`) and starts the big star map files only after it.
- `src/zh.ts` — Chinese text of a paper: `zh/` files, then `/api/translate`, then the browser's built-in `Translator`. `src/terms.ts` maps Chinese search words to English titles.
- `src/visit.ts` — visitor counting; skips Do Not Track, users who opted out, and browsers that logged in to `/admin`. `src/site.ts` — what the keeper edited (notice, picks, paper fixes, schedules), applied when a volume, the star map titles or the schedule load. Data files stay untouched.
- `src/desk/` and `components/desk/` — the admin page (`/admin?tab=live|visits|inbox|content|settings`). `stage.ts` draws the live view: globe → sources → star map, one light per visit. `demo.ts` makes random visits for the demo mode, which must always be labelled 演示.
- `src/components/` — `VolumeShelf` (home and volume picker), `PaperField` (canvas, one dot per paper), `ScheduleLanes`, `BarList`, `PaperRow`, `PaperDrawer`, `CommandPalette` (Ctrl/⌘ K).
- `src/atlas/` — the paper star map (论文星图). `engine.ts` is raw WebGL2 (no three.js): one point per paper, morphs from the shelf (`morph` 0) to the map (`morph` 1), `strata` pulls the years apart, `paint()` sets colours. `data.ts` loads `public/data/atlas/`; `labels.ts` places region names; `paper.worker.ts` reads one paper off the main thread, by id or by position in its volume, so a shared `?at=` link does not wait for all titles. Used by `AtlasStory.vue` (home scroll story), `views/AtlasPage.vue` (`/atlas?q=…&at=CONF-YEAR/<id>`) and `StarLocator.vue` (paper page).
  - Terrain: `terrain.ts` turns paper density into height per year (each paper weighted by 1 / its conference-year size, Workshop/Findings-tier rows excluded, same basis as the region `share`). `engine.reliefGoal` raises it, `engine.era` (index into `meta.years`, or `null` for the mean) picks the year, `engine.raise()` builds it lazily. `sign.ts` draws the year numeral that stands behind the mountains.
  - Voyage: `voyage.ts` finds the cheapest path between two papers through `neighbors.bin` (`findRoute`) and flies the camera along it (`Flight`). URL: `/atlas?from=CONF-YEAR/<id>&to=CONF-YEAR/<id>`; `?trip=1` opens the empty panel. UI is `VoyagePanel.vue`, `VoyageCaption.vue`, `EraBar.vue`. `poster.ts` renders the route to a PNG via `engine.snapshot()`.
  - The hop numbers in the copy come from `meta.hops`, measured by `build_atlas.py` over all pairs.
  - River (思潮之河, `/trends`): `river.ts` lays the same points out as streams over the years, width = share averaged over conferences. A conference-year that is not online yet carries the previous year forward, and the page says so. `words.json` holds the rising and fading title words.
- `setNight()` in `src/ui.ts` toggles `data-night` on `<html>`; the site goes dark while the map is on stage, whatever theme the user chose.
- `src/router.ts` wraps route changes in the View Transitions API; `.vt-source` (list title) morphs into `.vt-title` (paper page).
- `src/style.css` — design tokens. `data-conf` on `<html>` or any element switches `--c` / `--c-t` / `--cloth`; `data-tier` (1–4) gives the shade ramp; `data-theme` is `light` or `dark`.
- ECharts is bundled and used only by the word cloud page. Fonts are self-hosted via `@fontsource-variable`.

### Data Flow

Client: `client/public/data/*.json` → `server/slim.js` → `/data/list|text|words` → `src/api.ts` → Pinia store → Vue components (whole-volume search still reads the original file)

REST API: `reports/*.md` → `server/parser.js` → `server/cache.js` → `/api/*` (cache invalidates on mtime; the current client does not call it)

## Reports (`reports/`)

16 markdown files (00-15), each covering a research direction. Entry point: `reports/00_总览.md`. All in Chinese. The `categorize()` JS rules in `classify.js` are the authoritative categorization, not the markdown metadata.

## Quirks

- The old crawl/translate Python scripts use hardcoded Windows paths (`E:\paper\ACL2025\...`). `build_atlas.py` does not.
- Paper classification is regex-based on titles — miscategorized papers land in "其他".
- `client/dist/` is git-ignored; `npm start` creates it when needed. Root `data/` is git-ignored too: visitor logs, messages and the admin account must stay out of git.
