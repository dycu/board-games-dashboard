import { Platform } from './types'
import { playedKey } from './backlog/played'

// A game that just ended, waiting for the after-game panel (rating, lists, tags
// for the people at the table, a note). Kept in localStorage so a closed tab
// or a refresh doesn't lose it.
export interface ReviewGame {
  id: string // the finished game's id, e.g. "bga:123"
  platform: Platform
  gameName: string
  gameType?: string
  gameUrl: string
  players: string[]
}

const QUEUE_KEY = 'after-game-queue'
const HANDLED_KEY = 'after-game-handled'
const HANDLED_LIMIT = 300
const QUEUE_LIMIT = 10

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage unavailable — the queue just won't persist */ }
}

export const readQueue = (): ReviewGame[] => read<ReviewGame[]>(QUEUE_KEY, [])

// Adds newly ended games, skipping ones already queued or already handled
export function enqueueFinished(games: ReviewGame[]): ReviewGame[] {
  const handled = new Set(read<string[]>(HANDLED_KEY, []))
  const queue = readQueue()
  const have = new Set(queue.map(g => g.id))
  const next = [...queue, ...games.filter(g => !handled.has(g.id) && !have.has(g.id))].slice(-QUEUE_LIMIT)
  write(QUEUE_KEY, next)
  return next
}

// Done or dismissed: out of the queue, and never queued again
export function markHandled(id: string): ReviewGame[] {
  const handled = [...read<string[]>(HANDLED_KEY, []).filter(h => h !== id), id].slice(-HANDLED_LIMIT)
  write(HANDLED_KEY, handled)
  const next = readQueue().filter(g => g.id !== id)
  write(QUEUE_KEY, next)
  return next
}

// The ranking key the game's reaction counts towards
export const reviewKey = (g: Pick<ReviewGame, 'platform' | 'gameName' | 'gameType'>): string => playedKey(g)
