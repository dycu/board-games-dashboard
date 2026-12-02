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
const OFF_KEY = 'after-game-off'
const HANDLED_LIMIT = 300
const QUEUE_LIMIT = 10
// A game nobody got round to rating stops asking after a day; the Rate button on
// its History card is still there
export const QUEUE_MAX_AGE_MS = 24 * 60 * 60 * 1000

interface Queued extends ReviewGame { queuedAt?: number }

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

// Whether finished games are offered for the after-game panel at all (per device)
export const isOffered = (): boolean => read<boolean>(OFF_KEY, false) !== true
export function setOffered(on: boolean): void {
  write(OFF_KEY, !on)
}

// The queue without anything older than a day (entries from before dates were
// stored count as fresh once, and get a date from then on)
export function readQueue(now = Date.now()): ReviewGame[] {
  const stored = read<Queued[]>(QUEUE_KEY, [])
  const fresh = stored.filter(g => g.queuedAt === undefined || now - g.queuedAt < QUEUE_MAX_AGE_MS).map(g => ({ ...g, queuedAt: g.queuedAt ?? now }))
  if (fresh.length !== stored.length || stored.some(g => g.queuedAt === undefined)) write(QUEUE_KEY, fresh)
  return fresh
}

// Adds newly ended games, skipping ones already queued or already handled
export function enqueueFinished(games: ReviewGame[]): ReviewGame[] {
  const handled = new Set(read<string[]>(HANDLED_KEY, []))
  const queue = readQueue()
  const have = new Set(queue.map(g => g.id))
  const now = Date.now()
  const next = [...queue, ...games.filter(g => !handled.has(g.id) && !have.has(g.id)).map(g => ({ ...g, queuedAt: now }))].slice(-QUEUE_LIMIT)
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

// Dismisses everything waiting at once
export function markAllHandled(): ReviewGame[] {
  const handled = [...new Set([...read<string[]>(HANDLED_KEY, []), ...readQueue().map(g => g.id)])].slice(-HANDLED_LIMIT)
  write(HANDLED_KEY, handled)
  write(QUEUE_KEY, [])
  return []
}

// The ranking key the game's reaction counts towards
export const reviewKey = (g: Pick<ReviewGame, 'platform' | 'gameName' | 'gameType'>): string => playedKey(g)
