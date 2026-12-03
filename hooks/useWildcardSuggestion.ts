'use client'
import { useCallback, useMemo, useState } from 'react'
import { BacklogItem } from '@/lib/backlog/list'
import { WildcardMode, pickWildcard, seededRng, wildcardDue, wildcardModeForDay } from '@/lib/backlog/wildcard'
import { useFinishedSnapshot } from '@/hooks/useFinishedSnapshot'
import { aggregatePlayed } from '@/lib/backlog/played'
import { useRankLookup } from '@/hooks/useRankLookup'

const DISMISS_KEY = 'wildcard-dismissed'
const today = () => new Date().toISOString().slice(0, 10)

function readDismissed(): boolean {
  try { return localStorage.getItem(DISMISS_KEY) === today() } catch { return false }
}

// Now and then — when the latest finished games were nearly all top-tier —
// a game from the Play list picked in a way that isn't "best first". Uses only
// the server's copy of the finished games (the same on every device) plus my ranking. `candidates`
// are the Play-list games that could be started right now; `exclude` is a
// game already suggested another way.
export function useWildcardSuggestion(candidates: BacklogItem[], exclude?: string): {
  item: BacklogItem | null
  mode: WildcardMode | null
  dismiss: () => void
} {
  const [dismissed, setDismissed] = useState(readDismissed)
  const snapshot = useFinishedSnapshot()
  const finished = useMemo(() => snapshot ?? [], [snapshot])
  const played = useMemo(() => aggregatePlayed([], finished).filter(g => g.plays > 0), [finished])
  const { lookup, ready } = useRankLookup(played)

  const dismiss = useCallback(() => {
    setDismissed(true)
    try { localStorage.setItem(DISMISS_KEY, today()) } catch { /* storage unavailable */ }
  }, [])

  const ids = candidates.map(c => c.id).join('|')
  return useMemo(() => {
    const none = { item: null, mode: null, dismiss }
    if (dismissed || !ready || candidates.length < 2) return none
    const recent = [...finished].sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())
    if (!wildcardDue(recent.map(g => lookup(g)?.tier))) return none
    const day = today()
    const mode = wildcardModeForDay(day)
    const item = pickWildcard(mode, {
      items: candidates.filter(c => c.id !== exclude),
      scoreOf: i => lookup(i)?.score,
      played,
      rng: seededRng(`${day}:${ids}`),
    })
    return item ? { item, mode, dismiss } : none
    // candidates is covered by ids; lookup changes when the ranking loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dismissed, ready, finished, lookup, played, ids, exclude, dismiss])
}
