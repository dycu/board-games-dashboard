import type { Game, Platform } from '../types'

// A game that has started: noticed on a refresh, not read from the site (most
// sites never say when a table started). `at` is when the dashboard noticed it,
// so it can be a few minutes later than the real start.
export interface StartedGame {
  id: string
  platform: Platform
  gameName: string
  gameType?: string
  gameUrl: string
  at: string          // ISO, when the dashboard noticed it
  wasWaiting: boolean // it was a lobby (waiting for players) on the refresh before
  players?: string[]  // who else is at the table, as it was noticed
}

type Seen = Pick<Game, 'id' | 'pending'>

// After a longer gap than this since the previous refresh (a platform that was
// switched off and back on), a game that is simply "there now" is no sign that
// it started — only a lobby seen turning into a running game still is.
export const MAX_GAP_MS = 12 * 3_600_000

// What started between two refreshes of one platform: a lobby that is now
// running, or a game that was not there at all before (an invitation accepted,
// a table that filled and started between two checks). Nothing is reported
// without a previous refresh to compare with, or the first one would list
// every game already running as "started".
export function startedBetween(prev: Seen[] | null, next: Game[], at: string, previousAt: string | null = null): StartedGame[] {
  if (!prev) return []
  const staleGap = previousAt !== null && Date.parse(at) - Date.parse(previousAt) > MAX_GAP_MS
  const before = new Map(prev.map(g => [g.id, g]))
  return next
    .filter(g => !g.pending)
    .flatMap(g => {
      const was = before.get(g.id)
      if (was && !was.pending) return []
      if (!was && staleGap) return []
      return [{
        id: g.id,
        platform: g.platform,
        gameName: g.gameName,
        ...(g.gameType && { gameType: g.gameType }),
        gameUrl: g.gameUrl,
        at,
        wasWaiting: !!was?.pending,
        ...(g.players.length > 0 && { players: g.players }),
      }]
    })
}
