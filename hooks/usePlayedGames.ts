'use client'
import { useMemo } from 'react'
import { useFinishedGamesData } from '@/hooks/useFinishedGamesData'
import { useBgaPlayTotals, totalsOf } from '@/hooks/useBgaPlayTotals'
import { aggregatePlayed, PlayedGame } from '@/lib/backlog/played'
import { FinishedGame } from '@/lib/types'
import type { BgaPlayTotals } from '@/hooks/useBgaPlayTotals'

// The games I've actually finished at least once (what gets ranked), one entry per
// platform + game, from finished games and BGA totals a page already loaded — so a
// page that has them doesn't fetch them again just to rank by them. Backlog-only
// titles and ones only running now are left out — so the games running now don't
// matter here, and the result is the same on every device (finished games and BGA's
// own totals both come from the server).
export function playedFrom(finishedGames: FinishedGame[] | undefined, bgaTotals: BgaPlayTotals): PlayedGame[] {
  return aggregatePlayed([], finishedGames ?? [], totalsOf(bgaTotals)).filter(g => g.plays > 0)
}

// The same, loading what it needs itself
export function usePlayedGames(): { games: PlayedGame[]; loading: boolean } {
  const finished = useFinishedGamesData()
  const bgaTotals = useBgaPlayTotals()
  const games = useMemo(() => playedFrom(finished.data?.games, bgaTotals), [finished.data, bgaTotals])
  return { games, loading: !finished.data && finished.isLoading }
}
