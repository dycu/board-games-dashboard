import { Game, Platform } from '../types'
import { addResponseSample, getGameWatch, putGameWatch, deleteGameWatch, getOpponents, putOpponents, GameWatchEntry, OpponentEntry } from './store'
import { addMySample } from '../responseTime/store'
import type { TrackState } from '../tracking/store'

// The one opponent a waiting game is on, when it can be told apart from a
// myTurn flip alone: the site's own currentPlayer when it reports one, else
// the sole other player in a 2-player game. Anything else (3+ players, no
// currentPlayer) is genuinely ambiguous — "not my turn" doesn't say which of
// several people is holding things up — so it's left unresolved rather than
// guessed, and that game simply isn't counted toward anyone's response time.
export function resolveOpponent(game: Pick<Game, 'currentPlayer' | 'players'>): string | undefined {
  const waiting = waitingOn(game)
  return waiting.length === 1 ? waiting[0] : undefined
}

// Who a waiting game is on. Games where several people act at once (Boardgamers.space,
// BoardTogether) report currentPlayer as one joined text, "Ann, Bob, Cy": that is
// several people, not one person called that. Told apart by every part being a
// player of the table.
export function waitingOn(game: Pick<Game, 'currentPlayer' | 'players'>): string[] {
  return namesIn(game.currentPlayer, game.players) ?? (game.players.length === 1 ? [game.players[0]] : [])
}

// The player names in a currentPlayer-style text, or undefined when there is none
export function namesIn(text: string | undefined, players: string[]): string[] | undefined {
  if (!text) return undefined
  if (players.includes(text)) return [text]
  const parts = text.split(', ')
  return parts.length > 1 && parts.every(p => players.includes(p)) ? parts : [text]
}

// Compares this fetch's myTurn against what was last observed, the same
// true/false-flip detection as lib/moveCounts/track.ts, but timing both
// directions instead of just counting one: myTurn true -> false means I
// just moved (a sample of *my* response time), false -> true means the
// resolved opponent just moved (a sample of *theirs*). The same applies
// mid-wait, in a 3+ player game, when the resolved opponent changes without
// myTurn flipping (the currentPlayer moved on to someone else without it
// coming back to me yet) — that's still a completed response from the
// *previous* opponent, so it's sampled and the clock restarts for the new
// one. Without that, a multi-player game's elapsed-since-my-move time would
// all land on whoever happened to be currentPlayer right before it became
// my turn again, hugely overstating their response time and ignoring
// everyone else's. Only entries that actually changed need writing back —
// see `changed`.
function reconcile(prevWatch: Record<string, GameWatchEntry>, games: Game[], now: number) {
  const all: Record<string, GameWatchEntry> = {}
  const changed: Record<string, GameWatchEntry> = {}
  const oppSamples: { name: string; seconds: number }[] = []
  const mySamples: number[] = []

  for (const g of games) {
    const prev = prevWatch[g.id]
    const opponentName = resolveOpponent(g)

    if (!prev) {
      const fresh: GameWatchEntry = { myTurn: g.myTurn, since: now, opponentName }
      all[g.id] = fresh
      changed[g.id] = fresh
      continue
    }

    if (prev.myTurn === g.myTurn) {
      if (opponentName !== undefined && opponentName !== prev.opponentName) {
        if (!prev.myTurn && prev.opponentName) oppSamples.push({ name: prev.opponentName, seconds: now - prev.since })
        const next: GameWatchEntry = { myTurn: prev.myTurn, since: now, opponentName }
        all[g.id] = next
        changed[g.id] = next
      } else {
        all[g.id] = prev
      }
      continue
    }

    const elapsed = now - prev.since
    if (prev.myTurn) mySamples.push(elapsed)
    else if (prev.opponentName) oppSamples.push({ name: prev.opponentName, seconds: elapsed })

    const next: GameWatchEntry = { myTurn: g.myTurn, since: now, opponentName }
    all[g.id] = next
    changed[g.id] = next
  }

  return { all, changed, oppSamples, mySamples }
}

// Copies one Game field (keyed by player name, e.g. playerAvatars) onto the
// matching OpponentEntry field, skipping anyone whose stored value already
// matches — shared by the avatar and profile-URL mirroring below, so a
// person seen in the same fetch for both ends up in one merged update
// rather than two that could race each other.
function mirrorPlayerField(
  games: Game[], field: 'playerAvatars' | 'playerProfileUrls', entryKey: 'avatarUrl' | 'profileUrl',
  current: Record<string, OpponentEntry>, updates: Record<string, OpponentEntry>,
): void {
  for (const g of games) {
    for (const [playerName, value] of Object.entries(g[field] ?? {})) {
      if (current[playerName]?.[entryKey] === value) continue
      const existing = updates[playerName] ?? current[playerName] ?? { tags: [], responseSamples: [] }
      updates[playerName] = { ...existing, [entryKey]: value }
    }
  }
}

// Side effect only: records response-time samples (mine and each resolved
// opponent's) by comparing this fetch's myTurn to the last one seen for
// each game, and mirrors any avatar/profile-URL a game carries
// (Game.playerAvatars/playerProfileUrls) onto the matching opponent entry —
// all feed the Players page (its "typical reply time" stat, its avatar and
// its profile link), which otherwise has no way to see live game data at
// all. Must run on every fetch, same contract as
// attachMoveCounts/attachFirstSeenProgress.
// track: see attachMoveCounts
export async function attachOpponentTracking(platform: Platform, games: Game[], track?: TrackState): Promise<Game[]> {
  // A lobby still waiting on players has no real opponent yet — its
  // currentPlayer is pendingLobbyText's own status blurb ("1/2 joined —
  // waiting for players"), not a name, and resolveOpponent has no way to
  // tell the two apart. Left in, that text got treated as an opponent,
  // stored in the watch entry, then "credited" with a move the moment the
  // table actually started and the real first player showed up in its
  // place (reconcile's mid-wait-handoff branch, triggered by the name
  // merely changing) — confirmed live on the per-player moves chart.
  const relevant = games.filter(g => g.platform === platform && !g.pending)
  try {
    const now = Math.floor(Date.now() / 1000)
    const [prevWatch, currentOpponents] = track
      ? [track.responseWatch as Record<string, GameWatchEntry>, track.opponents as Record<string, OpponentEntry>]
      : await Promise.all([getGameWatch(platform), getOpponents(platform)])
    const { all, changed, oppSamples, mySamples } = reconcile(prevWatch, relevant, now)
    const vanished = Object.keys(prevWatch).filter(id => !(id in all))

    const updates: Record<string, OpponentEntry> = {}
    mirrorPlayerField(relevant, 'playerAvatars', 'avatarUrl', currentOpponents, updates)
    mirrorPlayerField(relevant, 'playerProfileUrls', 'profileUrl', currentOpponents, updates)

    await Promise.all([
      putGameWatch(platform, changed),
      deleteGameWatch(platform, vanished),
      ...oppSamples.map(s => addResponseSample(platform, s.name, s.seconds)),
      ...mySamples.map(s => addMySample(platform, s)),
      putOpponents(platform, updates),
    ])
  } catch {
    // A KV hiccup should just mean no samples recorded this refresh, not
    // that the games themselves fail to show
  }
  return games
}
