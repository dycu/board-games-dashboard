import { Platform, PLATFORM_URLS } from '../types'
import { CatalogEntry } from '../catalogs/types'
import { CatalogPlatform, CATALOG_PLATFORMS } from '../catalogs/cache'
import { matchCatalog } from '../catalogs/match'
import { bgaGamePanelUrl } from './bgaSlug'

// A catalog match below this is too loose to send someone to start a game of it
const MIN_SCORE = 0.9

export interface PlayUrlInput {
  platform: Platform
  gameName: string
  playUrl?: string  // from a Search result — already the right page
  gameUrl?: string  // a played table's URL
}

export { bgaSlugFromTableUrl } from './bgaSlug'

export async function resolvePlayUrl(
  input: PlayUrlInput,
  getCatalog: (p: CatalogPlatform) => Promise<CatalogEntry[]>,
): Promise<string> {
  const home = PLATFORM_URLS[input.platform]
  if (input.playUrl && /^https?:\/\//.test(input.playUrl)) return input.playUrl

  if (input.platform === 'bga' && input.gameUrl) {
    const panel = bgaGamePanelUrl(input.gameUrl)
    if (panel) return panel
  }

  // choochoo.games is one game; the map is chosen on its create page
  if (input.platform === 'choochoo') return `${PLATFORM_URLS.choochoo}app/games/create`

  if ((CATALOG_PLATFORMS as Platform[]).includes(input.platform)) {
    try {
      const [best] = matchCatalog(input.gameName, await getCatalog(input.platform as CatalogPlatform))
      if (best && best.score >= MIN_SCORE) return best.url
    } catch {
      // catalog unavailable — the home page still works
    }
  }
  // Alpha games aren't in BGA's public list, but their slug is usually the
  // name squashed to lowercase letters and digits (Civolution -> civolution)
  if (input.platform === 'bga') {
    const slug = input.gameName.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (slug) return `https://boardgamearena.com/gamepanel?game=${slug}`
  }
  return home
}
