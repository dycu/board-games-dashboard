'use client'
import { useCallback, useMemo } from 'react'
import { Platform } from '@/lib/types'
import { PlayedGame, playedKey } from '@/lib/backlog/played'
import { Tier, Band } from '@/lib/ranking/rating'
import { useRanking } from './useRanking'

export interface RankInfo {
  tier?: Tier
  score: number
  rank: number
  band?: Band
}

// A game's tier and score from my own ranking, looked up by platform and title —
// for pages that list games and want to show where each stands. `played` is the set
// being ranked (see playedFrom in usePlayedGames).
export function useRankLookup(played: PlayedGame[], enabled = true) {
  const keys = useMemo(() => played.map(playedKey), [played])
  const ranking = useRanking(keys, enabled)
  const lookup = useCallback((g: { platform: Platform; gameName: string; gameType?: string }): RankInfo | undefined => {
    const r = ranking.byKey.get(playedKey(g))
    return r ? { tier: r.tier, score: r.score, rank: r.rank, band: r.band } : undefined
  }, [ranking.byKey])
  return { lookup, ready: !!ranking.state, tiers: ranking.tiers }
}
