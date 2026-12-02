'use client'
import { useMemo } from 'react'
import { useFinishedGamesData } from '@/hooks/useFinishedGamesData'
import { useBgaPlayTotals, totalsOf } from '@/hooks/useBgaPlayTotals'
import { readCache } from '@/hooks/useGamesData'
import { aggregatePlayed, PlayedGame } from '@/lib/backlog/played'

// Games I've actually finished at least once (what gets ranked), one entry per
// platform + game. Backlog-only titles and ones only running now are left out.
export function usePlayedGames(): { games: PlayedGame[]; loading: boolean } {
  const finished = useFinishedGamesData()
  const bgaTotals = useBgaPlayTotals()
  const games = useMemo(() => {
    const active = readCache()?.data.games ?? []
    return aggregatePlayed(active, finished.data?.games ?? [], totalsOf(bgaTotals)).filter(g => g.plays > 0)
  }, [finished.data, bgaTotals])
  return { games, loading: !finished.data && finished.isLoading }
}
