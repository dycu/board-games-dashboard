import { kv } from '@vercel/kv'
import type { StartedGame } from './diff'

// The games that started, newest first, kept in one small value: written only
// when something starts, read when the History tab asks for it.
const KEY = 'startedgames:v1'
export const MAX_STARTED = 300

export async function getStartedGames(): Promise<StartedGame[]> {
  const stored = await kv.get<StartedGame[]>(KEY)
  return Array.isArray(stored) ? stored : []
}

// A game already listed is not listed twice (a refresh that missed it and found
// it again); the list stays newest first and within MAX_STARTED.
export function mergeStarted(existing: StartedGame[], fresh: StartedGame[]): StartedGame[] {
  const known = new Set(existing.map(g => g.id))
  const added = fresh.filter(g => !known.has(g.id))
  if (added.length === 0) return existing
  return [...added, ...existing]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_STARTED)
}

export async function recordStartedGames(fresh: StartedGame[]): Promise<void> {
  if (fresh.length === 0) return
  const existing = await getStartedGames()
  const merged = mergeStarted(existing, fresh)
  if (merged !== existing) await kv.set(KEY, merged)
}
