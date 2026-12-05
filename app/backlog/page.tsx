'use client'
import { useEffect, useMemo, useState } from 'react'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Platform, PLATFORM_LABELS, PLATFORM_SHORT_LABELS, DEFAULT_BACKLOG_PLATFORMS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'
import { BacklogItem, BacklogList, BACKLOG_LISTS, LIST_LABELS, SHORT_LIST_LABELS, listsOf } from '@/lib/backlog/list'
import { PlayedGame, PlayedSort, aggregatePlayed, sortPlayed, playedNote, playedKey } from '@/lib/backlog/played'
import { playedFrom } from '@/hooks/usePlayedGames'
import { useRankLookup, RankInfo } from '@/hooks/useRankLookup'
import RankChip from '@/components/RankChip'
import { useBgaPlayTotals, totalsOf, BgaPlayTotals } from '@/hooks/useBgaPlayTotals'
import { useBacklog } from '@/hooks/useBacklog'
import { useFinishedGamesData } from '@/hooks/useFinishedGamesData'
import { useActiveSnapshot } from '@/hooks/useActiveSnapshot'
import { useAchievements } from '@/hooks/useAchievements'
import { useAchievementUnlocks } from '@/hooks/useAchievementUnlocks'
import TopNav from '@/components/TopNav'
import BacklogListChips from '@/components/BacklogListChips'
import GameLink, { SMALL_BUTTON, playedGameUrl } from '@/components/GameLink'
import HistoryLink from '@/components/HistoryLink'
import InviteAgainButton from '@/components/InviteAgainButton'
import NextGameNotes from '@/components/NextGameNotes'
import PlatformFilterChips from '@/components/PlatformFilterChips'
import TagFilterChips from '@/components/TagFilterChips'
import { GameTagBadge } from '@/components/GameCard'
import { useGameTagsContext } from '@/components/GameTagsProvider'
import Pagination, { usePagination } from '@/components/Pagination'
import PlatformBadge, { BADGE_FALLBACK } from '@/components/PlatformBadge'
import LongNotPlayed from '@/components/LongNotPlayed'
import { useReminderHides } from '@/hooks/useReminderHides'
import { longNotPlayed, hiddenForever } from '@/lib/backlog/longNotPlayed'
import { wildcardPool } from '@/lib/backlog/wildcard'
import { gameTagsOf, allGameTags } from '@/lib/gameTags/match'
import AchievementUnlockedBanner from '@/components/AchievementUnlockedBanner'
import GoalsPanel, { GoalsSummary } from '@/components/GoalsPanel'
import WildcardPicker from '@/components/WildcardPicker'

type Backlog = ReturnType<typeof useBacklog>
type FinishedGames = ReturnType<typeof useFinishedGamesData>

const ALL_PLATFORMS = Object.keys(PLATFORM_LABELS) as Platform[]

// One "select one of N" tab/pill style, shared by every such control on
// this page (the list/source tabs below, and PlayedPanel's own sort
// buttons) — these used to drift into their own near-identical variants.
const pill = (active: boolean) => `text-xs px-3 py-1 rounded-full font-medium transition-colors
  ${active ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`

// Kept as an alias of Platform: TableTapas used to be a search-only extra
// here, but it's a regular platform now, so no special-casing is needed.
export type SearchSite = Platform
const siteLabel = (p: SearchSite): string => PLATFORM_LABELS[p]

// The Add games panel's Sites chips and tag filter, shared by every source
// tab that lists games of yours ("From your games", "Long not played")
function passesPanelFilters(
  g: { platform: Platform; gameName: string },
  sites: Set<SearchSite>,
  tagFilter: string | null,
  byPlatform: ReturnType<typeof useGameTagsContext>['byPlatform'],
): boolean {
  return sites.has(g.platform) && (!tagFilter || gameTagsOf(byPlatform, g.platform, g.gameName).includes(tagFilter))
}

