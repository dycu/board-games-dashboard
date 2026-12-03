'use client'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { usePathname } from 'next/navigation'
import { reportNotice } from '@/lib/notify'
import { RankingAttention, attentionMessage, shouldNotify, NudgeMemory } from '@/lib/ranking/attention'

interface Value {
  attention: RankingAttention | null
  reload: () => Promise<void>
}

// No provider (component tests rendering a page or the nav alone): nothing to show
const NONE: Value = { attention: null, reload: async () => {} }
const Ctx = createContext<Value>(NONE)

const MEMORY_KEY = 'rank-nudge'

function readMemory(): NudgeMemory | null {
  try { return JSON.parse(localStorage.getItem(MEMORY_KEY) ?? 'null') } catch { return null }
}
function writeMemory(m: NudgeMemory) {
  try { localStorage.setItem(MEMORY_KEY, JSON.stringify(m)) } catch { /* the reminder just repeats */ }
}

// One /api/ranking read for every page: the Rank tab shows a dot while games
// wait to be re-placed or a tier is thinly covered, and a notice says so (when a
// nudge is new, or at most every 12 hours otherwise). Not on the Rank page
// itself, where the duels are right there.
export function RankingAttentionProvider({ children }: { children: React.ReactNode }) {
  const [attention, setAttention] = useState<RankingAttention | null>(null)
  const path = usePathname()

  // The server works the summary out (see /api/ranking?only=attention), so a page load
  // costs a few numbers, not the whole ranking. `reload` is for after something was saved.
  const load = useCallback(async (fresh = false) => {
    try {
      const res = await fetch(`/api/ranking?only=attention${fresh ? '&fresh=1' : ''}`)
      if (!res.ok) return
      const json = await res.json() as RankingAttention
      setAttention({ recheck: json.recheck ?? [], thin: json.thin ?? [], total: json.total ?? 0 })
    } catch { /* the nav just shows no dot */ }
  }, [])

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the ranking on mount, same as the other providers
  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!attention || path === '/rank') return
    const message = attentionMessage(attention)
    if (!message || !shouldNotify(attention, readMemory(), Date.now())) return
    writeMemory({ at: Date.now(), recheck: attention.recheck })
    reportNotice('info', message, [{ label: 'Do a few duels', url: '/rank' }])
  }, [attention, path])

  const value = useMemo(() => ({ attention, reload: () => load(true) }), [attention, load])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useRankingAttention = (): Value => useContext(Ctx)
