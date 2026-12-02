import { isLobbyReady } from './connectors/utils'

// "Everyone has joined — go start it": a lobby (Game.pending) whose every
// seat is now taken. Only platforms that report a seat total can say so (see
// pendingLobbyText), so the rest never trigger this rather than guess.

interface LobbyGame {
  id: string
  pending?: boolean
  currentPlayer?: string
}

export const isReadyLobby = (g: LobbyGame): boolean => !!g.pending && isLobbyReady(g.currentPlayer)

// Which ready lobbies haven't been announced yet, plus the updated set of
// already-announced ids to keep (persisted by the caller, so a lobby that
// filled while the dashboard was closed is announced once on return, and one
// that stays full for days isn't announced on every refresh). A lobby that's
// present but no longer ready (someone left, or it started) is forgotten, so
// filling up again announces again. A game absent from this fetch — a
// platform still loading — is left alone rather than forgotten, or it would
// be re-announced the moment it reappears.
export function takeNewlyReady(announced: Set<string>, games: LobbyGame[]): { newly: string[]; announced: Set<string> } {
  const next = new Set(announced)
  const newly: string[] = []
  for (const g of games) {
    if (isReadyLobby(g)) {
      if (!next.has(g.id)) { next.add(g.id); newly.push(g.id) }
    } else {
      next.delete(g.id)
    }
  }
  return { newly, announced: next }
}

// Same shape as the turn-gained toast: named up to a few, then just a count
const NAMED_LIMIT = 3
export function formatLobbyReadyMessage(gameNames: string[]): string {
  if (gameNames.length <= NAMED_LIMIT) return `✅ Everyone has joined — ready to start: ${gameNames.join(', ')}`
  return `✅ Everyone has joined ${gameNames.length} waiting games — ready to start`
}

const STORAGE_KEY = 'lobbies-ready-announced'
const MAX_REMEMBERED = 200

export function readAnnounced(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export function writeAnnounced(ids: Set<string>): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids].slice(-MAX_REMEMBERED))) } catch { /* storage unavailable */ }
}
