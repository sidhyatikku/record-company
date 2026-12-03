/** Built at `next build` into a static file; the client loads it the first time someone types a song search. */
export const SEARCH_INDEX_URL = '/api/search-index.json'

/** One row per album with a tracklist, in shelf order: `[albumId, trackTitles]`. */
export type SearchIndex = [id: string, songs: string[]][]

export type SongMatch = { id: string; song: string }

/** Albums containing a track whose title includes the query; one match (the first song) per album. */
export function searchSongs(index: SearchIndex, query: string, limit = 300): SongMatch[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const matches: SongMatch[] = []
  for (const [id, songs] of index) {
    const song = songs.find((title) => title.toLowerCase().includes(q))
    if (song) {
      matches.push({ id, song })
      if (matches.length >= limit) break
    }
  }
  return matches
}
