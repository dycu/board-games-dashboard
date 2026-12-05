import type { Game } from '../types'
import type { StartedGame } from './diff'

// A row of the "Recently started" list: a start the dashboard noticed, or a
// running game the site itself dates (created: only its creation, not its start)
export type StartedRow = StartedGame & { created?: boolean }

type ActiveLike = Pick<Game, 'id' | 'platform' | 'gameName' | 'gameType' | 'gameUrl' | 'pending' | 'startedAt' | 'createdAt'>

// Midnight at the start of yesterday, local time
export function startOfYesterday(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime()
}

// What the dashboard noticed starting, plus the games running now that the site
// dates to since yesterday and that it did not notice — so the list is not empty
// for what began before it started recording. A game it noticed keeps its own
// row (it knows whether the game was waiting).
export function startedRows(recorded: StartedGame[], active: ActiveLike[], now = new Date()): StartedRow[] {
  const since = startOfYesterday(now)
  const known = new Set(recorded.map(g => g.id))
  const fromSite: StartedRow[] = active.flatMap(g => {
    if (g.pending || known.has(g.id)) return []
    const at = g.startedAt ?? g.createdAt
    if (!at || !(Date.parse(at) >= since)) return []
    return [{
      id: g.id,
      platform: g.platform,
      gameName: g.gameName,
      ...(g.gameType && { gameType: g.gameType }),
      gameUrl: g.gameUrl,
      at,
      wasWaiting: false,
      ...(!g.startedAt && { created: true }),
    }]
  })
  return [...recorded, ...fromSite].sort((a, b) => b.at.localeCompare(a.at))
}
