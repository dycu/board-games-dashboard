import { CatalogEntry } from './types'

const BASE = 'https://play.tabletapasgames.com'

// Same engine as BoardTogether (lib/catalogs/boardtogether.ts): every title has its
// own page in the library (/library/[titleId], the id being the catalog entry's own),
// where a table is started.
const playUrl = (titleId: string) => `${BASE}/library/${encodeURIComponent(titleId)}`

interface CatalogPayload {
  status: string
  payload: { id: string; metadata: { name: string } }[]
}

export function parseTabletapasCatalog(json: string): CatalogEntry[] {
  const parsed: CatalogPayload = JSON.parse(json)
  return (parsed.payload ?? []).map(g => ({ name: g.metadata.name, url: playUrl(g.id) }))
}

export async function fetchTabletapasCatalog(): Promise<CatalogEntry[]> {
  const res = await fetch(`${BASE}/api/v1/catalog`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`TableTapas catalog fetch failed: HTTP ${res.status}`)
  return parseTabletapasCatalog(await res.text())
}
