'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import TopNav from '@/components/TopNav'
import { LoadChart, WeekChart, FinishTimelineChart, DailyMovesChart, formatHours, MIN_RELIABLE_N, type ActiveGameEta, type DailyMoveCount } from '@/components/pace/charts'
import type { PaceStats } from '@/lib/pace/stats'
import { todayKey } from '@/lib/moveCounts/track'
import { readCache } from '@/hooks/useGamesData'
import { Platform, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'

interface TrackerHealth {
  tracked: number
  finishedWithSample: number
}

interface PaceResponse {
  stats: PaceStats
  names: Record<string, string>
  activeEtas: ActiveGameEta[]
  health: {
    bga: TrackerHealth
    rally: TrackerHealth
    eighteenxx: TrackerHealth
    hansa: null // no stored tracker — recomputed live from the public API every request
    // Self-timed (lib/firstSeenPace) — see ActiveGameEta.selfTimed
    obg: TrackerHealth
    yucata: TrackerHealth
    boardgamers: TrackerHealth
    choochoo: TrackerHealth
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

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
      <div className="text-xs text-[var(--text-secondary)]">{label}</div>
      <div className="text-2xl font-semibold text-[var(--text-primary)] mt-0.5">{value}</div>
      {sub && <div className="text-[11px] text-[var(--text-tertiary)] mt-0.5">{sub}</div>}
    </div>
  )
}

// Every platform's current state, not just BGA's — reads the same cache the
// dashboard itself populates on load instead of fetching live (this page
// shouldn't need its own round of logins to every site just to show counts
// already sitting in localStorage from the last time the dashboard was open).
function PlatformOverview() {
  const [cache, setCache] = useState<ReturnType<typeof readCache> | undefined>(undefined)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after hydration
    setCache(readCache())
  }, [])

  if (cache === undefined) return null // avoid a flash of "no data" before hydration reads it

  if (!cache) {
    return (
      <Section title="Across every platform">
        <p className="text-xs text-[var(--text-tertiary)]">No cached data yet — open the dashboard once, then come back.</p>
      </Section>
    )
  }

  const { games } = cache.data
  const byPlatform = new Map<Platform, { total: number; myTurn: number }>()
  for (const g of games) {
    const e = byPlatform.get(g.platform) ?? { total: 0, myTurn: 0 }
    e.total++
    if (g.myTurn) e.myTurn++
    byPlatform.set(g.platform, e)
  }
  const rows = [...byPlatform.entries()].sort(([, a], [, b]) => b.total - a.total)

  return (
    <Section title="Across every platform" note={`From your last dashboard load, ${timeAgo(Math.floor(new Date(cache.cachedAt).getTime() / 1000))}.`}>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <Tile label="Games running" value={String(games.length)} />
        <Tile label="Waiting on you" value={String(games.filter(g => g.myTurn).length)} />
      </div>
      {rows.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {rows.map(([platform, { total, myTurn }]) => (
            <li key={platform} title={PLATFORM_LABELS[platform]}
              className={`text-xs px-2.5 py-1 rounded-md ${BADGE_COLORS[platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
              <span className="font-bold uppercase tracking-wide">{PLATFORM_SHORT_LABELS[platform]}</span>
              {' '}{total}{myTurn > 0 && <span className="font-semibold"> · {myTurn} on you</span>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

const MOVES_HISTORY_DAYS = 30

// Every platform's daily move total, same 5am-5am day the live "today"
// counter on the dashboard uses — history only has days that have already
// rolled over (lib/moveCounts/track.ts), so today's own bar is filled in
// live from the dashboard's own cache and will keep growing through the day.
function MovesPerDayChart() {
  const [history, setHistory] = useState<Record<string, number> | null>(null)
  const [cache, setCache] = useState<ReturnType<typeof readCache> | undefined>(undefined)

  useEffect(() => {
    fetch('/api/move-count-history')
      .then(r => r.json())
      .then(json => setHistory(json.history ?? {}))
      .catch(() => setHistory({}))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after hydration
    setCache(readCache())
  }, [])

  if (history === null || cache === undefined) return null

  const todayCount = cache ? cache.data.games.reduce((sum, g) => sum + (g.moveCountToday ?? 0), 0) : 0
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
  const [showTable, setShowTable] = useState(false)
  const [scope, setScope] = useState<'bga' | 'all'>('bga')
  const syncingRef = useRef(false)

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

  // Each sync call does ~15s of work; keep calling until the backfill is done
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

  const stats = data?.stats
  const s = data?.sync
  const backfilling = s ? (!s.indexComplete || s.pendingHistory > 0) : false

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
        {!data && !error && <p className="text-center py-12 text-[var(--text-tertiary)]">Loading…</p>}

        {data && (
          <>
            <PlatformOverview />
            <MovesPerDayChart />

            {data.activeEtas.length > 0 && (
              <Section
                title="When your active games are projected to finish"
                note="Every platform with enough history to estimate a pace — not just BGA. Each bar is that game's own pace since it started, projected forward. Dotted = time-based (no turn-count history for this game type). Fainter = fewer finished games to compare against — hover a bar for details."
              >
                <FinishTimelineChart games={data.activeEtas} names={data.names} />
              </Section>
            )}

            {s && backfilling && (
              <p className="mb-4 text-xs text-[var(--text-secondary)]">
                Reading your BGA move history{syncing ? '' : ' (paused — press Sync to continue)'}:{' '}
                {s.tables} tables found{s.indexComplete ? '' : ' so far'}, {s.pendingHistory} still to read.
              </p>
            )}

            {stats && stats.firstTurnAt === null && !backfilling && (
              <p className="mb-4 text-xs text-[var(--text-tertiary)]">
                No BGA turns tracked yet, so the BGA-only pace detail below is empty — Tracker health further down still covers every platform.
              </p>
            )}

            {stats && stats.firstTurnAt !== null && (
              <>
                <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-1">BGA pace detail</h2>
                <p className="text-xs text-[var(--text-secondary)] mb-3">
                  BGA is the only platform with full turn-by-turn move history, so this section down to Tracker health is BGA-specific — other platforms don&apos;t expose enough data for the same depth.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                  <Tile label="BGA games running" value={String(stats.running)}
                    sub={stats.rule ? `rule of thumb: ~${stats.rule.suggestedGames}` : undefined} />
                  <Tile label="BGA waiting on you" value={String(stats.waiting.length)}
                    sub={stats.waiting[0] ? `oldest ${timeAgo(stats.waiting[0].since)}` : 'none'} />
                  <Tile label={`Median response · ${stats.recent.days}d`} value={formatHours(stats.recent.medianHours)}
                    sub={`slowest 10%: over ${formatHours(stats.recent.p90Hours)}`} />
                  <Tile label={`Turns per day · ${stats.recent.days}d`} value={stats.recent.turnsPerDay === null ? '–' : String(stats.recent.turnsPerDay)}
                    sub={stats.recent.coverage < 1 ? `estimated · history for ${Math.round(stats.recent.coverage * 100)}% of game time` : `${stats.recent.turns} turns`} />
                </div>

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
                      knee={scope === 'bga' ? stats.knee : stats.kneeTotal}
                      xLabel={scope === 'bga' ? 'BGA games running when the turn started' : 'Games running on all platforms when the turn started'}
                    />
                  )}
                  {!(scope === 'all' && stats.byTotalLoad.length === 0) && <p className="text-xs text-[var(--text-secondary)] mt-2">
                    {scope === 'all'
                      ? (stats.kneeTotal !== null
                        ? <>Counting every platform, your BGA pace slips from about <strong className="text-[var(--text-primary)]">{stats.kneeTotal} games in total</strong>.</>
                        : `Not enough turns yet to find a slow-down point across all platforms (${stats.byTotalLoad.reduce((a, b) => a + b.n, 0)} turns so far).`)
                      : stats.knee !== null
                        ? <>Your median response is clearly slower from about <strong className="text-[var(--text-primary)]">{stats.knee} BGA games</strong> (1.5× your light-load pace){stats.otherNow ? <>, alongside your games elsewhere (currently {stats.otherNow})</> : null}.</>
                        : 'No clear slow-down point yet — your pace holds across the loads seen so far, or there isn\'t enough data.'}
                    {scope === 'bga' && stats.rule && (
                      <> Rule of thumb: each game hands you {stats.rule.turnsPerGameDay} turns/day and your best week averaged {stats.rule.bestTurnsPerDay} turns/day, so about <strong className="text-[var(--text-primary)]">{stats.rule.suggestedGames} games</strong> keeps you at ~75% capacity.</>
                    )}
                  </p>}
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

                {stats.waiting.length > 0 && (
                  <Section title="Waiting on you (BGA)" note="As of the last sync.">
                    <ul className="text-sm divide-y divide-[var(--bg-muted)]">
                      {stats.waiting.map(w => (
                        <li key={w.id} className="flex justify-between py-1.5">
                          <span className="text-[var(--text-primary)]">{data.names[w.game] ?? w.game}</span>
                          <span className="text-[var(--text-secondary)]">{timeAgo(w.since)}</span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}

                <p className="text-[11px] text-[var(--text-tertiary)] mb-6">
                  Based on move timestamps from BGA. Real-time games (finished within 4 hours) are left out.
                  BGA deletes a finished game&apos;s move log within hours, so only games read while still running have turns —
                  older finished games still count toward how many games were running, and turns per day is scaled up to cover them.
                </p>
              </>
            )}

            <Section title="Tracker health" note="How much history each platform's progress-bar tracker actually has to work with — so a missing bar reads as 'not enough data yet' rather than a mystery.">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--text-secondary)] border-b border-[var(--border-default)]">
                    <th className="py-1 font-normal">Platform</th>
                    <th className="py-1 font-normal text-right">Tracked</th>
                    <th className="py-1 font-normal text-right">Finished w/ a sample</th>
                  </tr>
                </thead>
                <tbody>
                  {([
                    ['BGA', data.health.bga],
                    ['Rally the Troops', data.health.rally],
                    ['18xx.games', data.health.eighteenxx],
                  ] as const).map(([label, h]) => (
                    <tr key={label} className="border-b border-[var(--bg-muted)] text-[var(--text-primary)]">
                      <td className="py-1">{label}</td>
                      <td className="py-1 text-right">{h.tracked}</td>
                      <td className="py-1 text-right">{h.finishedWithSample}</td>
                    </tr>
                  ))}
                  <tr className="text-[var(--text-tertiary)]">
                    <td className="py-1">Hansa Teutonica</td>
                    <td className="py-1 text-right" colSpan={2}>no tracker — read live from the public API each time</td>
                  </tr>
                  {([
                    ['OBG', data.health.obg],
                    ['Yucata', data.health.yucata],
                    ['Boardgamers.space', data.health.boardgamers],
                    ['choochoo.games', data.health.choochoo],
                  ] as const).map(([label, h]) => (
                    <tr key={label} className="border-b border-[var(--bg-muted)] text-amber-700">
                      <td className="py-1">{label} <span className="text-amber-500">⚠ self-timed</span></td>
                      <td className="py-1 text-right">{h.tracked}</td>
                      <td className="py-1 text-right">{h.finishedWithSample}</td>
                    </tr>
                  ))}
                  <tr className="text-[var(--text-tertiary)]">
                    <td className="py-1">Boardtogether.games</td>
                    <td className="py-1 text-right" colSpan={2}>not tracked yet</td>
                  </tr>
                  <tr className="text-[var(--text-tertiary)]">
                    <td className="py-1">TableTapas</td>
                    <td className="py-1 text-right" colSpan={2}>not tracked yet</td>
                  </tr>
                  <tr className="text-[var(--text-tertiary)]">
                    <td className="py-1">The Old King&apos;s Crown</td>
                    <td className="py-1 text-right" colSpan={2}>not tracked yet</td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-amber-700">
                ⚠ Self-timed platforms never report a game&apos;s real start time — the clock starts the first time our own tracker sees the game, so early estimates run inflated until enough full games have been watched start to finish.
              </p>
            </Section>
          </>
        )}
      </div>
    </div>
  )
}
