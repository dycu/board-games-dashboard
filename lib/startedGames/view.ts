import type { Game, Platform } from '../types'
import type { StartedGame } from './diff'

// A row of the "Recently started" list: a start the dashboard noticed, or a
// running game the site itself dates (created: only its creation, not its start)
export type StartedRow = StartedGame & { created?: boolean; playerAvatars?: Record<string, string> }

type ActiveLike = Pick<Game, 'id' | 'platform' | 'gameName' | 'gameType' | 'gameUrl' | 'pending' | 'startedAt' | 'createdAt' | 'players' | 'playerAvatars'>

// What the dashboard noticed starting, plus the running games the site dates and
// that it did not notice — so the list is not empty for what began before it
// started recording. A game it noticed keeps its own row (it knows whether the
// game was waiting) and takes the players as they are now, avatars included.
export function startedRows(recorded: StartedGame[], active: ActiveLike[]): StartedRow[] {
  const running = new Map(active.map(g => [g.id, g]))
  const known = new Set(recorded.map(g => g.id))
  const noticed: StartedRow[] = recorded.map(r => {
    const now = running.get(r.id)
    if (!now) return r
    return { ...r, ...(now.players.length > 0 && { players: now.players }), ...(now.playerAvatars && { playerAvatars: now.playerAvatars }) }
  })
  const fromSite: StartedRow[] = active.flatMap(g => {
    if (g.pending || known.has(g.id)) return []
    const at = g.startedAt ?? g.createdAt
    if (!at || Number.isNaN(Date.parse(at))) return []
    return [{
      id: g.id,
      platform: g.platform,
      gameName: g.gameName,
      ...(g.gameType && { gameType: g.gameType }),
      gameUrl: g.gameUrl,
      at,
      wasWaiting: false,
      ...(g.players.length > 0 && { players: g.players }),
      ...(g.playerAvatars && { playerAvatars: g.playerAvatars }),
      ...(!g.startedAt && { created: true }),
    }]
  })
  return [...noticed, ...fromSite].sort((a, b) => b.at.localeCompare(a.at))
}

// The rows the History page shows: those inside its period, on the platforms and
// passing the filters it has chosen, and matching what is typed in its search box
export function startedInView(
  rows: StartedRow[],
  view: {
    from: Date
    to: Date
    platforms: Platform[]
    keep: (g: { platform: Platform; gameType?: string; gameName: string }) => boolean
    search: string
  },
): StartedRow[] {
  const q = view.search.trim().toLowerCase()
  return rows.filter(g => {
    const t = Date.parse(g.at)
    return t >= view.from.getTime() && t <= view.to.getTime()
      && view.platforms.includes(g.platform)
      && view.keep(g)
      && (!q || (g.gameType || g.gameName).toLowerCase().includes(q))
  })
}
