import type { Game, Platform } from '../types'
import { platformSnapshot } from '../platformSnapshot'

// The active games as last fetched from each platform (see platformSnapshot.ts).
// Refreshed on every dashboard fetch; a platform with no games left is saved as
// empty, one that failed that round keeps its earlier games.
const store = platformSnapshot<Game>('games:v1:snapshot')

export const saveActiveSnapshots = (byPlatform: Partial<Record<Platform, Game[]>>) => store.saveMany(byPlatform)

export interface ActiveSnapshot { games: (Omit<Game, 'lastMoveAt'> & { lastMoveAt: string })[]; fetchedAt: string | null }

export async function getActiveSnapshot(): Promise<ActiveSnapshot> {
  const { items, fetchedAt } = await store.get()
  return { games: items as unknown as ActiveSnapshot['games'], fetchedAt }
}
