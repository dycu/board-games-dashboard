'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BacklogItem } from '@/lib/backlog/list'
import { WildcardMode, pickWildcard, seededRng, wildcardDue, wildcardModeForDay } from '@/lib/backlog/wildcard'
import { useFinishedSnapshot } from '@/hooks/useFinishedSnapshot'
import { aggregatePlayed } from '@/lib/backlog/played'
import { useRankLookup } from '@/hooks/useRankLookup'
import { fetchNudgeState, pushNudge } from '@/lib/nudgeState'

const DISMISS_KEY = 'wildcard-dismissed'
// The database has a monthly budget, and finding out whether a wildcard is due
// takes the ranking and the history. So it is looked at once in a while, not on
// every visit to the dashboard: when it was last checked and not due, nothing is
// fetched until CHECK_EVERY_MS has passed. (A suggestion that is due keeps showing.)
const CHECK_KEY = 'wildcard-checked'
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const today = () => new Date().toISOString().slice(0, 10)

function readSkipCheck(now = Date.now()): boolean {
  try {
    const c = JSON.parse(localStorage.getItem(CHECK_KEY) ?? 'null') as { at: number; due: boolean } | null
    return !!c && !c.due && now - c.at < CHECK_EVERY_MS
  } catch { return false }
}
function writeCheck(due: boolean) {
  try { localStorage.setItem(CHECK_KEY, JSON.stringify({ at: Date.now(), due })) } catch { /* storage unavailable */ }
}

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
  const [skipCheck] = useState(() => readSkipCheck())
  const enabled = !dismissed && !skipCheck && candidates.length >= 2
  const snapshot = useFinishedSnapshot(enabled)
  const finished = useMemo(() => snapshot ?? [], [snapshot])
  const played = useMemo(() => aggregatePlayed([], finished).filter(g => g.plays > 0), [finished])
  const { lookup, ready } = useRankLookup(played, enabled)

  const dismiss = useCallback(() => {
    setDismissed(true)
    try { localStorage.setItem(DISMISS_KEY, today()) } catch { /* storage unavailable */ }
    pushNudge({ action: 'wildcard', day: today() }) // so the other devices leave it alone today too
  }, [])

  // Dismissed today on another device? Asked once the check has run (so it costs one small read
  // each time the ranking is looked at, not on every visit).
  useEffect(() => {
    if (!enabled || !ready) return
    let cancelled = false
    fetchNudgeState().then(s => {
      if (cancelled || s?.wildcardDismissed !== today()) return
      try { localStorage.setItem(DISMISS_KEY, today()) } catch { /* storage unavailable */ }
      setDismissed(true)
    })
    return () => { cancelled = true }
  }, [enabled, ready])

  const ids = candidates.map(c => c.id).join('|')
  return useMemo(() => {
    const none = { item: null, mode: null, dismiss }
    if (dismissed || !ready || candidates.length < 2) return none
    const recent = [...finished].sort((a, b) => b.completedAt.getTime() - a.completedAt.getTime())
    const due = wildcardDue(recent.map(g => lookup(g)?.tier))
    if (snapshot) writeCheck(due) // answered: don't ask again for a few hours unless it is due
    if (!due) return none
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
  }, [dismissed, ready, finished, snapshot, lookup, played, ids, exclude, dismiss])
}
