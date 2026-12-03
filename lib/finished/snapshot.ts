import type { FinishedGame, Platform } from '../types'
import { platformSnapshot } from '../platformSnapshot'

// The finished games as last fetched from each platform (see platformSnapshot.ts).
// Refreshed each time the full history is fetched (Overview, Players, ...).
const store = platformSnapshot<FinishedGame>('finished:v1:snapshot')

export const saveSnapshots = (byPlatform: Partial<Record<Platform, FinishedGame[]>>) => store.saveMany(byPlatform)

export interface Snapshot { games: (Omit<FinishedGame, 'completedAt'> & { completedAt: string })[]; fetchedAt: string | null }

export async function getSnapshot(): Promise<Snapshot> {
  const { items, fetchedAt } = await store.get()
  return { games: items as unknown as Snapshot['games'], fetchedAt }
}
