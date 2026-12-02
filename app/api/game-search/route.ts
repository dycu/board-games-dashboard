import { NextRequest, NextResponse } from 'next/server'
import { CATALOG_PLATFORMS, getCatalog } from '@/lib/catalogs/cache'
import { matchCatalog } from '@/lib/catalogs/match'
import { CHOOCHOO_GAME } from '@/lib/connectors/utils'

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get('q')?.trim() ?? ''
  if (!q) {
    return NextResponse.json({ results: [], errors: [] })
  }

  const settled = await Promise.allSettled(
    CATALOG_PLATFORMS.map(async platform => {
      // every choochoo map is the same game; the map is picked on its create page
      const catalog = platform === 'choochoo'
        ? [{ name: CHOOCHOO_GAME, url: 'https://www.choochoo.games/app/games/create' }]
        : await getCatalog(platform)
      return matchCatalog(q, catalog).map(({ name, url }) => ({ name, url }))
    })
  )

  const results: { platform: string; matches: { name: string; url: string }[] }[] = []
  const errors: { platform: string; error: string }[] = []

  settled.forEach((outcome, i) => {
    const platform = CATALOG_PLATFORMS[i]
    if (outcome.status === 'fulfilled') {
      results.push({ platform, matches: outcome.value })
    } else {
      results.push({ platform, matches: [] })
      errors.push({ platform, error: outcome.reason?.message ?? 'Unknown error' })
    }
  })

  return NextResponse.json({ results, errors })
}
