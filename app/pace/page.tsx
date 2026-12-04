'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import TopNav from '@/components/TopNav'
import { LoadChart, WeekChart, FinishTimelineChart, DailyMovesChart, formatHours, MIN_RELIABLE_N, type ActiveGameEta, type DailyMoveCount } from '@/components/pace/charts'
import { CapacityCard, BandTable, type CapacityTargets } from '@/components/pace/capacity'
import type { PaceStats } from '@/lib/pace/stats'
import type { CapacityBand, CapacitySuggestion } from '@/lib/pace/capacity'
import { todayKey } from '@/lib/moveCounts/track'
import { useActiveSnapshot, useActiveSnapshotWithTime } from '@/hooks/useActiveSnapshot'

interface PaceResponse {
  stats: PaceStats
  names: Record<string, string>
  activeEtas: ActiveGameEta[]
  capacity: {
    bands: CapacityBand[]
    suggestion: CapacitySuggestion
    targets: CapacityTargets
    maxGames: number | null
  }
  sync: {
    lastSyncAt: number | null
    trackingStartedAt: number
    indexComplete: boolean
    tables: number
    pendingHistory: number
  }
}

// Re-sync automatically on open when the last sync is older than this
const AUTO_SYNC_AFTER_S = 10 * 60
const MAX_SYNC_ROUNDS = 120
const ROUND_GAP_MS = 2000

function timeAgo(unix: number): string {
  const s = Date.now() / 1000 - unix
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

const MOVES_HISTORY_DAYS = 30

// Every platform's daily move total, same 5am-5am day the live "today"
// counter on the dashboard uses — history only has days that have already
// rolled over (lib/moveCounts/track.ts), so today's own bar is filled in
// live from the server's copy of the dashboard's games and will keep growing through the day.
function MovesPerDayChart() {
  const [history, setHistory] = useState<Record<string, number> | null>(null)
  const active = useActiveSnapshotWithTime()

  useEffect(() => {
    fetch('/api/move-count-history')
      .then(r => r.json())
      .then(json => setHistory(json.history ?? {}))
      .catch(() => setHistory({}))
  }, [])

  if (history === null || active === null) return null

  const todayCount = active.items.reduce((sum, g) => sum + (g.moveCountToday ?? 0), 0)
  const merged: Record<string, number> = { ...history, [todayKey()]: todayCount }
  const days: DailyMoveCount[] = Object.entries(merged)
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MOVES_HISTORY_DAYS)

  if (days.every(d => d.count === 0)) return null

  return (
    <Section title="Moves per day" note="Every platform, same day boundary as the live counter — today's bar is still live.">
      <DailyMovesChart days={days} />
    </Section>
  )
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 mb-4">
      <h2 className="text-sm font-medium text-[var(--text-primary)]">{title}</h2>
      {note && <p className="text-xs text-[var(--text-secondary)] mt-1 mb-3">{note}</p>}
      {children}
    </section>
  )
}

