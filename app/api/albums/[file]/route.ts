import { getAlbumById, getAlbumIds } from '@/lib/albums'

// Prerendered at build time to `out/api/albums/<id>.json`, one static file per album.
export const dynamic = 'force-static'
export const dynamicParams = false

export function generateStaticParams() {
  return getAlbumIds().map((id) => ({ file: `${id}.json` }))
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  const album = getAlbumById(file.replace(/\.json$/, ''))
  if (!album) {
    return Response.json({ error: 'Album not found' }, { status: 404 })
  }
  return Response.json(album)
}
