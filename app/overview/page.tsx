'use client'
import { useMemo, useState } from 'react'
import { FinishedGame, Platform, PLATFORM_LABELS } from '@/lib/types'
import { useFinishedGamesData } from '@/hooks/useFinishedGamesData'
import { usePrefs } from '@/hooks/usePrefs'
import FinishedGameCard from '@/components/FinishedGameCard'
import FetchProgress from '@/components/FetchProgress'
import NotificationTray from '@/components/NotificationTray'
import NoticeToasts from '@/components/NoticeToasts'
import TopNav from '@/components/TopNav'
import BacklogListChips from '@/components/BacklogListChips'
import PlatformFilterChips from '@/components/PlatformFilterChips'
import TagFilterChips from '@/components/TagFilterChips'
import { useGameTagsContext } from '@/components/GameTagsProvider'
import { gameTagsOf, allGameTags } from '@/lib/gameTags/match'
import { useBacklog } from '@/hooks/useBacklog'
import { useReactions } from '@/hooks/useReactions'
import { useBgaPlayTotals, totalsOf } from '@/hooks/useBgaPlayTotals'
import { aggregatePlayed, playedKey, playedNote } from '@/lib/backlog/played'
import { useActiveSnapshot } from '@/hooks/useActiveSnapshot'
import GameLink, { playedGameUrl, SMALL_BUTTON } from '@/components/GameLink'
import InviteAgainButton from '@/components/InviteAgainButton'
import AfterGamePanel from '@/components/AfterGamePanel'
import { ReviewGame } from '@/lib/afterGame'
import PeriodSummary from '@/components/PeriodSummary'
import PeriodPicker from '@/components/PeriodPicker'
import Pagination, { usePagination } from '@/components/Pagination'
import { usePeriod } from '@/hooks/usePeriod'
import { useAchievements } from '@/hooks/useAchievements'
import { useAchievementUnlocks } from '@/hooks/useAchievementUnlocks'
import AchievementUnlockedBanner from '@/components/AchievementUnlockedBanner'
import RecentlyStarted from '@/components/RecentlyStarted'
import { startedRows, startedInView } from '@/lib/startedGames/view'
import { useStartedGames } from '@/hooks/useStartedGames'
import { useTableLabels } from '@/hooks/useTableLabels'

const PAGE_SIZE = 20

function toReviewGame(g: FinishedGame): ReviewGame {
  return {
    id: g.id, platform: g.platform, gameName: g.gameName, gameUrl: g.gameUrl,
    ...(g.gameType && { gameType: g.gameType }),
    players: (g.opponents ?? []).map(o => o.name),
  }
}

const REACTION_SIGN: Record<string, string> = { '=': '=', '-': '−', '+': '+', '++': '++' }

