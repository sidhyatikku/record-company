# Architecture

This document explains how Sid's Record Shelf is put together: where the data comes from, how the shelf renders, and how song previews are found and played.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, Turbopack) |
| UI | React 19, Tailwind CSS v4, hand-written skeuomorphic CSS, shadcn/ui primitives |
| Icons | lucide-react |
| Hosting | Static export (`output: 'export'`) on GitHub Pages, deployed by GitHub Actions |
| Data fetching | SWR on the client; build-time Route Handlers write static JSON |
| Audio | A single native `<audio>` element |
| Previews | Deezer public API (no key required) |
| Analytics | Google Tag Manager, Microsoft Clarity |

## Data model

### The collection

The source of truth is two per-artist folder trees: `data/albums/Album Info/<Artist>/<Title>.json` for metadata and `data/albums/Album Art/<Artist>/<Title>.<ext>` for artwork (stored with Git LFS).

`scripts/build-library.mjs` (`pnpm build:library`) turns them into:

- `data/library.json`, a manifest of every album with its info path and cover URL, and
- `public/covers/<Artist>/<Title>.webp`, web-sized covers.

It also strips Spotify IDs, URLs and tokens from the info files. At build time `lib/albums.ts` reads the manifest. Albums without artwork get a generated palette.

The collection is sorted with the `#` section (names that don't start with A–Z) first, then by artist and release date. `groupBySection` in `components/shelf/views.ts` turns the sorted list into contiguous sections.

### Summary vs. full album

- **`AlbumSummary`** has just enough to draw a spine or cover: id, title, artist, palette, cover, section. The whole shelf uses summaries.
- **`Album`** is the full record: description, genres, rating, links, and tracklist. `next build` writes one static file per album, and the dialog loads it on demand from `/api/albums/<id>.json`.

Keeping the shelf on summaries keeps the initial payload small even with nearly 2,000 items.

### Search

`next build` writes `/api/search-index.json`: every track title, grouped by album. The shelf fetches it the first time a search is two or more characters long, and `searchSongs(index, q)` in `lib/search.ts` scans it in the browser for `{ id, song }` matches. The header merges them with the artist and album filter, so a song hit shows its album on the shelf.

## Component map

```text
ShelfApp                     state: view, query, selected album
├── ShelfHeader              title, count, ViewToggle, search, shuffle
├── Bookcase                 vinyl shelf (RecordSpine × N, SectionDivider)
├── CassetteRack             cassette shelf
├── CdRack                   CD shelf
├── DigitalGallery           cover grid
└── AlbumDialog              <dialog>, loads the full album
    ├── FormatStage          vinyl / cassette / CD / digital stage art
    ├── PlayerControls       transport, seek, volume, status line
    └── AlbumDetails         metadata, genres, rating, tracklist
```

All of these live in `components/shelf/`. `use-album-player.ts` holds the playback logic and is shared by `PlayerControls` and `AlbumDetails`.

## Song previews

### 1. Matching an album on Deezer

There's no server, so Deezer is called from the browser by `lib/deezer.ts`. Deezer's API sends no CORS headers, so the calls use JSONP. When the dialog opens a real album, it calls `fetchAlbumPreviews()`, which uses the album's Deezer id when the album file has one, or otherwise searches Deezer for `artist:"…" album:"…"`, scores the candidates (exact normalized title, then matching artist, then `record_type === 'album'`, then track count), and fetches the winner's tracklist.

- The **album match** is kept for the rest of the visit, because Deezer album ids never change.
- The **tracklist** is always fetched fresh, because preview URLs are signed and expire.
- Only `https://*.dzcdn.net` URLs are accepted as previews. Anything else becomes `null`.

The player then pairs each local track with a Deezer track by normalized title and position.

### 2. Playing a track

`use-album-player.ts` keeps one `<audio>` element and exposes `status`, `currentIndex`, `progress`, `volume`, `shuffle`, and per-track availability.

```mermaid
stateDiagram-v2
  [*] --> loadingPreviews: dialog opens
  loadingPreviews --> idle: Deezer tracks matched
  idle --> buffering: play / select track
  buffering --> playing: canplay
  playing --> paused: pause
  paused --> playing: play
  playing --> buffering: next / previous / ended
  buffering --> refreshing: audio error (URL expired?)
  refreshing --> buffering: Deezer lookup returns a fresh URL
  refreshing --> unavailable: no preview found
  unavailable --> buffering: play skips to next available track
```

- **Loading.** While the album lookup is in flight, the status line reads "Finding 30-second previews on Deezer…", the play button shows a spinner, and the tracklist header shows a loading banner.
- **Unmatched tracks.** A track the album lookup didn't match is looked up on its own (`resolvePreview()`: by Deezer track id, then by search) when it's played. `play()` is called right away, before the URL arrives, so Safari still counts it as started by the click.
- **Expired URLs.** If playback fails, the hook first re-runs the album lookup, then tries the per-track lookup, before marking the track unavailable. A lookup that resolves after the listener has moved on is dropped.
- **Unavailable tracks.** A track with no preview is dimmed, tagged **No preview**, and the player shows a notice instead of playing. Pressing play or next skips to the next track that has a preview.

## Shelf hover mechanics

Every format uses the same idea: a thin spine sits on the shelf, and on hover a 3D-transformed face swings out.

- **Edge awareness.** Lifted items are positioned so they stay inside the bookcase. In the CD rack, which swings cases sideways, each slot gets a `data-side` attribute from its position in the row, and the case opens toward the middle of the shelf.
- **Hover bridge.** A lifted item extends an invisible, flat hit area (`.cd-slot:hover::after` for CDs) over the swung-out face and the gap between it and the spine. Moving the cursor from the spine onto the face keeps the hover, so the item stays held and can be clicked. Without it, the pointer would cross neighboring spines and the item would drop back.
- **Reduced motion.** Transitions are short and respect `prefers-reduced-motion`.

## Styling

- `app/globals.css` holds Tailwind v4 setup and design tokens.
- `app/shelf.css` covers the bookcase, vinyl spines, the dialog, the player, and the tracklist.
- `app/formats.css` covers cassette, CD, and digital formats and their stages.
- The wood texture is `public/textures/wood.png`. Gloss, bevels, and shadows are CSS gradients and box-shadows, with no image sprites.

## Caching summary

| Resource | Where | Lifetime |
| --- | --- | --- |
| Static files (`index.html`, album JSON, search index, covers) | GitHub Pages CDN and browser | Pages defaults (about 10 min) |
| Deezer album match | in memory | the visit |
| Deezer tracklist and per-track lookups | not cached | — |
| Full album records and search index | SWR (client) | session |
