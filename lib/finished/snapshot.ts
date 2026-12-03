import { kv } from '@vercel/kv'
import type { FinishedGame, Platform } from '../types'

// The finished games as last fetched from each platform, kept on the server so
// every device sees the same history. A live fetch of every platform takes up to
// ~18 s, which is too slow for a popup; this is the cheap copy for such places
// (Invite again, hover cards, ...). It is refreshed each time the full history
// is fetched (Overview, Players, ...), one platform at a time: a platform that
// failed that round keeps what it had.
const KEY = 'finished:v1:snapshot'

interface Stored { games: FinishedGame[]; at: string }

export async function savePlatformSnapshot(platform: Platform, games: FinishedGame[]): Promise<void> {
  await kv.hset(KEY, { [platform]: { games, at: new Date().toISOString() } satisfies Stored })
}

export interface Snapshot { games: (Omit<FinishedGame, 'completedAt'> & { completedAt: string })[]; fetchedAt: string | null }

export async function getSnapshot(): Promise<Snapshot> {
  const all = (await kv.hgetall<Record<string, Stored>>(KEY)) ?? {}
  const parts = Object.values(all)
  const games = parts.flatMap(p => p.games as unknown as Snapshot['games'])
  const fetchedAt = parts.map(p => p.at).sort().pop() ?? null
  return { games, fetchedAt }
}
