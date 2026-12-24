# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Paper Insight — an AI & CS paper analysis platform. A Node.js Express server reads classified paper data from markdown reports at runtime, serving a Vue 3 SPA frontend. Currently covers ACL 2025 (4548 papers across 18 research directions), with ICML/EMNLP/NeurIPS support via dynamic API fetching.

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

# Star map data (needs numpy, scipy, scikit-learn, numba; ~1 min, deterministic)
python scripts/build_atlas.py            # writes client/public/data/atlas/
python scripts/build_atlas.py --inspect  # prints region keywords, for naming
```

Rerun `build_atlas.py` whenever any volume JSON changes: the atlas files store papers by position. If the layout changes, the region names in `scripts/atlas_regions.json` no longer match its fingerprint and English keywords are used until the 72 names are rewritten.

No test suite or linter configured.

## Architecture

**Two-app structure**: Express backend (`server/`) + Vue 3 SPA (`client/`).

### Server (`server/`)

- `index.js` — Express entry point. Serves `client/dist/` as static files, exposes REST API. Missing files under `/data`, `/assets` and `/api` return 404, not the SPA page.
- `preflight.js` — runs before anything else: checks that dependencies are installed and runs the client build when `client/dist/` is missing or older than the client sources. If a rebuild fails, the previous build is served.
- `parser.js` — Parses `reports/*.md` markdown into structured paper objects. Each paper has: title, venue, authors, id, abstract_en, abstract_zh.
- `cache.js` — `DataCache` class that invalidates on file mtime change. No manual cache clear needed.
- `keywords.js` — Noun-only keyword extraction using predefined dictionaries (`NOUN_SET`, `ZH_NOUN_SET`).
- `classify.js` — `SUB_RULES`: ~50 regex rules matching paper titles to subcategories. `categorizeDetailed()` applies these at load time; JS rules override markdown categories.

### API Endpoints

- `GET /api/papers` — all papers from reports/*.md
- `GET /api/paper?id=xxx` — single paper
- `GET /api/keywords?lang=en|zh&sub=xxx` — noun keywords, optional subcategory filter
- `GET /api/refresh` — clear server cache
- `GET /api/progress` — data loading progress

### Client (`client/`)

Vue 3 + TypeScript + Vite. Pinia for state, Vue Router (hash history, lazy routes). The client reads static JSON from `client/public/data/`, so it runs without the Express API.

- `src/conf.ts` — conference names, shelf order, tier rules (`tierOf`, `venueLabel`). `src/dates.ts` — schedule date helpers.
- `src/stores/papers.ts` — one *volume* (conference + year) loaded at a time. Routes with `meta.data` trigger `ensureLoaded()`; the home page does not load papers. `stores/library.ts` — favorites and history in localStorage.
- `src/composables/` — `usePaperQuery` (papers page; the URL query is the source of truth), `usePaperFilter` (word cloud), `usePagination`, `usePickVolume`, `useTheme`.
- `src/components/` — `VolumeShelf` (home and volume picker), `PaperField` (canvas, one dot per paper), `ScheduleLanes`, `BarList`, `PaperRow`, `PaperDrawer`, `CommandPalette` (Ctrl/⌘ K).
- `src/atlas/` — the paper star map (论文星图). `engine.ts` is raw WebGL2 (no three.js): one point per paper, morphs from the shelf (`morph` 0) to the map (`morph` 1), `strata` pulls the years apart, `paint()` sets colours. `data.ts` loads `public/data/atlas/`; `labels.ts` places region names; `paper.worker.ts` reads one paper off the main thread. Used by `AtlasStory.vue` (home scroll story), `views/AtlasPage.vue` (`/atlas?q=…&at=CONF-YEAR/<id>`) and `StarLocator.vue` (paper page).
- `setNight()` in `src/ui.ts` toggles `data-night` on `<html>`; the site goes dark while the map is on stage, whatever theme the user chose.
- `src/router.ts` wraps route changes in the View Transitions API; `.vt-source` (list title) morphs into `.vt-title` (paper page).
- `src/style.css` — design tokens. `data-conf` on `<html>` or any element switches `--c` / `--c-t` / `--cloth`; `data-tier` (1–4) gives the shade ramp; `data-theme` is `light` or `dark`.
- ECharts is bundled and used only by the word cloud page. Fonts are self-hosted via `@fontsource-variable`.

### Data Flow

Client: `client/public/data/*.json` → `src/api.ts` → Pinia store → Vue components

REST API: `reports/*.md` → `server/parser.js` → `server/cache.js` → `/api/*` (cache invalidates on mtime; the current client does not call it)

## Reports (`reports/`)

16 markdown files (00-15), each covering a research direction. Entry point: `reports/00_总览.md`. All in Chinese. The `categorizeDetailed()` JS rules in `classify.js` are the authoritative categorization, not the markdown metadata.

## Quirks

- All Python scripts use hardcoded Windows paths (`E:\paper\ACL2025\...`). Rewrite if running elsewhere.
- Paper classification is regex-based on titles — miscategorized papers land in "其他".
- `client/dist/` is git-ignored; `npm start` creates it when needed.