export default function PacePage() {
  const [data, setData] = useState<PaceResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [showTable, setShowTable] = useState(false)
  const [scope, setScope] = useState<'bga' | 'all'>('bga')
  const syncingRef = useRef(false)
  const games = useActiveSnapshot()

  const load = useCallback(async (): Promise<PaceResponse | null> => {
    try {
      const res = await fetch('/api/pace')
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`)
      setData(json)
      setError(null)
      return json
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load')
      return null
    }
  }, [])

  // Each sync call does ~15s of work; keep calling until the backfill is done.
  // Runs quietly — only a failure is worth showing.
  const sync = useCallback(async () => {
    if (syncingRef.current) return
    syncingRef.current = true
    setSyncing(true)
    setSyncError(null)
    try {
      for (let round = 0; round < MAX_SYNC_ROUNDS; round++) {
        const res = await fetch('/api/pace/sync', { method: 'POST' })
        const progress = await res.json()
        if (!res.ok) throw new Error(progress.error ?? `HTTP ${res.status}`)
        await load()
        if (progress.indexComplete && progress.pendingHistory === 0) break
        await new Promise(r => setTimeout(r, ROUND_GAP_MS)) // go easy on BGA between rounds
      }
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : 'Sync failed')
    } finally {
      syncingRef.current = false
      setSyncing(false)
    }
  }, [load])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the page's data on mount
    load().then(d => {
      const s = d?.sync
      if (!s || !s.lastSyncAt || !s.indexComplete || s.pendingHistory > 0
        || Date.now() / 1000 - s.lastSyncAt > AUTO_SYNC_AFTER_S) {
        sync()
      }
    })
  }, [load, sync])

  const savePrefs = async (body: { maxGames: number | null } | { capacityTargets: CapacityTargets }) => {
    setSaveError(null)
    try {
      const res = await fetch('/api/prefs', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`)
      return true
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Save failed')
      return false
    }
  }

  const saveLimit = async (maxGames: number | null) => {
    const saved = await savePrefs({ maxGames })
    if (saved) setData(d => d && { ...d, capacity: { ...d.capacity, maxGames } })
    return saved
  }

  // Which bands pass, and so the suggestion, depend on the targets — the
  // server works them out again
  const saveTargets = async (capacityTargets: CapacityTargets) => {
    const saved = await savePrefs({ capacityTargets })
    if (saved) await load()
    return saved
  }

  const stats = data?.stats
  const s = data?.sync
  // A game "due any time now" is already past its estimate — no slot date to show
  const withFutureEta = data?.activeEtas.filter(g => g.etaSeconds !== undefined && g.etaSeconds > 0) ?? []

  const navRight = (
    <>
      {s?.lastSyncAt && <span className="hidden sm:inline">synced {timeAgo(s.lastSyncAt)}</span>}
      <button
        onClick={sync}
        disabled={syncing}
        className="bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)] disabled:opacity-50 disabled:cursor-not-allowed px-2.5 py-1 rounded-md flex items-center gap-1"
      >
        <span className={syncing ? 'animate-spin inline-block' : ''}>↻</span>
        <span className="hidden sm:inline">Sync</span>
      </button>
    </>
  )

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopNav right={navRight} />
      <div className="flex-1 overflow-y-auto p-5 max-w-4xl mx-auto w-full">
        {error && !data && <p className="text-center py-12 text-red-500">Failed to load pace data: {error}</p>}
        {syncError && <p className="mb-3 text-xs text-red-600">Sync failed: {syncError}</p>}
        {saveError && <p className="mb-3 text-xs text-red-600">Couldn&apos;t save: {saveError}</p>}
        {!data && !error && <p className="text-center py-12 text-[var(--text-tertiary)]">Loading…</p>}

        {data && (
          <>
            <CapacityCard
              games={games}
              maxGames={data.capacity.maxGames}
              suggestion={data.capacity.suggestion}
              targets={data.capacity.targets}
              onSaveLimit={saveLimit}
              onSaveTargets={saveTargets}
            />

            {data.capacity.bands.length > 0 && (
              <Section
                title="How you kept up at each load"
                note="Games running on every platform, five at a time. Faded = too few turns or samples to judge. BGA only = how many waited on you counts BGA games alone, until other platforms have enough samples. Samples before Dec 2026 also counted a few lobbies still waiting to start, so older bands may read slightly high."
              >
                <BandTable bands={data.capacity.bands} suggestion={data.capacity.suggestion} />
              </Section>
            )}

            {withFutureEta.length > 0 && (
              <Section
                title="When slots free up"
                note="Each bar is that game's own pace since it started, projected forward. Dotted = time-based (no turn-count history for this game type). Fainter = fewer finished games to compare against — hover a bar for details."
              >
                <FinishTimelineChart games={withFutureEta} names={data.names} />
              </Section>
            )}

            <MovesPerDayChart />

            {stats && stats.firstTurnAt !== null && (
              <details className="mb-4">
                <summary className="cursor-pointer text-sm font-medium text-[var(--text-primary)] mb-3">Details</summary>

                <Section
                  title="Response time by number of games running"
                  note={scope === 'bga'
                    ? `How long you took to move on BGA, depending on how many async BGA games were running at the time. Dot = median, bar = middle half of turns. Faint = fewer than ${MIN_RELIABLE_N} turns.`
                    : `Same BGA turns, but counting your games on every platform. Other platforms are counted from dashboard refreshes${stats.allPlatformsSince ? ` since ${new Date(stats.allPlatformsSince * 1000).toLocaleDateString()}` : ''}, so only turns since then appear.`}
                >
                  <div className="flex gap-1.5 mb-3" role="group" aria-label="Count games on">
                    {([['bga', 'BGA games'], ['all', 'All platforms']] as const).map(([v, label]) => (
                      <button key={v} onClick={() => setScope(v)} aria-pressed={scope === v}
                        className={`text-xs px-3 py-1 rounded-full font-medium transition-colors ${scope === v
                          ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]'
                          : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {scope === 'all' && stats.byTotalLoad.length === 0 ? (
                    <p className="text-xs text-[var(--text-tertiary)] py-8 text-center">
                      Collecting — game counts from other platforms are recorded as you use the dashboard. Check back in a few days.
                    </p>
                  ) : (
                    <LoadChart
                      buckets={scope === 'bga' ? stats.byLoad : stats.byTotalLoad}
                      xLabel={scope === 'bga' ? 'BGA games running when the turn started' : 'Games running on all platforms when the turn started'}
                    />
                  )}
                  <button onClick={() => setShowTable(v => !v)} className="mt-2 text-xs text-[var(--accent)] hover:underline">
                    {showTable ? 'Hide table' : 'Show as table'}
                  </button>
                  {showTable && (
                    <table className="mt-2 w-full text-xs">
                      <thead>
                        <tr className="text-left text-[var(--text-secondary)] border-b border-[var(--border-default)]">
                          <th className="py-1 font-normal">Games running</th>
                          <th className="py-1 font-normal text-right">Turns</th>
                          <th className="py-1 font-normal text-right">Median</th>
                          <th className="py-1 font-normal text-right">Middle half</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(scope === 'bga' ? stats.byLoad : stats.byTotalLoad).map(b => (
                          <tr key={b.load} className={`border-b border-[var(--bg-muted)] ${b.n < MIN_RELIABLE_N ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'}`}>
                            <td className="py-1">{b.load}</td>
                            <td className="py-1 text-right">{b.n}</td>
                            <td className="py-1 text-right">{formatHours(b.median)}</td>
                            <td className="py-1 text-right">{formatHours(b.p25)}–{formatHours(b.p75)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </Section>

                <Section title="Week by week" note="Same weeks on each row, so you can see whether slower weeks line up with more games.">
                  <div className="flex flex-col gap-4">
                    <WeekChart weeks={stats.weekly} title="Async BGA games running (average)" value={w => w.avgLoad} format={v => v.toFixed(0)} />
                    <WeekChart weeks={stats.weekly} title="Median response time" value={w => w.medianHours} format={formatHours} />
                    <WeekChart weeks={stats.weekly} title="Turns you played per day (estimated where some games have no history)" value={w => w.turnsPerDay} format={v => v.toFixed(0)} />
                  </div>
                </Section>

                <p className="text-[11px] text-[var(--text-tertiary)]">
                  Based on move timestamps from BGA. Real-time games (finished within 4 hours) are left out.
                  BGA deletes a finished game&apos;s move log within hours, so only games read while still running have turns —
                  older finished games still count toward how many games were running, and turns per day is scaled up to cover them.
                </p>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  )
}
