'use client'
import type { StartedGame } from '@/lib/startedGames/diff'
import { createSnapshotHook } from './snapshotHook'

// The games that started, noticed by the server on its refreshes (lib/startedGames)
const hook = createSnapshotHook<StartedGame, StartedGame>('/api/started-games', g => g)

export const useStartedGames = hook.useSnapshot
export const resetStartedGamesCache = hook.reset