function ParallelTargetInput({ item, onChange }: { item: BacklogItem; onChange: (target: number | null) => void }) {
  return (
    <input
      type="number"
      min={1}
      max={20}
      value={item.parallelTarget ?? ''}
      onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))}
      placeholder="×1"
      title="How many of this title to keep running at once — e.g. GMing several tables"
      aria-label={`Parallel games target for ${item.gameName}`}
      className="shrink-0 w-11 text-xs text-center px-1 py-1 rounded-md border border-[var(--border-default)] text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
    />
  )
}

function Row({ item, position, rank, draggable, onTop, onToggleList, onSetParallelTarget, onRemove }: {
  item: BacklogItem
  rank?: RankInfo
  draggable: boolean
  position: number
  onTop?: () => void
  onToggleList: (list: BacklogList) => void
  onSetParallelTarget: (target: number | null) => void
  onRemove: () => void
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !draggable })
  const gameTags = useGameTagsContext()

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`min-w-0 flex flex-col gap-1.5 py-2.5 pl-1.5 pr-3 rounded-lg border bg-[var(--bg-surface)]
        ${isDragging ? 'border-[var(--accent)] shadow-lg relative z-10' : 'border-[var(--border-default)]'}`}
    >
      {/* Its own line, always — nesting this row's own flex-wrap inside the
          outer one (so the two could share a line when there's room) left
          the browser free to decide the actions group's width as if it
          were never going to wrap, overflowing past the card before its
          own wrap ever kicked in. A fixed two-row layout has no such
          ambiguity to get wrong. */}
      <div className="min-w-0 flex items-start sm:items-center gap-1 sm:gap-2">
        {draggable ? (
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Drag ${item.gameName}`}
            className="shrink-0 touch-none cursor-grab active:cursor-grabbing text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] px-2 py-1 text-lg leading-none"
          >
            ⠿
          </button>
        ) : (
          <span className="hidden sm:block w-8 shrink-0" aria-hidden="true" />
        )}
        <span className="shrink-0 w-5 sm:w-6 pt-0.5 sm:pt-0 text-right text-xs tabular-nums text-[var(--text-tertiary)]">{position}</span>
        {/* On a phone the title gets a line of its own (and may wrap) with the
            badges under it; from sm up it is the single line it always was. */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-2 gap-y-1 min-w-0 flex-1">
          <PlatformBadge platform={item.platform} />
          <span className="order-first basis-full sm:order-none sm:basis-auto min-w-0 text-sm font-medium text-[var(--text-primary)] break-words sm:truncate">{item.gameName}</span>
          <GameTagBadge tags={gameTagsOf(gameTags.byPlatform, item.platform, item.gameName)} small />
          <RankChip info={rank} />
          <HistoryLink game={item} />
        </div>
      </div>
      <div className="min-w-0 flex flex-wrap items-center gap-2 pl-1 sm:pl-9">
        <InviteAgainButton platform={item.platform} gameName={item.gameName} url={item.playUrl} />
        <a
          href={item.playUrl}
          target={item.platform === 'bga' ? '_self' : '_blank'}
          rel="noopener noreferrer"
          aria-label={`Play ${item.gameName}`}
          title="Play"
          className="shrink-0 text-xs font-medium px-2 sm:px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] whitespace-nowrap"
        >
          <span className="sm:hidden" aria-hidden="true">↗</span>
          <span className="hidden sm:inline" aria-hidden="true">Play ↗</span>
        </a>
        <button
          onClick={onTop}
          disabled={!onTop}
          title="Move to top"
          aria-label={`Move ${item.gameName} to top`}
          className={`${SMALL_BUTTON} disabled:invisible`}
        >
          ⤒
        </button>
        <BacklogListChips lists={listsOf(item)} onToggle={onToggleList} gameName={item.gameName} />
        <ParallelTargetInput item={item} onChange={onSetParallelTarget} />
        <button onClick={onRemove} title="Remove" aria-label={`Remove ${item.gameName}`} className={SMALL_BUTTON}>
          ✕
        </button>
      </div>
      <NextGameNotes platform={item.platform} gameName={item.gameName} className="pl-1 sm:pl-9" />
    </li>
  )
}

type ListOrder = 'mine' | 'score'
const ORDER_KEY = 'backlog-list-order'
function readOrder(): ListOrder {
  try { return localStorage.getItem(ORDER_KEY) === 'score' ? 'score' : 'mine' } catch { return 'mine' }
}

function ListSection({ backlog, list, rankOf, played, wildcardItems }: { backlog: Backlog; list: BacklogList; rankOf: (item: BacklogItem) => RankInfo | undefined; played: PlayedGame[]; wildcardItems: BacklogItem[] }) {
  const items = (backlog.items ?? []).filter(i => listsOf(i).includes(list))
  // "By score" is only a view: the saved order (and its dragging) is untouched
  const [order, setOrder] = useState<ListOrder>(readOrder)
  const chooseOrder = (o: ListOrder) => {
    setOrder(o)
    try { localStorage.setItem(ORDER_KEY, o) } catch { /* storage unavailable */ }
  }
  const draggable = order === 'mine'
  const shownItems = useMemo(() => (order === 'mine'
    ? items
    : items.map((item, i) => ({ item, i })).sort((a, b) => (rankOf(b.item)?.score ?? -1) - (rankOf(a.item)?.score ?? -1) || a.i - b.i).map(x => x.item)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [order, backlog.items, list, rankOf])
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id || !draggable) return
    const from = items.findIndex(i => i.id === active.id)
    const to = items.findIndex(i => i.id === over.id)
    backlog.reorder(arrayMove(items, from, to))
  }

  if (items.length === 0) {
    return (
      <p className="text-sm text-[var(--text-tertiary)] text-center py-6 rounded-lg border border-dashed border-[var(--border-default)]">
        {list === 'play' && 'Nothing here yet. Add games below, or with the Play/Learn/Solo/Favorite/GM buttons on the History page.'}
        {list === 'learn' && 'No games to learn yet. Choose “Next to learn” in the box below and add some.'}
        {list === 'solo' && 'No solo games queued yet. Choose “Solo” in the box below and add some.'}
        {list === 'favorite' && 'No favorites yet. Choose “Favorite” in the box below and add some — the dashboard will nudge you to start one whenever none of them has a game running.'}
        {list === 'gm' && 'No GMed titles yet. Choose “GM” in the box below, set the ×N target on its row, and the dashboard will nudge you to start another whenever you’re under it.'}
      </p>
    )
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      {/* One column: beside the Add games panel each card only gets half the
          page, and a second column inside that made the rows too cramped to read. */}
      {/* Draws from every game played, not just this tab, so it is the same on each list */}
      <WildcardPicker items={wildcardItems} played={played} rankOf={rankOf} />
      <div className="mb-2 flex items-center gap-1.5 text-xs text-[var(--text-tertiary)]" role="group" aria-label="Order of this list">
        <span>Order</span>
        <button className={pill(order === 'mine')} aria-pressed={order === 'mine'} onClick={() => chooseOrder('mine')}>My order</button>
        <button className={pill(order === 'score')} aria-pressed={order === 'score'} onClick={() => chooseOrder('score')} title="Best score first (tier, then your duels). Only a view: your own order is kept.">By score</button>
      </div>
      <SortableContext items={shownItems.map(i => i.id)} strategy={verticalListSortingStrategy}>
        <ol className="flex flex-col gap-2">
          {shownItems.map((item, i) => (
            <Row
              key={item.id}
              item={item}
              rank={rankOf(item)}
              draggable={draggable}
              position={i + 1}
              onTop={draggable && i > 0 ? () => backlog.reorder(arrayMove(items, i, 0)) : undefined}
              onToggleList={target => backlog.toggle(item.id, target)}
              onSetParallelTarget={target => backlog.setParallelTarget(item.id, target)}
              onRemove={() => backlog.remove(item.id)}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  )
}

interface SearchResult {
  platform: SearchSite
  matches: { name: string; url: string }[]
}

function SearchPanel({ backlog, sites }: { backlog: Backlog; sites: Set<SearchSite> }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [errors, setErrors] = useState<{ platform: SearchSite }[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searched, setSearched] = useState('') // the query the results belong to

  const runSearch = async () => {
    const q = query.trim()
    if (!q) return
    setIsSearching(true)
    try {
      const res = await fetch(`/api/game-search?q=${encodeURIComponent(q)}`)
      const json = await res.json()
      setResults(json.results ?? [])
      setErrors(json.errors ?? [])
      setSearched(q)
    } finally {
      setIsSearching(false)
    }
  }

  const found = results
    ?.filter(r => sites.has(r.platform))
    .flatMap(r => r.matches.map(m => ({ platform: r.platform, ...m }))) ?? []

  return (
    <div>
      <div className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') runSearch() }}
          placeholder="Game name…"
          className="flex-1 min-w-0 bg-[var(--bg-surface)] text-[var(--text-primary)] text-sm px-3 py-1.5 rounded-md border border-[var(--border-default)]"
        />
        <button
          onClick={runSearch}
          disabled={!query.trim() || isSearching}
          className="text-xs bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] px-3 py-1.5 rounded-md disabled:opacity-50 whitespace-nowrap"
        >
          {isSearching ? 'Searching…' : 'Search'}
        </button>
      </div>
      <p className="text-xs text-[var(--text-tertiary)] mt-2">Searches every site above a filter is checked for, in one go.</p>

      {errors.some(e => sites.has(e.platform)) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {errors.filter(e => sites.has(e.platform)).map(e => (
            <span key={e.platform} className="text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">
              ⚠ {siteLabel(e.platform)} unavailable
            </span>
          ))}
        </div>
      )}

      {results && (
        found.length === 0 ? (
          <p className="text-xs text-[var(--text-tertiary)] mt-3">No match found</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-[var(--border-subtle)]">
            {found.map(m => {
              const prefix = (
                <>
                  <PlatformBadge platform={m.platform} />
                  <span className="text-sm text-[var(--text-primary)] truncate flex-1 min-w-0">{m.name}</span>
                </>
              )
              const platform = m.platform
              return (
                <li key={`${platform}:${m.name}`} className="flex flex-wrap items-center gap-2 py-2">
                  <div className="flex items-center gap-2 min-w-[140px] flex-1">{prefix}</div>
                  <div className="shrink-0 flex flex-wrap items-center gap-2 ml-auto">
                    <HistoryLink game={{ platform, gameName: m.name }} />
                    <InviteAgainButton platform={platform} gameName={m.name} url={m.url} />
                    <GameLink url={m.url} platform={platform} />
                    <BacklogListChips
                      lists={backlog.listsFor(platform, m.name)}
                      disabled={backlog.isAdding(platform, m.name)}
                      onToggle={list => backlog.toggleOrAdd({ platform, gameName: m.name, playUrl: m.url, list })}
                    />
                  </div>
                  <NextGameNotes platform={platform} gameName={m.name} className="w-full" />
                </li>
              )
            })}
          </ul>
        )
      )}

      {results && searched && sites.size > 0 && (
        // For games no catalog lists, e.g. BGA alpha games
        <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[var(--text-tertiary)] mr-1">Not there? Add “{searched}” on</span>
          {ALL_PLATFORMS.filter(p => sites.has(p)).map(p => {
            const inBacklog = backlog.listsFor(p, searched).length > 0
            return (
              <button
                key={p}
                // No per-list chips here (there's no row to put them on) —
                // lands in Play, same as everywhere else's default; its
                // chips in the list below can change that once it's added.
                onClick={() => backlog.add({ platform: p, gameName: searched, list: 'play' })}
                disabled={inBacklog || backlog.isAdding(p, searched)}
                title={PLATFORM_LABELS[p]} className={`text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${BADGE_COLORS[p] ?? BADGE_FALLBACK} disabled:opacity-50`}
              >
                {inBacklog ? '✓ ' : '+ '}{PLATFORM_SHORT_LABELS[p]}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

const SORTS: [PlayedSort, string][] = [['recent', 'Recent'], ['most', 'Most played'], ['least', 'Least played'], ['name', 'A–Z']]

// Loading finished games asks every platform (streamed, so the page isn't held up).
// finished/bgaTotals come from the parent (shared with GoalsPanel and the
// top Goals summary) so visiting this page doesn't pay for three separate
// finished-games fetches at once.
function PlayedPanel({ backlog, sites, finished, bgaTotals, tagFilter }: { backlog: Backlog; sites: Set<SearchSite>; finished: FinishedGames; bgaTotals: BgaPlayTotals; tagFilter: string | null }) {
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<PlayedSort>('recent')
  const [finishedOnly, setFinishedOnly] = useState(false)
  const gameTags = useGameTagsContext()

  const active = useActiveSnapshot() // the games running now, from the server: the same on every device
  const played = useMemo(
    () => aggregatePlayed(
      active ?? [],
      finished.data?.games ?? [],
      totalsOf(bgaTotals),
    ),
    [active, finished.data, bgaTotals],
  )

  const q = filter.trim().toLowerCase()
  const shown = sortPlayed(
    played.filter(g =>
      passesPanelFilters(g, sites, tagFilter, gameTags.byPlatform)
      && (!finishedOnly || g.playingNow === 0)
      && (!q || g.gameName.toLowerCase().includes(q))),
    sort,
  )
  const paging = usePagination(shown, 15, `${q}|${sort}|${finishedOnly}|${tagFilter}|${[...sites].join(',')}`)

  return (
    <div>
      <input
        type="text"
        value={filter}
        onChange={e => setFilter(e.target.value)}
        placeholder="Filter your games…"
        className="w-full bg-[var(--bg-surface)] text-[var(--text-primary)] text-sm px-3 py-1.5 rounded-md border border-[var(--border-default)]"
      />
      <div className="flex flex-wrap items-center gap-1.5 mt-2">
        {SORTS.map(([key, label]) => (
          <button
            key={key}
            onClick={() => setSort(key)}
            className={pill(sort === key)}
          >
            {label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input type="checkbox" checked={finishedOnly} onChange={e => setFinishedOnly(e.target.checked)} />
          Finished only
        </label>
      </div>
      {(finished.isLoading || !bgaTotals) && (
        <p className="text-xs text-[var(--text-tertiary)] mt-2">Loading finished games…</p>
      )}
      {bgaTotals && 'error' in bgaTotals && (
        <p className="mt-2 text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">
          ⚠ BGA play counts unavailable, so BGA shows only its latest 50 games: {bgaTotals.error}
        </p>
      )}
      {finished.data && finished.data.errors.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {finished.data.errors.map(e => (
            <span key={e.platform} className="text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">
              ⚠ {PLATFORM_LABELS[e.platform]} history unavailable
            </span>
          ))}
        </div>
      )}
      <ul data-testid="played-games" className="mt-2 flex flex-col divide-y divide-[var(--border-subtle)]">
        {paging.pageItems.map(g => (
          <li key={`${g.platform}:${g.gameName}`} className="flex flex-wrap items-center gap-2 py-2">
            <PlatformBadge platform={g.platform} />
            <div className="min-w-[140px] flex-1">
              <p className="flex items-center gap-1.5">
                <span className="text-sm text-[var(--text-primary)] truncate">{g.gameName}</span>
                <GameTagBadge tags={gameTagsOf(gameTags.byPlatform, g.platform, g.gameName)} small />
              </p>
              <p className="text-xs text-[var(--text-tertiary)]">{playedNote(g)}</p>
            </div>
            <div className="shrink-0 flex items-center gap-2 ml-auto">
              <HistoryLink game={g} />
              <GameLink url={playedGameUrl(g)} platform={g.platform} />
              <BacklogListChips
                lists={backlog.listsFor(g.platform, g.gameName)}
                disabled={backlog.isAdding(g.platform, g.gameName)}
                onToggle={list => backlog.toggleOrAdd({ platform: g.platform, gameName: g.gameName, gameUrl: g.gameUrl, list })}
              />
            </div>
          </li>
        ))}
      </ul>
      <Pagination pagination={paging} label="Your games" className="mt-3" />
      {!finished.isLoading && shown.length === 0 && (
        <p className="text-xs text-[var(--text-tertiary)] mt-2">No games found</p>
      )}
    </div>
  )
}

export default function BacklogPage() {
  const backlog = useBacklog()
  const [source, setSource] = useState<'search' | 'played' | 'long' | 'goals'>('played')
  const [activeList, setActiveList] = useState<BacklogList | 'goals'>('play')
  const [sites, setSites] = useState<Set<SearchSite>>(new Set(DEFAULT_BACKLOG_PLATFORMS))
  const gameTags = useGameTagsContext()
  const allTags = useMemo(() => allGameTags(gameTags.byPlatform), [gameTags.byPlatform])
  const [tagFilter, setTagFilter] = useState<string | null>(null)

  // Shared across PlayedPanel, GoalsPanel and the Goals summary below, so
  // visiting this page pays for one finished-games fetch, not three.
  const finished = useFinishedGamesData()
  const bgaTotals = useBgaPlayTotals()
  const played = useMemo(() => playedFrom(finished.data?.games, bgaTotals), [finished.data, bgaTotals])
  const { lookup: rankLookup, ready: rankingReady, tiers } = useRankLookup(played)
  const reminders = useReminderHides()
  const active = useActiveSnapshot()
  const runningKeys = useMemo(() => new Set((active ?? []).map(playedKey)), [active])
  const longUnplayed = useMemo(() => longNotPlayed({
    tiers,
    played,
    backlog: backlog.items ?? [],
    runningKeys,
    hides: reminders.hides ?? {},
    // eslint-disable-next-line react-hooks/purity -- day-sized thresholds; as of whenever the inputs last changed is close enough
    now: Date.now(),
  }), [tiers, played, backlog.items, runningKeys, reminders.hides])
  const wildcardItems = useMemo(() => wildcardPool({
    played,
    backlog: backlog.items ?? [],
    tiers,
    runningKeys,
    hides: reminders.hides ?? {},
  }), [played, backlog.items, tiers, runningKeys, reminders.hides])
  const shownLongUnplayed = useMemo(
    () => longUnplayed.filter(row => passesPanelFilters(row, sites, tagFilter, gameTags.byPlatform)),
    [longUnplayed, sites, tagFilter, gameTags.byPlatform],
  )
  // Waits for both, or every favourite would flash up as forgotten
  // before the hidden ones and the tiers are known
  const longUnplayedReady = !!reminders.hides && rankingReady
  const hiddenLongUnplayed = useMemo(() => hiddenForever(reminders.hides ?? {}, played), [reminders.hides, played])
  const { achievements, error: achievementsError, create: createGoal, remove: removeGoal, markAchieved } = useAchievements()
  const { celebrating, dismiss } = useAchievementUnlocks(achievements, finished.data?.games, markAchieved)
  const goalsInProgress = achievements?.filter(a => !a.achievedAt) ?? []
  const goalsUnlocked = [...(achievements?.filter(a => a.achievedAt) ?? [])]
    .sort((a, b) => new Date(b.achievedAt!).getTime() - new Date(a.achievedAt!).getTime())

  useEffect(() => {
    let cancelled = false
    fetch('/api/prefs').then(r => r.json()).then(prefs => {
      if (!cancelled) setSites(new Set(prefs.backlogPlatforms ?? DEFAULT_BACKLOG_PLATFORMS))
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  const navRight = backlog.items ? <span>{backlog.items.length} planned</span> : undefined

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopNav right={navRight} />
      <div className="flex-1 overflow-y-auto p-5 max-w-7xl mx-auto w-full">
        {backlog.error && (
          <p className="mb-3 text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">⚠ {backlog.error}</p>
        )}
        <AchievementUnlockedBanner achievements={celebrating} onDismiss={dismiss} />

        <div className="lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start">
        {backlog.items === null
          ? !backlog.error && <p className="text-sm text-[var(--text-tertiary)] text-center py-8">Loading…</p>
          : (
            <section className="mb-6 lg:mb-0 min-w-0">
              {/* One list visible at a time instead of all of them stacked —
                  keeps this short on a phone and avoids a long scroll to
                  reach "Add games" below, on any screen size. Goals sits
                  alongside Play/Learn/Solo/Favorite/GM here (same prominence,
                  no scrolling into "Add games" needed) rather than only
                  inside the game-picker that creates new ones. */}
              <div className="flex items-center gap-1 mb-3">
                {BACKLOG_LISTS.map(list => {
                  const count = backlog.items!.filter(i => listsOf(i).includes(list)).length
                  return (
                    <button
                      key={list}
                      onClick={() => setActiveList(list)}
                      title={LIST_LABELS[list]}
                      className={`flex-1 ${pill(activeList === list)}`}
                    >
                      {SHORT_LIST_LABELS[list]} <span className="tabular-nums opacity-70">{count}</span>
                    </button>
                  )
                })}
                <button
                  onClick={() => setActiveList('goals')}
                  title="Goals"
                  className={`flex-1 ${pill(activeList === 'goals')}`}
                >
                  Goals <span className="tabular-nums opacity-70">{goalsInProgress.length}</span>
                </button>
              </div>
              {activeList === 'goals' ? (
                <GoalsSummary
                  error={achievementsError}
                  inProgress={goalsInProgress}
                  unlocked={goalsUnlocked}
                  games={finished.data?.games ?? []}
                  onDelete={removeGoal}
                />
              ) : (
                <ListSection backlog={backlog} list={activeList} rankOf={rankLookup} played={played} wildcardItems={wildcardItems} />
              )}
            </section>
          )}

        <div className="min-w-0 bg-[var(--bg-surface)] rounded-xl border border-[var(--border-default)] p-5">
          <div className="flex flex-wrap items-center gap-1 mb-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] mr-3">Add games</h2>
            {([['played', 'From your games'], ['long', 'Long not played'], ['search', 'Search'], ['goals', 'Goals']] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setSource(key)}
                className={pill(source === key)}
              >
                {label}
                {key === 'long' && longUnplayedReady && shownLongUnplayed.length > 0 && (
                  <> <span className="tabular-nums opacity-70">({shownLongUnplayed.length})</span></>
                )}
              </button>
            ))}
          </div>
          {/* Each result row below gets its own Play/Learn/Solo/Favorite
              chips, so a game can go straight into any combination of
              lists — no page-wide "add to" choice needed first. */}
          <div className="flex flex-wrap items-center gap-1.5 mb-4">
            <span className="text-xs text-[var(--text-tertiary)] mr-1">Sites</span>
            <PlatformFilterChips
              platforms={ALL_PLATFORMS}
              selected={Array.from(sites)}
              onChange={next => setSites(new Set(next))}
            />
          </div>
          {/* Narrows "From your games" (and "Long not played") below — every game you've actually
              played already lives there, so filtering by tag in place is
              simpler than a separate cross-cutting list of its own. */}
          {allTags.length > 0 && (
            <TagFilterChips tags={allTags} selected={tagFilter} onChange={setTagFilter} className="mb-4" />
          )}
          <div className={source === 'search' ? '' : 'hidden'}><SearchPanel backlog={backlog} sites={sites} /></div>
          <div className={source === 'played' ? '' : 'hidden'}><PlayedPanel backlog={backlog} sites={sites} finished={finished} bgaTotals={bgaTotals} tagFilter={tagFilter} /></div>
          <div className={source === 'long' ? '' : 'hidden'}>
            {longUnplayedReady ? (
              <LongNotPlayed
                rows={shownLongUnplayed}
                hiddenForever={hiddenLongUnplayed}
                // With no finished table there is no URL; the server then finds
                // the play page from the platform's catalog, as for any manual add
                onPlay={row => backlog.toggleOrAdd({ platform: row.platform, gameName: row.gameName, gameUrl: row.gameUrl ?? undefined, list: 'play' })}
                onSnooze={row => reminders.snooze(row.key)}
                onNever={row => reminders.never(row.key)}
                onRestore={reminders.restore}
              />
            ) : (
              <p className="text-xs text-[var(--text-tertiary)]">Loading…</p>
            )}
          </div>
          <div className={source === 'goals' ? '' : 'hidden'}><GoalsPanel sites={sites} finished={finished} bgaTotals={bgaTotals} onCreate={createGoal} /></div>
        </div>
        </div>
      </div>
    </div>
  )
}
