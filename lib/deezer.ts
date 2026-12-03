/**
 * Deezer lookups made from the browser. The site is a static export, so there is no server to proxy
 * through, and Deezer's public API sends no CORS headers. It does support JSONP (`output=jsonp`),
 * which needs no API key.
 */

const API = 'https://api.deezer.com'
const TIMEOUT_MS = 10_000
const MAX_LEN = 200

type DeezerAlbum = { id: number; title: string; nb_tracks?: number; record_type?: string; artist?: { name?: string } }
type DeezerTrack = {
  id: number
  title: string
  title_short?: string
  preview?: string
  track_position?: number
  disk_number?: number
  album?: { title?: string }
}

export type DeezerAlbumPreviews = {
  albumId: string | null
  tracks: { id: string; title: string; preview: string | null; position: number | null; disc: number }[]
}

/** What to search for when a track has no preview from the album lookup, or its preview fails. */
export type PreviewLookup = { id: string | null; artist: string; title: string; album: string | null }

let sequence = 0

/** Loads `path` as JSONP. Resolves `null` on network errors, timeouts and Deezer `{ error }` bodies. */
function jsonp<T>(path: string, params: Record<string, string> = {}): Promise<T | null> {
  if (typeof document === 'undefined') return Promise.resolve(null)

  return new Promise((resolve) => {
    const callback = `__deezer_${Date.now().toString(36)}_${sequence++}`
    const url = new URL(path, API)
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
    url.searchParams.set('output', 'jsonp')
    url.searchParams.set('callback', callback)

    const registry = window as unknown as Record<string, unknown>
    const script = document.createElement('script')
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (value: T | null, answered: boolean) => {
      clearTimeout(timer)
      script.remove()
      // A response that arrives after a timeout still calls the callback, so leave a no-op behind.
      if (answered) delete registry[callback]
      else registry[callback] = () => {}
      resolve(value)
    }

    registry[callback] = (data: unknown) =>
      finish(data && typeof data === 'object' && !('error' in data) ? (data as T) : null, true)
    script.onerror = () => finish(null, false)
    timer = setTimeout(() => finish(null, false), TIMEOUT_MS)
    script.src = url.href
    document.head.appendChild(script)
  })
}

/** Trims and bounds free text, and strips `"` and `\` so it can't break out of Deezer's quoted search syntax. */
function clean(value: string | null | undefined) {
  if (!value) return null
  const trimmed = value.replace(/["\\]/g, ' ').trim()
  return trimmed && trimmed.length <= MAX_LEN ? trimmed : null
}

const isDeezerId = (value: string | null | undefined): value is string => Boolean(value && /^\d{1,15}$/.test(value))

function normalize(value: string | undefined) {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

/** Only `https://*.dzcdn.net` clips are ever handed to the audio element. */
function isDeezerPreview(url: unknown): url is string {
  if (typeof url !== 'string') return false
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'https:' && hostname.endsWith('.dzcdn.net')
  } catch {
    return false
  }
}

// Deezer album ids never change, so a match is reused for the rest of the visit.
const albumIdCache = new Map<string, string>()

async function findAlbumId(artist: string, title: string) {
  const key = `${artist}\u0000${title}`
  const cached = albumIdCache.get(key)
  if (cached) return cached

  const result = await jsonp<{ data?: DeezerAlbum[] }>('/search/album', {
    q: `artist:"${artist}" album:"${title}"`,
    limit: '15',
  })
  const candidates = result?.data ?? []
  if (!candidates.length) return null

  const wantTitle = normalize(title)
  const wantArtist = normalize(artist)
  const score = (a: DeezerAlbum) =>
    (normalize(a.title) === wantTitle ? 4 : normalize(a.title).startsWith(wantTitle) ? 2 : 0) +
    (normalize(a.artist?.name) === wantArtist ? 2 : 0) +
    (a.record_type === 'album' ? 1 : 0)

  const best = [...candidates].sort((a, b) => score(b) - score(a) || (b.nb_tracks ?? 0) - (a.nb_tracks ?? 0))[0]
  const id = String(best.id)
  albumIdCache.set(key, id)
  return id
}

/**
 * Finds an album on Deezer (by id when known, otherwise by artist and title) and lists its tracks
 * with fresh preview URLs. The tracklist is never cached, because preview URLs are signed and expire.
 */
export async function fetchAlbumPreviews(album: { id?: string | null; artist: string; title: string }): Promise<DeezerAlbumPreviews> {
  const artist = clean(album.artist)
  const title = clean(album.title)

  let albumId = isDeezerId(album.id) ? album.id : null
  if (!albumId && artist && title) albumId = await findAlbumId(artist, title)
  if (!albumId) return { albumId: null, tracks: [] }

  const result = await jsonp<{ data?: DeezerTrack[] }>(`/album/${albumId}/tracks`, { limit: '200' })
  const tracks = (result?.data ?? []).map((t) => ({
    id: String(t.id),
    title: t.title_short ?? t.title,
    preview: isDeezerPreview(t.preview) ? t.preview : null,
    position: t.track_position ?? null,
    disc: t.disk_number ?? 1,
  }))
  return { albumId, tracks }
}

/** Resolves one track's 30-second preview: by Deezer track id first, then by search, preferring the same album. */
export async function resolvePreview(lookup: PreviewLookup): Promise<string | null> {
  if (isDeezerId(lookup.id)) {
    const track = await jsonp<DeezerTrack>(`/track/${lookup.id}`)
    if (isDeezerPreview(track?.preview)) return track.preview
  }

  const artist = clean(lookup.artist)
  const title = clean(lookup.title)
  const album = clean(lookup.album)
  if (!artist || !title) return null

  const result = await jsonp<{ data?: DeezerTrack[] }>('/search', { q: `artist:"${artist}" track:"${title}"`, limit: '10' })
  const candidates = (result?.data ?? []).filter((t) => isDeezerPreview(t.preview))
  const albumMatch = album ? candidates.find((t) => t.album?.title?.toLowerCase() === album.toLowerCase()) : undefined
  return (albumMatch ?? candidates[0])?.preview ?? null
}