export default function OverviewPage() {
  const { data, isLoading, lastError, platformStatuses, refresh } = useFinishedGamesData()
  const { prefs, updatePrefs } = usePrefs()
  const backlog = useBacklog()
  const [rating, setRating] = useState<ReviewGame | null>(null)
  const { reactions, reload: reloadReactions } = useReactions()
  const bgaTotals = useBgaPlayTotals()
  const [search, setSearch] = useState('')
  // Catches a goal crossed between visits here and the Achievements page —
  // whichever one you happen to open first sees it.
  const { achievements, markAchieved } = useAchievements()
  const { celebrating, dismiss } = useAchievementUnlocks(achievements, data?.games, markAchieved)

  // One period for the whole page: its picker sits at the top and the summary
  // card and the finished-games list both read it.
  const period = usePeriod(prefs, updatePrefs)

  // Same fixed order as the Active tab's chips
  // — and every platform always gets a chip (count 0 included), so a site
  // with no finished games yet is still there to filter on
  const availablePlatforms = data ? (Object.keys(PLATFORM_LABELS) as Platform[]) : []

  // Same "empty = all, null = none" convention prefs.filter.platforms uses on
  // the Active tab, kept in its own field since History filters a different
  // list (finished games, not active ones).
  const platformFilter = prefs.historyPlatformFilter === undefined ? [] : prefs.historyPlatformFilter
  const selectedPlatforms = platformFilter === null ? [] : platformFilter.length === 0 ? availablePlatforms : platformFilter

  const byPlatform = data
    ? (platformFilter === null ? [] : platformFilter.length === 0 ? data.games : data.games.filter(g => platformFilter.includes(g.platform)))
    : []

  // Matches the backlog's own "is this title in my Favorite or GM list"
  // check elsewhere on this page (the BacklogListChips below) — one toggle
  // for both, since what someone wants here is "games I actually care
  // about", not a choice between the two lists.
  const backlogFilter = prefs.historyBacklogFilter ?? false
  const isFavoriteOrGm = (g: { platform: Platform; gameType?: string; gameName: string }) =>
    backlog.listsFor(g.platform, g.gameType || g.gameName).some(l => l === 'favorite' || l === 'gm')
  const gameTags = useGameTagsContext()
  const allTags = useMemo(() => allGameTags(gameTags.byPlatform), [gameTags.byPlatform])
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const hasTag = (g: { platform: Platform; gameType?: string; gameName: string }) =>
    gameTagsOf(gameTags.byPlatform, g.platform, g.gameType || g.gameName).includes(tagFilter!)
  const filtered = (backlogFilter ? byPlatform.filter(isFavoriteOrGm) : byPlatform).filter(g => !tagFilter || hasTag(g))

  // The list below the summary additionally narrows to the same period
  // the summary card is showing, and to a text search — neither affects
  // the summary itself (always the full `filtered` list for its own
  // period, independent of what's typed in the search box here).
  const q = search.trim().toLowerCase()
  const listFiltered = filtered
    .filter(g => g.completedAt >= period.from && g.completedAt <= period.to)
    .filter(g => !q || (g.gameType || g.gameName).toLowerCase().includes(q))

  // The same per-game details as Backlog's "From your games", running games included
  const activeGames = useActiveSnapshot() // running now, from the server: the same on every device
  const startedGames = useStartedGames()
  const { labels: tableLabels, saveLabel: saveTableLabel } = useTableLabels()
  const playedByKey = useMemo(
    () => new Map(data
      ? aggregatePlayed(activeGames ?? [], data.games, totalsOf(bgaTotals)).map(p => [playedKey(p), p])
      : []),
    [data, activeGames, bgaTotals],
  )

  // The right column is either the finished games or the games that started in the
  // same period; both follow the same filters and search. The choice is saved; until
  // one is made, a one-day period opens the started games (what happened lately).
  const startedAll = useMemo(() => startedRows(startedGames ?? [], activeGames ?? []), [startedGames, activeGames])
  const startedList = startedInView(startedAll, {
    from: period.from, to: period.to, platforms: selectedPlatforms, search,
    keep: g => (!backlogFilter || isFavoriteOrGm(g)) && (!tagFilter || hasTag(g)),
  })
  const listTab = prefs.historyListTab ?? (period.preset === 'today' || period.preset === 'yesterday' ? 'started' : 'finished')
  const chooseListTab = (historyListTab: 'finished' | 'started') => {
    updatePrefs({ ...prefs, historyListTab })
    fetch('/api/prefs', { method: 'POST', body: JSON.stringify({ historyListTab }), headers: { 'Content-Type': 'application/json' } }).catch(() => {})
  }

  // back to page 1 whenever anything that narrows the list changes
  const paging = usePagination(listFiltered, PAGE_SIZE,
    `${q}|${tagFilter}|${backlogFilter}|${platformFilter === null ? 'none' : platformFilter.join(',')}|${period.from.getTime()}|${period.to.getTime()}`)
  const visible = paging.pageItems

  const handlePlatformChange = (next: Platform[]) => {
    const historyPlatformFilter = next.length === 0 ? null : availablePlatforms.every(p => next.includes(p)) ? [] : next
    updatePrefs({ ...prefs, historyPlatformFilter })
    fetch('/api/prefs', { method: 'POST', body: JSON.stringify({ historyPlatformFilter }), headers: { 'Content-Type': 'application/json' } }).catch(() => {})
  }

  const toggleBacklogFilter = () => {
    const historyBacklogFilter = !backlogFilter
    updatePrefs({ ...prefs, historyBacklogFilter })
    fetch('/api/prefs', { method: 'POST', body: JSON.stringify({ historyBacklogFilter }), headers: { 'Content-Type': 'application/json' } }).catch(() => {})
  }

  // Same header as the Active page: count, Refresh
  const navRight = (
    <>
      {data && <span className="hidden sm:inline">{data.games.length} games · updated {new Date(data.fetchedAt).toLocaleTimeString()}</span>}
      <button
        onClick={refresh}
        disabled={isLoading}
        className="bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)] disabled:opacity-50 disabled:cursor-not-allowed px-2.5 py-1 rounded-md flex items-center gap-1">
        <span aria-hidden="true" className={isLoading ? 'animate-spin inline-block' : ''}>↻</span>
        <span className="hidden sm:inline">Refresh</span>
      </button>
    </>
  )

  // First visit with nothing cached: the same full-page progress as the Active page
  if (!data) {
    return (
      <div className="flex flex-col h-screen overflow-hidden">
        <TopNav right={navRight} />
        {isLoading ? <FetchProgress platformStatuses={platformStatuses} /> : lastError && (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <p className="text-red-500 mb-3">Failed to load finished games</p>
              <button onClick={refresh} className="text-xs bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)] px-3 py-1.5 rounded-md">
                ↻ Try again
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopNav right={navRight} />
      {rating && (
        <AfterGamePanel game={rating} onClose={() => { setRating(null); reloadReactions() }} onDone={() => { setRating(null); reloadReactions() }} />
      )}
      <NotificationTray>
        {isLoading && <FetchProgress platformStatuses={platformStatuses} compact />}
        <NoticeToasts />
      </NotificationTray>
      <div className="flex-1 overflow-y-auto p-5 max-w-7xl mx-auto w-full">

        <AchievementUnlockedBanner achievements={celebrating} onDismiss={dismiss} />

        {data.errors.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {data.errors.map(e => (
              <span key={e.platform} className="text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">
                ⚠ {PLATFORM_LABELS[e.platform]} unavailable
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          <span className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)] mr-1">Period</span>
          <PeriodPicker period={period} />
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-4">
          <PlatformFilterChips
            platforms={availablePlatforms}
            selected={selectedPlatforms}
            onChange={handlePlatformChange}
            counts={Object.fromEntries(availablePlatforms.map(p => [p, data.games.filter(g => g.platform === p).length]))}
            allCount={data.games.length}
          />
          {backlog.items && (
            <button
              onClick={toggleBacklogFilter}
              aria-pressed={backlogFilter}
              title={backlogFilter ? 'Show every finished game' : 'Show only games that are Favorite or GM in the backlog'}
              className={`shrink-0 whitespace-nowrap text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors
                ${backlogFilter ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)]'}`}>
              ★ Favorite/GM{backlogFilter ? ` (${byPlatform.filter(isFavoriteOrGm).length})` : ''}
            </button>
          )}
          <TagFilterChips
            tags={allTags}
            selected={tagFilter}
            onChange={setTagFilter}
          />
        </div>

        {/* Side by side once there's room for both; stacked on narrower
            screens so neither gets squeezed. Summary's own table scrolls
            within its card (see PeriodSummary) rather than stretching this
            column to match however many rows a wide period turns up. */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <PeriodSummary games={filtered} period={period} />

          <section className="min-w-0">
            <div role="tablist" aria-label="Games list" className="flex items-center gap-1.5 mb-2">
              {([['finished', 'Finished games', listFiltered.length], ['started', 'Recently started', startedGames === null ? null : startedList.length]] as const).map(([key, label, count]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={listTab === key}
                  onClick={() => chooseListTab(key)}
                  className={`text-[11px] font-semibold uppercase tracking-[.08em] px-2.5 py-1 rounded-full transition-colors
                    ${listTab === key ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)]'}`}>
                  {label}{count !== null && ` · ${count}`}
                </button>
              ))}
            </div>
            {(listTab === 'finished' ? filtered.length : startedAll.length) > 1 && (
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={`Filter ${listTab === 'finished' ? filtered.length : startedAll.length} games…`}
                aria-label={listTab === 'finished' ? 'Filter finished games' : 'Filter started games'}
                className="w-full text-xs bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-2 py-1.5 mb-2 placeholder:text-[var(--text-tertiary)]"
              />
            )}
            {listTab === 'started' ? (
              startedGames !== null && (
                <RecentlyStarted
                  rows={startedList}
                  anyRecorded={startedGames.length > 0}
                  tagsOf={g => gameTagsOf(gameTags.byPlatform, g.platform, g.gameType || g.gameName)}
                  tableLabels={tableLabels}
                  onSaveTableLabel={saveTableLabel}
                />
              )
            ) : (
              <>
            {visible.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {visible.map(g => {
                  const played = playedByKey.get(playedKey(g))
                  const gameUrl = playedGameUrl(g)
                  return (
                    <FinishedGameCard
                      key={g.id}
                      game={g}
                      details={played && playedNote(played)}
                      tags={gameTagsOf(gameTags.byPlatform, g.platform, g.gameType || g.gameName)}
                      action={<>
                        {/* elsewhere the game's page is this table, already linked by View */}
                        {gameUrl !== g.gameUrl && <GameLink url={gameUrl} platform={g.platform} />}
                        <InviteAgainButton platform={g.platform} gameName={g.gameType || g.gameName} url={gameUrl} />
                        {reactions[g.id] ? (
                          // already rated: greyed out, but still there to change it
                          <button onClick={() => setRating(toReviewGame(g))} title={`You rated this game ${REACTION_SIGN[reactions[g.id]]}. Click to change it, add it to lists, tag the players`} aria-label={`Rate ${g.gameType || g.gameName} again`} data-rated className={`shrink-0 ${SMALL_BUTTON} opacity-50`}>Rated {REACTION_SIGN[reactions[g.id]]}</button>
                        ) : (
                          <button onClick={() => setRating(toReviewGame(g))} title="Rate it, add it to lists, tag the players" className={`shrink-0 ${SMALL_BUTTON}`}>Rate</button>
                        )}
                        {backlog.items && (
                          <BacklogListChips
                            lists={backlog.listsFor(g.platform, g.gameType || g.gameName)}
                            disabled={backlog.isAdding(g.platform, g.gameType || g.gameName)}
                            onToggle={list => backlog.toggleOrAdd({ platform: g.platform, gameName: g.gameType || g.gameName, gameUrl: g.gameUrl, list })}
                          />
                        )}
                      </>}
                    />
                  )
                })}
              </div>
            ) : !isLoading && (
              <div className="text-center py-12 text-[var(--text-tertiary)]">
                {q ? `No games match "${search}"` : (
                  <>
                    No recently finished games found
                    {platformFilter !== null && platformFilter.length === 1 && <span> on {PLATFORM_LABELS[platformFilter[0]]}</span>}
                  </>
                )}
              </div>
            )}
            <Pagination pagination={paging} label="Finished games" className="mt-4" />
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
