'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { UserPrefs } from '@/lib/types'
import { presetRange, PeriodPreset } from '@/lib/summary'

export const dateInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// The History page's time window (preset or custom dates). Lives in a hook so
// the picker can sit at the top of the page while everything it governs — the
// summary card and the finished-games list — reads the same {from, to}.
export function usePeriod(prefs: UserPrefs, onPrefsChange?: (p: UserPrefs) => void) {
  const [preset, setPreset] = useState<PeriodPreset>('7d')
  const [now] = useState(() => new Date())
  const [customFrom, setCustomFrom] = useState(() => dateInput(new Date(now.getTime() - 14 * 86_400_000)))
  const [customTo, setCustomTo] = useState(() => dateInput(now))

  // prefs arrives asynchronously (localStorage, then the server) — adopt the
  // saved timeframe once, the first time it's defined, so it doesn't fight a
  // later click. Saved to prefs (local + server) the same way other choices
  // across the app are — otherwise it'd only ever live here and reset to 7d
  // on the next visit.
  const hydrated = useRef(false)
  useEffect(() => {
    if (hydrated.current || prefs.summaryPeriod === undefined) return
    hydrated.current = true
    setPreset(prefs.summaryPeriod)
    if (prefs.summaryPeriod === 'custom') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time adoption of the async-loaded saved prefs value
      if (prefs.summaryCustomFrom) setCustomFrom(prefs.summaryCustomFrom)
      if (prefs.summaryCustomTo) setCustomTo(prefs.summaryCustomTo)
    }
  }, [prefs.summaryPeriod, prefs.summaryCustomFrom, prefs.summaryCustomTo])

  const savePeriod = (partial: Partial<Pick<UserPrefs, 'summaryPeriod' | 'summaryCustomFrom' | 'summaryCustomTo'>>) => {
    if (!onPrefsChange) return
    onPrefsChange({ ...prefs, ...partial })
    fetch('/api/prefs', { method: 'POST', body: JSON.stringify(partial), headers: { 'Content-Type': 'application/json' } }).catch(() => {})
  }
  const choosePreset = (key: PeriodPreset) => {
    setPreset(key)
    savePeriod({ summaryPeriod: key })
  }
  const chooseCustomFrom = (value: string) => {
    setCustomFrom(value)
    savePeriod({ summaryCustomFrom: value })
  }
  const chooseCustomTo = (value: string) => {
    setCustomTo(value)
    savePeriod({ summaryCustomTo: value })
  }

  const { from, to } = useMemo(() => {
    if (preset !== 'custom') return presetRange(preset, now)
    const f = new Date(`${customFrom}T00:00:00`)
    const t = new Date(`${customTo}T23:59:59`)
    return { from: f, to: t > now ? now : t }
  }, [preset, customFrom, customTo, now])

  return { preset, customFrom, customTo, now, from, to, choosePreset, chooseCustomFrom, chooseCustomTo }
}

export type PeriodState = ReturnType<typeof usePeriod>
