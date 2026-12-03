import { Game, Platform } from '../types'
import { todayKey } from '../moveCounts/track'
import { resolveOpponent, waitingOn, namesIn } from '../opponents/track'
import { PerPlayerWatchEntry, GameDayCounts, getWatch, putWatch, deleteWatch, getGameDays, putDays, deleteDays } from './store'
import type { TrackState } from '../tracking/store'

// Fallback credits for a 3+ player game with no reported currentPlayer —
// resolveOpponent() can't say exactly who moved, but myTurn itself always
// says whether it was *my* move or someone else's, so that split is always
// available even when the exact name isn't.
export const ME_KEY = 'me'
export const OPPONENTS_KEY = 'opponents'

// Same true/false-flip detection as lib/moveCounts/track.ts and
// lib/opponents/track.ts, but crediting a specific player (or one of the
// two fallback keys above) for each move instead of counting a total or
// timing a response. myTurn flipping true -> false is always *my* move,
// unambiguously — the other three cases (false -> true, or the resolved
// opponent changing mid-wait without myTurn flipping at all, in a 3+
// player game that does report who's up) credit whichever opponent was
// being waited on, or OPPONENTS_KEY when that was never resolved.
const sameNames = (a: string[], b: string[]) => a.length === b.length && a.every(n => b.includes(n))

function reconcile(prevWatch: Record<string, PerPlayerWatchEntry>, games: Game[]): {
  all: Record<string, PerPlayerWatchEntry>
  changed: Record<string, PerPlayerWatchEntry>
  increments: Record<string, Record<string, number>> // gameId -> playerKey -> moves to credit today
} {
  const all: Record<string, PerPlayerWatchEntry> = {}
  const changed: Record<string, PerPlayerWatchEntry> = {}
  const increments: Record<string, Record<string, number>> = {}

  const credit = (gameId: string, playerKey: string, amount = 1) => {
    const forGame = increments[gameId] ?? (increments[gameId] = {})
    forGame[playerKey] = (forGame[playerKey] ?? 0) + amount
  }

  for (const g of games) {
    const prev = prevWatch[g.id]
    const opponentName = resolveOpponent(g)
    const waiting = waitingOn(g)
    // several people at once is stored as a list; one person (or nobody known) keeps the old shape
    const entryFor = (myTurn: boolean): PerPlayerWatchEntry => ({ myTurn, opponentName, ...(waiting.length > 1 && { waiting }) })
    // who the previous fetch was waiting on, including entries stored before lists existed
    // (whose opponentName may be a joined "Ann, Bob" text)
    const prevWaiting = prev ? (prev.waiting ?? namesIn(prev.opponentName, g.players) ?? []) : []

    if (!prev) {
      const fresh = entryFor(g.myTurn)
      all[g.id] = fresh
      changed[g.id] = fresh
      // The very first time this tracker sees a table, lib/moveCounts/
      // track.ts (running far longer already) may already have a count of
      // *my* moves today on it — back-credit that now rather than quietly
      // starting from zero, so a table already active today doesn't show
      // up with no history at all. It only ever counts my own moves (an
      // opponent's are never visible to it), so there's nothing to
      // back-credit for opponents.
      if (g.moveCountToday) credit(g.id, ME_KEY, g.moveCountToday)
      continue
    }

    if (prev.myTurn === g.myTurn) {
      // Mid-wait handoff: someone on the previous list is no longer on it, so their
      // move just completed even though myTurn itself never flipped (a 3+ player
      // game that reports who is up, or several acting at once and finishing one by one).
      if (!prev.myTurn && waiting.length > 0 && !sameNames(prevWaiting, waiting)) {
        const left = prevWaiting.filter(n => !waiting.includes(n))
        if (prevWaiting.length === 0) credit(g.id, OPPONENTS_KEY)
        else for (const n of left) credit(g.id, n)
        const next = entryFor(prev.myTurn)
        all[g.id] = next
        changed[g.id] = next
      } else {
        all[g.id] = prev
      }
      continue
    }

    if (prev.myTurn) credit(g.id, ME_KEY)
    // it is my turn again: everyone who was being waited on has moved
    else if (prevWaiting.length > 0) for (const n of prevWaiting) credit(g.id, n)
    else credit(g.id, OPPONENTS_KEY)
    const next = entryFor(g.myTurn)
    all[g.id] = next
    changed[g.id] = next
  }

  return { all, changed, increments }
}

// Side effect only (same contract as attachMoveCounts/attachOpponentTracking
// — must run on every fetch for the tracking to work at all): credits
// today's moves per player onto each table's own history, read back by
// app/api/table-moves for the popup chart on its card.
// track: see attachMoveCounts
export async function attachPerPlayerMoveCounts(platform: Platform, games: Game[], track?: TrackState): Promise<Game[]> {
  // Same exclusion as lib/opponents/track.ts's attachOpponentTracking, and
  // for the same reason: a lobby's currentPlayer is pendingLobbyText's own
  // status blurb, not a player name, and resolveOpponent can't tell the
  // difference — left in, that text got "credited" with a move once the
  // table actually started and the real first player took its place.
  const relevant = games.filter(g => g.platform === platform && !g.pending)
  try {
    const today = todayKey()
    const prevWatch = track ? track.perPlayerWatch as Record<string, PerPlayerWatchEntry> : await getWatch(platform)
    const { all, changed, increments } = reconcile(prevWatch, relevant)
    const vanished = Object.keys(prevWatch).filter(id => !(id in all))

    const creditedIds = Object.keys(increments)
    const currentDays = await Promise.all(creditedIds.map(id => getGameDays(platform, id)))
    const dayUpdates: Record<string, GameDayCounts> = {}
    creditedIds.forEach((id, i) => {
      const current = currentDays[i]
      const todayCounts = { ...(current[today] ?? {}) }
      for (const [playerKey, n] of Object.entries(increments[id])) {
        todayCounts[playerKey] = (todayCounts[playerKey] ?? 0) + n
      }
      dayUpdates[id] = { ...current, [today]: todayCounts }
    })

    await Promise.all([
      putWatch(platform, changed),
      deleteWatch(platform, vanished),
      putDays(platform, dayUpdates),
      deleteDays(platform, vanished),
    ])
  } catch {
    // A KV hiccup should just mean no per-player history recorded this
    // refresh, not that the games themselves fail to show
  }
  return games
}
