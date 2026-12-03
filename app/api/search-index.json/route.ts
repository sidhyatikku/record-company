import { getSearchIndex } from '@/lib/albums'

// Prerendered at build time to `out/api/search-index.json`.
export const dynamic = 'force-static'

export function GET() {
  return Response.json(getSearchIndex())
}
