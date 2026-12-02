'use client'
import { useMemo } from 'react'
import { useFinishedGamesData } from '@/hooks/useFinishedGamesData'
import { useBgaPlayTotals, totalsOf } from '@/hooks/useBgaPlayTotals'
import { readCache } from '@/hooks/useGamesData'
import { aggregatePlayed, PlayedGame } from '@/lib/backlog/played'
import { FinishedGame } from '@/lib/types'
import type { BgaPlayTotals } from '@/hooks/useBgaPlayTotals'

// The games I've actually finished at least once (what gets ranked), one entry per
// platform + game, from finished games and BGA totals a page already loaded — so a
// page that has them doesn't fetch them again just to rank by them. Backlog-only
// titles and ones only running now are left out.
export function playedFrom(finishedGames: FinishedGame[] | undefined, bgaTotals: BgaPlayTotals): PlayedGame[] {
  const active = readCache()?.data.games ?? []
  return aggregatePlayed(active, finishedGames ?? [], totalsOf(bgaTotals)).filter(g => g.plays > 0)
}

// The same, loading what it needs itself
export function usePlayedGames(): { games: PlayedGame[]; loading: boolean } {
  const finished = useFinishedGamesData()
  const bgaTotals = useBgaPlayTotals()
  const games = useMemo(() => {
    const active = readCache()?.data.games ?? []
    return aggregatePlayed(active, finished.data?.games ?? [], totalsOf(bgaTotals)).filter(g => g.plays > 0)
  }, [finished.data, bgaTotals])
  return { games, loading: !finished.data && finished.isLoading }
}
