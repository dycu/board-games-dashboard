'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Game, Platform, Tournament, UserPrefs, GamesApiResponse, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { sortAndFilter } from '@/lib/sort-filter'
import { BADGE_COLORS } from '@/lib/platform-colors'
import GameCard, { GameCardCompact, GameRow, GameItemProps, Priority, isOpponentSlow, openTarget } from './GameCard'
import { useBacklog } from '@/hooks/useBacklog'
import { useWildcardSuggestion } from '@/hooks/useWildcardSuggestion'
import { WILDCARD_HINTS, WILDCARD_LABELS, WildcardMode } from '@/lib/backlog/wildcard'
import { useTableLabels } from '@/hooks/useTableLabels'
import { useTournaments } from '@/hooks/useTournaments'
import { BacklogItem, BacklogList, backlogId, listsOf } from '@/lib/backlog/list'
import { useGameTagsContext } from './GameTagsProvider'
import { gameTagsOf, allGameTags } from '@/lib/gameTags/match'
import FilterToolbar from './FilterToolbar'
import PlatformFilterChips from './PlatformFilterChips'
import TagFilterChips from './TagFilterChips'
import TopNav from './TopNav'
import TodayMovesPopup from './TodayMovesPopup'
import GameDetailPanel from './GameDetailPanel'
import InviteAgainButton from './InviteAgainButton'
import NextGameNotes from './NextGameNotes'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { todayKey } from '@/lib/moveCounts/track'
import { storeOpenedNow } from '@/lib/dismissal'
import { useAutoAnimate } from '@formkit/auto-animate/react'
import { capacityVerdict, CapacityVerdict, SET_A_LIMIT } from '@/lib/capacityVerdict'

interface Props {
  data: GamesApiResponse
  prefs: UserPrefs
  onPrefsChange: (p: UserPrefs) => void
  dismissed: Set<string>
  onRefresh: () => void
  // The Refresh button specifically (falls back to onRefresh when omitted,
  // e.g. in tests) — distinct from onRefresh's other caller, the auto-refresh
  // timer, so an explicit manual refresh can ask to be judged immediately
  // rather than waiting out an opened game's usual display grace. See
  // resolveOpened's `immediate` parameter.
  onManualRefresh?: () => void
  isRefreshing: boolean
  lastError: string | null
  cachedAt: string | null
  onOpen: (id: string) => void
  // Resets every opened (dimmed) game at once; the button only shows while there are some
  onClearOpened?: () => void
  notes: Record<string, string>
  onSaveNote: (id: string, text: string) => void
}

const WAITING_EXPANDED_KEY = 'waiting-expanded'
// Games opened this long ago or less stay in the collapsed Waiting list, so
// one just played can still get a note after the move
const RECENTLY_OPENED_KEY = 'recently-opened'
const RECENTLY_OPENED_MS = 12 * 3600 * 1000

function storeRecentlyOpened(id: string, prev?: Record<string, number>): Record<string, number> {
  let next: Record<string, number> = { [id]: Date.now() }
  try {
    next = { ...(prev ?? JSON.parse(localStorage.getItem(RECENTLY_OPENED_KEY) ?? '{}')), [id]: Date.now() }
    localStorage.setItem(RECENTLY_OPENED_KEY, JSON.stringify(next))
  } catch { /* storage unavailable */ }
  return next
}

// Both "opened" records, written synchronously (see the Next link)
function markOpenedInStorage(id: string) {
  storeOpenedNow(id)
  storeRecentlyOpened(id)
}
// How many cards the "priority" layout's top strip shows before the rest
// move down into the dense grid — as many as comfortably fit in one row at
// the current width (matching the classic grid's own breakpoints), down to
// just one on a phone.
const STRIP_BREAKPOINTS: [query: string, count: number][] = [
  ['(min-width: 1280px)', 3],
  ['(min-width: 640px)', 2],
]
function usePriorityStripCount(): number {
  const [count, setCount] = useState(1)
  useEffect(() => {
    const queries = STRIP_BREAKPOINTS.map(([q]) => window.matchMedia(q))
    const update = () => {
      const hit = STRIP_BREAKPOINTS.find((_, i) => queries[i].matches)
      setCount(hit ? hit[1] : 1)
    }
    update()
    queries.forEach(q => q.addEventListener('change', update))
    return () => queries.forEach(q => q.removeEventListener('change', update))
  }, [])
  return count
}

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(ms / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

export default function GameGrid({ data, prefs, onPrefsChange, dismissed, onRefresh, onManualRefresh, isRefreshing, lastError, cachedAt, onOpen, onClearOpened, notes, onSaveNote: saveNote }: Props) {
  // Animates cards sliding into their new position instead of just jumping
  // there — on a sort change, a click (opening/dimming a card moves it),
  // or new data reordering things. One ref per section, since they're
  // separate DOM containers.
  const [myTurnGridRef] = useAutoAnimate()
  const [pendingListRef] = useAutoAnimate()
  const [waitingListRef] = useAutoAnimate()
  const [priorityRestRef] = useAutoAnimate()
  const [priorityWaitingRef] = useAutoAnimate()
  const [priorityOpenedRef] = useAutoAnimate()
  const { games, errors } = data
  const configuredPlatforms = data.platforms ?? Array.from(
    new Set([...games.map(g => g.platform), ...errors.map(e => e.platform)])
  )
  const gameTags = useGameTagsContext()
  const gameTagsOfGame = (g: Game): string[] => gameTagsOf(gameTags.byPlatform, g.platform, g.gameType || g.gameName)
  const allTags = useMemo(() => allGameTags(gameTags.byPlatform), [gameTags.byPlatform])
  const [tagFilter, setTagFilter] = useState<string | null>(null)

  // Opened games stay on the page, dimmed, so a note can still be added
  // after the move; they no longer count as waiting for me
  const visible = tagFilter ? games.filter(g => gameTagsOfGame(g).includes(tagFilter)) : games
  const isOpened = (g: Game) => dismissed.has(g.id)
  // Sum across every visible game — shown in the top bar (navRight below).
  // Each card's own share is the MoveCountBadge pill, not a background tint
  // (see GameCard) — a whole-card wash competed with the deadline/slow-
  // opponent border and background for attention, for a signal that
  // matters less than either.
  // A game that already finished today no longer has a moveCountToday of
  // its own to sum above (lib/moveCounts/track.ts stops tracking it the
  // moment it drops out of the live list) — its final count is credited
  // server-side to today's history entry instead, so it's added in here
  // rather than being silently missing from "today" until the game ends.
  const [finishedTodayCount, setFinishedTodayCount] = useState(0)
  useEffect(() => {
    fetch('/api/move-count-history')
      .then(r => r.json())
      .then(json => setFinishedTodayCount(json.history?.[todayKey()] ?? 0))
      .catch(() => {})
  }, [data.fetchedAt])
  const totalMoveCountToday = visible.reduce((sum, g) => sum + (g.moveCountToday ?? 0), 0) + finishedTodayCount
  const [todayMovesOpen, setTodayMovesOpen] = useState(false)
  // The game whose detail panel is open; it closes by itself once the game is gone
  const [detailId, setDetailId] = useState<string | null>(null)
  const detailGame = detailId ? games.find(g => g.id === detailId) : undefined
  const todayMovesBtnRef = useRef<HTMLButtonElement>(null)
  const countByPlatform = Object.fromEntries(
    configuredPlatforms.map(p => [p, visible.filter(g => g.platform === p).length])
  )
  const myTurnCount = visible.filter(g => g.myTurn && !isOpened(g)).length
  // A lobby still waiting for players isn't an active game yet — counted apart
  const lobbyCount = games.filter(g => g.pending).length
  const activeCount = games.length - lobbyCount
  // Whether there's room for another game. Only a platform that failed to
  // fetch makes the count uncertain — a disabled one is deliberately not
  // being played, so its absence is the real picture.
  const verdict = capacityVerdict({ games, maxGames: prefs.maxGames, erroredPlatforms: errors.map(e => e.platform) })
  // eslint-disable-next-line react-hooks/purity -- ages and deadlines are as of this data; recomputed on every refresh
  const now = useMemo(() => Date.now(), [data])
  const myTurnGames = sortAndFilter(visible.filter(g => g.myTurn && !isOpened(g)), prefs, now)
  // An opened game stays with my games even once it's the opponent's turn, until
  // the dashboard stops treating it as opened (a few minutes after I'm back)
  const openedMyTurnGames = sortAndFilter(visible.filter(g => isOpened(g) && !g.pending), prefs, now)
  // A lobby waiting for players has no "turn" to take and nobody to wait on
  // mid-move — its own section (below), not mixed into either of these.
  // Never actually opened/dismissed (see itemProps' onOpen), so no isOpened
  // filter is needed here the way the other two sections need one.
  const pendingGames = sortAndFilter(visible.filter(g => g.pending), prefs, now, { respectPins: false, respectTurnStatus: false })
  const waitingGames = sortAndFilter(visible.filter(g => !g.myTurn && !g.pending && !isOpened(g)), prefs, now, { respectPins: false })
  const showMine = prefs.filter.turnStatus !== 'waiting'
  const showWaiting = prefs.filter.turnStatus !== 'my-turn'
  const platformFilter = prefs.filter.platforms

  // Saved to the server too (not just local state), the same way pins/sunk
  // below are — otherwise it only ever lives in localStorage,
  // and the plain fetch('/api/prefs') on mount (app/page.tsx) overwrites it
  // back to the stale server copy on the very next load.
  //
  // prefs.filter.platforms itself stores "empty = all, null = none" (lib/sort-filter.ts
  // reads it that way too); PlatformFilterChips wants the already-resolved
  // list instead, so this is where the two meet.
  const selectedPlatforms = platformFilter === null ? [] : platformFilter.length === 0 ? configuredPlatforms : platformFilter
  const setSelectedPlatforms = (next: Platform[]) => {
    const platforms = next.length === 0 ? null : configuredPlatforms.every(p => next.includes(p)) ? [] : next
    const filter = { ...prefs.filter, platforms }
    onPrefsChange({ ...prefs, filter })
    fetch('/api/prefs', { method: 'POST', body: JSON.stringify({ filter }), headers: { 'Content-Type': 'application/json' } }).catch(() => {})
  }

  // Waiting games are rarely actionable: only pinned ones and ones whose
  // opponent is slow show until the list is expanded
  const [waitingExpanded, setWaitingExpanded] = useState(false)
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after hydration
      setWaitingExpanded(localStorage.getItem(WAITING_EXPANDED_KEY) === '1')
    } catch { /* storage unavailable */ }
  }, [])
  const toggleWaiting = () => setWaitingExpanded(prev => {
    try { localStorage.setItem(WAITING_EXPANDED_KEY, prev ? '0' : '1') } catch { /* storage unavailable */ }
    return !prev
  })
  const opponentSlowDays = prefs.opponentSlowDays ?? 5
  const deadlineSoonHours = prefs.deadlineSoonHours ?? 24
  const [recentlyOpened, setRecentlyOpened] = useState<Record<string, number>>({})
  useEffect(() => {
    try {
      const stored: Record<string, number> = JSON.parse(localStorage.getItem(RECENTLY_OPENED_KEY) ?? '{}')
      const cutoff = Date.now() - RECENTLY_OPENED_MS
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable after hydration
      setRecentlyOpened(Object.fromEntries(Object.entries(stored).filter(([, t]) => t > cutoff)))
    } catch { /* storage unavailable */ }
  }, [])
  const openGame = (id: string) => {
    setRecentlyOpened(prev => storeRecentlyOpened(id, prev))
    onOpen(id)
  }
  const openedRecently = (g: Game) => (recentlyOpened[g.id] ?? 0) > now - RECENTLY_OPENED_MS
  const alwaysShownWaiting = waitingGames.filter(g =>
    prefs.pins.includes(g.id) || isOpponentSlow(g, opponentSlowDays, now) || openedRecently(g))
  const shownWaiting = waitingExpanded ? waitingGames : alwaysShownWaiting
  const hiddenWhenCollapsed = waitingGames.length - alwaysShownWaiting.length

  // The "priority" layout (see GameGrid's render below): the top strip
  // takes the most urgent your-turn games (as many as the current
  // breakpoint fits); everything else falls into the same small-card
  // style, continuously numbered, but as three grids stacked on their own
  // lines rather than one shuffled-together grid — active (remaining
  // your-turn games), then waiting, then opened last of all. Opened games
  // go after waiting rather than with the still-active ones: until the
  // next refresh settles where it lands (my turn again, or waiting), it's
  // genuinely unclear which of those it belongs with.
  const layout = prefs.yourTurnLayout ?? 'classic'
  const priorityStripCount = usePriorityStripCount()
  const priorityTop = layout === 'priority' ? myTurnGames.slice(0, priorityStripCount) : []
  const priorityRestActive = layout === 'priority' ? myTurnGames.slice(priorityStripCount) : []
  const priorityRestWaiting = layout === 'priority' ? shownWaiting : []
  const priorityRestOpened = layout === 'priority' ? openedMyTurnGames : []

  // "Next" opens the first game of "Your turn" (most urgent, then the chosen sort)
  const next = myTurnGames[0]
  // Marking it opened re-renders this link with the following game's URL;
  // doing that synchronously would make the browser follow the new URL, so
  // the state update waits until the click has been handled. Storage is
  // written now: a BGA game opens in this tab and the page may unload
  // before the timeout runs.
  const openNext = () => {
    if (!next) return
    const id = next.id
    markOpenedInStorage(id)
    setTimeout(() => openGame(id), 0)
  }

  // With few games going, suggest the top of "Next to play" that isn't already running
  const backlog = useBacklog()
  const { labels: tableLabels, saveLabel: saveTableLabel } = useTableLabels()
  // A platform that failed to fetch this round, or that's turned off in
  // Settings, has no games in `games` for a reason unrelated to whether
  // one's actually running — never read that as "nothing running" and
  // nudge to start a duplicate.
  const unavailablePlatforms = new Set([...errors.map(e => e.platform), ...(prefs.disabledPlatforms ?? [])])
  // Shown right under my games: the top "Next to play" game that isn't already running
  const suggestion = (backlog.items ?? []).find(item => listsOf(item).includes('play')
    && !unavailablePlatforms.has(item.platform)
    && !games.some(g => backlogId(g.platform, g.gameType || g.gameName) === item.id))
  // When the latest games were nearly all top-tier, a game from the Play list
  // picked another way (random, from the bottom, ...) — see lib/backlog/wildcard
  const wildcard = useWildcardSuggestion(
    (backlog.items ?? []).filter(item => listsOf(item).includes('play')
      && !unavailablePlatforms.has(item.platform)
      && !games.some(g => backlogId(g.platform, g.gameType || g.gameName) === item.id)),
    suggestion?.id,
  )
  // Every favorite title with no active game of its own — not just the one
  // overall, since a favorite having a running game shouldn't hide the nudge
  // for a *different* favorite that doesn't
  const favoriteSuggestions = (backlog.items ?? []).filter(item => listsOf(item).includes('favorite')
    && !unavailablePlatforms.has(item.platform)
    && !games.some(g => backlogId(g.platform, g.gameType || g.gameName) === item.id))
  // GMed titles under their running-games target — e.g. hosting several
  // tables of the same title at once. A dedicated list (not just a
  // favorite), since it's worth flagging more prominently than that.
  const gmSuggestions = (backlog.items ?? [])
    .filter(item => listsOf(item).includes('gm') && item.parallelTarget && item.parallelTarget > 1 && !unavailablePlatforms.has(item.platform))
    .map(item => ({ item, running: games.filter(g => backlogId(g.platform, g.gameType || g.gameName) === item.id).length }))
    .filter(({ item, running }) => running < item.parallelTarget!)
  // Once a "Next to play" item actually has a game running for it (matched
  // the same way the suggestion above gets hidden), it's done its job as a
  // to-do entry — drop it from the Play list so it doesn't linger there
  // once it's no longer something still waiting to be started. Scoped to
  // "play" only: Favorite explicitly expects its title to already have a
  // game running most of the time, and GM is explicitly for several
  // parallel games of the same title, so neither should lose membership
  // just because a match turned up.
  //
  // autoRemovedPlayRef remembers which ids this tab has already toggled off,
  // so a toggle already in flight (its own server round trip not landed
  // yet, still reporting the old lists) doesn't look like a fresh match and
  // get toggled again on the next render — without it, that's a toggle-send-
  // rerender loop that never settles.
  const autoRemovedPlayRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!backlog.items) return
    for (const item of backlog.items) {
      if (autoRemovedPlayRef.current.has(item.id)) continue
      if (listsOf(item).includes('play') && games.some(g => backlogId(g.platform, g.gameType || g.gameName) === item.id)) {
        autoRemovedPlayRef.current.add(item.id)
        backlog.toggle(item.id, 'play')
      }
    }
    // backlog.toggle is stable (useCallback); re-running on it too would
    // only matter if its identity changed, which doesn't happen here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backlog.items, games])

  // Which backlog list(s) (if any) a running game's title is tracked
  // under — shown as a small badge on its card. Keyed the same way the
  // suggestions above match a running game back to its backlog entry.
  const backlogListsById = new Map((backlog.items ?? []).map(item => [item.id, listsOf(item)]))
  const backlogListsOf = (g: Game): BacklogList[] => backlogListsById.get(backlogId(g.platform, g.gameType || g.gameName)) ?? []

  // Which tracked tournament (if any) a running game is the live match for —
  // keyed the same way Game.id itself is built (`${platform}:${tableId}`),
  // since Tournament only carries the bare table ids of its active matches.
  const { tournaments } = useTournaments()
  const tournamentByGameId = new Map<string, Tournament>(
    tournaments.flatMap(t => (t.activeTableIds ?? []).map(id => [`${t.platform}:${id}`, t] as const))
  )
  const tournamentOf = (g: Game) => tournamentByGameId.get(g.id)

  const priorityOf = (id: string): Priority => prefs.pins.includes(id) ? 'pinned' : (prefs.sunk ?? []).includes(id) ? 'sunk' : null

  // Computes both arrays together from one snapshot of prefs and sends one
  // update — pinned -> sunk needs to unpin AND sink in the same step, and
  // two separate onPrefsChange calls (one per array) would race: the
  // second's spread of the still-stale `prefs` would silently undo the
  // first's change to the other array.
  const cyclePriority = async (id: string) => {
    const current = priorityOf(id)
    const next: Priority = current === null ? 'pinned' : current === 'pinned' ? 'sunk' : null
    const pins = next === 'pinned' ? [...prefs.pins, id] : prefs.pins.filter(p => p !== id)
    const sunk = next === 'sunk' ? [...(prefs.sunk ?? []), id] : (prefs.sunk ?? []).filter(p => p !== id)
    onPrefsChange({ ...prefs, pins, sunk })
    await fetch('/api/prefs', { method: 'POST', body: JSON.stringify({ pins, sunk }), headers: { 'Content-Type': 'application/json' } })
  }

  const { intervalSeconds, setIntervalSeconds, countdown } = useAutoRefresh(onRefresh, isRefreshing, prefs.refreshIntervalSeconds)

  // Saved to the server too, the same way the filter/pins/sunk
  // are above — otherwise it only ever lives in the hook's local state and
  // resets to Off on the next load.
  const setRefreshInterval = (refreshIntervalSeconds: number) => {
    setIntervalSeconds(refreshIntervalSeconds)
    onPrefsChange({ ...prefs, refreshIntervalSeconds })
    fetch('/api/prefs', { method: 'POST', body: JSON.stringify({ refreshIntervalSeconds }), headers: { 'Content-Type': 'application/json' } }).catch(() => {})
  }

  const itemProps = (g: Game): GameItemProps => {
    return {
      game: g,
      priority: priorityOf(g.id),
      onCyclePriority: cyclePriority,
      // A pending lobby has no move to confirm and nothing to note for next
      // round — the opened/dismissed tracking (and the note-prompt popup it
      // drives) is built entirely around "I took my turn, did it register
      // yet", which doesn't apply here. Skipping it means clicking through
      // to check on a lobby doesn't dim it from this list or pop up asking
      // for a note, the way opening a real game would.
      onOpen: g.pending ? () => {} : () => openGame(g.id),
      opponentSlowDays,
      deadlineSoonHours,
      note: notes[g.id],
      onSaveNote: saveNote,
      tableLabel: tableLabels[g.id],
      onSaveTableLabel: saveTableLabel,
      now,
      opened: g.pending ? false : isOpened(g),
      backlogLists: backlogListsOf(g),
      gameTags: gameTagsOfGame(g),
      tournament: tournamentOf(g),
      onShowDetails: setDetailId,
    }
  }

  // Your-turn count in the browser tab, readable without switching to it
  useEffect(() => {
    document.title = myTurnCount > 0 ? `(${myTurnCount}) Board Games Dashboard` : 'Board Games Dashboard'
    return () => { document.title = 'Board Games Dashboard' }
  }, [myTurnCount])

  // The header counts scroll to their section of the page
  const scrollToSection = (id: string) =>
    document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })

  const navRight = (
    <>
      <span className="hidden sm:inline">
        <button onClick={() => scrollToSection('section-my-turn')} className="hover:underline">
          {activeCount}{' '}active
        </button>
        {' '}&nbsp;·&nbsp;{' '}
        {lobbyCount > 0 && (
          <>
            <button onClick={() => scrollToSection('section-lobbies')} className="hover:underline">
              {lobbyCount}{' '}waiting to start
            </button>
            {' '}&nbsp;·&nbsp;{' '}
          </>
        )}
        <button onClick={() => scrollToSection('section-my-turn')} className="text-[var(--accent)] font-medium hover:underline">
          {myTurnCount}{' '}your turn
        </button>
      </span>
      {/* Outside the sm-only span above: "active"/"your turn" are already
          shown elsewhere on a phone (the pill counts, the "YOUR TURN · N"
          label), but this count isn't surfaced anywhere else at all. */}
      {totalMoveCountToday > 0 && (
        <>
          <button
            ref={todayMovesBtnRef}
            onClick={() => setTodayMovesOpen(true)}
            className="text-orange-600 font-medium hover:underline">
            🔥 {totalMoveCountToday}{' '}today
          </button>
          {todayMovesOpen && (
            <TodayMovesPopup games={visible} finishedTodayCount={finishedTodayCount} tableLabels={tableLabels} anchorRef={todayMovesBtnRef} onClose={() => setTodayMovesOpen(false)} />
          )}
        </>
      )}
      <button
        onClick={onManualRefresh ?? onRefresh}
        disabled={isRefreshing}
        className="bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)] disabled:opacity-50 disabled:cursor-not-allowed px-2.5 py-1 rounded-md flex items-center gap-1">
        <span aria-hidden="true" className={isRefreshing ? 'animate-spin inline-block' : ''}>↻</span>
        <span className="hidden sm:inline">Refresh</span>
      </button>
      {/* fixed width + equal-width digits: the countdown changes every second
          and this group is right-aligned, so a width that follows the text
          nudges everything to its left each time the number loses a digit */}
      {intervalSeconds > 0 && (
        <span className="hidden sm:inline-block min-w-[4ch] text-right tabular-nums">{countdown}s</span>
      )}
      {/* The interval itself is a rarely-changed setting, not something
          that needs to compete for space with the actual games on a
          phone — still reachable at sm (tablet) width and up. */}
      <select
        value={intervalSeconds}
        onChange={e => setRefreshInterval(Number(e.target.value))}
        aria-label="Auto-refresh interval"
        className="hidden sm:block bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)] text-xs px-2 py-1 rounded-md cursor-pointer"
      >
        <option value={0}>Off</option>
        <option value={30}>30s</option>
        <option value={60}>1m</option>
        <option value={300}>5m</option>
      </select>
    </>
  )

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <TopNav right={navRight} />
      {/* No top padding here — a `sticky top-0` child still sticks at the
          *padding* edge of its scrolling ancestor, not the true top of the
          scrollport, so any top padding here would leave a gap above the
          stuck bar for whatever's mid-scroll to peek through. The lost top
          padding moves onto the sticky bar below instead, which has nothing
          above it to leave a gap against. */}
      <div className="flex-1 overflow-y-auto px-5 pb-5">
        {/* Sticky, and always the first child of the scrolling div above, for
            the reason in its comment. The platform filter and sort apply to
            every section below (Your turn, Waiting), so keeping this
            reachable without scrolling back up is the point of making it
            sticky at all.

            z-30, not z-10: GameCard's own buttons (pin/sink/note/...)
            are `relative z-10` to clear CoverLink *within their own card*,
            but the card itself has no z-index of its own, so those z-10
            buttons don't get a separate stacking context — they tie this
            bar's z-index and, on a tie, paint order falls back to DOM order,
            which favors the (later) card. On narrow screens, where this bar
            wraps to two lines and so covers more of a scrolled-past card,
            that let a card's icon row poke through the sticky bar on top.

            Padding trimmed to pt-2/pb-1 (was pt-5/pb-2) so this bar's single-
            line height on desktop roughly matches NotePromptPopup's own
            collapsed banner: that banner is `fixed`, not pushed below this
            one, so the two directly overlap when both are showing — close
            enough in height and it reads as one covering the other cleanly;
            far apart and the shorter one leaves a sliver of the taller one
            peeking out underneath, looking cut off rather than covered. */}
        <div className="sticky top-0 z-30 bg-[var(--bg-page)] -mx-5 px-5 pt-2 pb-1 mb-1 flex flex-wrap items-center gap-3 border-b border-[var(--border-default)]">
          {/* Wide enough: the chips scroll sideways rather than push the sort
              controls down. Too narrow for both (phone widths): the min-width
              floor forces the sort controls to wrap to their own line below
              instead of squeezing the chips down to an unreadable sliver. */}
          <div className="flex-1 min-w-[140px]">
            <PlatformFilterChips
              platforms={configuredPlatforms}
              selected={selectedPlatforms}
              onChange={setSelectedPlatforms}
              counts={countByPlatform}
              allCount={visible.length}
              openLinks
            />
          </div>
          <div className="shrink-0"><FilterToolbar prefs={prefs} onChange={onPrefsChange} /></div>
        </div>

        {allTags.length > 0 && (
          <TagFilterChips tags={allTags} selected={tagFilter} onChange={setTagFilter} className="mb-3" />
        )}

        {lastError && cachedAt && (
          <div className="mb-3 text-xs text-amber-600">
            Last refresh failed — showing cache from {timeAgo(cachedAt)}
          </div>
        )}

        {errors.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {errors.map(e => (
              <span key={e.platform} className="text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">
                ⚠ {e.platform} unavailable
              </span>
            ))}
          </div>
        )}

        {showMine && (
          <section id="section-my-turn" className="mb-7 scroll-mt-16">
            <div className="flex items-center gap-3 mb-3">
              {myTurnGames.length > 0 && (
                // A real link, so middle-click / ctrl-click open it in a new tab
                <a
                  href={next.gameUrl}
                  target={openTarget(next)}
                  rel="noopener noreferrer"
                  onClick={openNext}
                  onAuxClick={openNext}
                  title={`Open ${next.gameName}`}
                  className="min-w-0 max-w-[70%] flex items-center gap-1 text-xs font-medium px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]">
                  <span className="truncate">Next: {next.gameName}</span>
                  <span className="shrink-0">▶</span>
                </a>
              )}
              {myTurnGames.length === 0 && (
                // Where Next would be, the same size
                <span className="text-xs font-medium px-3 py-1 rounded-md bg-green-50 text-green-700 border border-green-200">
                  All caught up ✓
                </span>
              )}
              <p className="shrink-0 text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">
                Your turn · {myTurnGames.length}
              </p>
              {onClearOpened && openedMyTurnGames.length > 0 && (
                <button
                  onClick={onClearOpened}
                  title="Stop showing games as opened — they go back to their real, current state"
                  className="ml-auto shrink-0 text-[11px] px-2 py-0.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)]"
                >
                  Clear opened · {openedMyTurnGames.length}
                </button>
              )}
            </div>
            {layout === 'classic' ? (
              myTurnGames.length + openedMyTurnGames.length > 0 && (
                <div ref={myTurnGridRef} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5">
                  {[...myTurnGames, ...openedMyTurnGames].map(g => <GameCard key={g.id} {...itemProps(g)} />)}
                </div>
              )
            ) : (
              priorityTop.length > 0 && (
                <div ref={myTurnGridRef} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {priorityTop.map(g => <GameCard key={g.id} {...itemProps(g)} highlight />)}
                </div>
              )
            )}
          </section>
        )}

        {layout === 'priority' && (priorityRestActive.length + priorityRestWaiting.length + priorityRestOpened.length > 0) && (
          <section className="mb-7">
            {priorityTop.length > 0 && (
              <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)] mb-2">
                Everything else
              </p>
            )}
            {priorityRestActive.length > 0 && (
              <div ref={priorityRestRef} className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2">
                {priorityRestActive.map((game, i) => (
                  <GameCardCompact key={game.id} {...itemProps(game)} rank={priorityTop.length + i + 1} />
                ))}
              </div>
            )}
            {priorityRestWaiting.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[var(--border-default)]">
                <div ref={priorityWaitingRef} className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2">
                  {priorityRestWaiting.map((game, i) => (
                    <GameCardCompact key={game.id} {...itemProps(game)} rank={priorityTop.length + priorityRestActive.length + i + 1} waiting />
                  ))}
                </div>
              </div>
            )}
            {priorityRestOpened.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[var(--border-default)]">
                <div ref={priorityOpenedRef} className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2">
                  {priorityRestOpened.map((game, i) => (
                    <GameCardCompact key={game.id} {...itemProps(game)} rank={priorityTop.length + priorityRestActive.length + priorityRestWaiting.length + i + 1} />
                  ))}
                </div>
              </div>
            )}
            {!waitingExpanded && hiddenWhenCollapsed > 0 && (
              <button onClick={toggleWaiting} className="mt-2 w-full text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] py-1.5 rounded-md border border-dashed border-[var(--border-default)]">
                Show {hiddenWhenCollapsed} more
              </button>
            )}
            {waitingExpanded && hiddenWhenCollapsed > 0 && (
              <div className="flex justify-end mt-2">
                <button onClick={toggleWaiting} className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Show fewer
                </button>
              </div>
            )}
          </section>
        )}

        {gmSuggestions.length > 0 && (
          <div className="mb-7 flex flex-col gap-2">
            {gmSuggestions.map(({ item, running }) => (
              <GmSuggestion key={item.id} item={item} running={running} />
            ))}
          </div>
        )}

        {favoriteSuggestions.length > 0 && (
          <div className="mb-7 flex flex-col gap-2">
            {favoriteSuggestions.map(item => (
              <FavoriteSuggestion key={item.id} item={item} onDismiss={() => backlog.toggle(item.id, 'favorite')} />
            ))}
          </div>
        )}

        {wildcard.item && wildcard.mode && (
          <WildcardSuggestion item={wildcard.item} mode={wildcard.mode} onDismiss={wildcard.dismiss} />
        )}

        {suggestion ? (
          <BacklogSuggestion item={suggestion} verdict={verdict} className="mb-7" onRemove={() => backlog.remove(suggestion.id)} />
        ) : (
          <div className="mb-7 px-3 py-2 rounded-lg border border-dashed border-[var(--border-dashed)] text-xs text-[var(--text-secondary)]">
            <VerdictText verdict={verdict} />
          </div>
        )}

        {/* Independent of the classic/priority split above — a lobby
            waiting for players is a different concept from either, not
            something that should only show up in one layout. It's also
            independent of the My turn/Waiting filter: it isn't anyone's
            turn yet, so hiding it under "My turn" just made a table you
            yourself opened, waiting on other people to join, disappear. */}
        {pendingGames.length > 0 && (
          <section id="section-lobbies" className="mb-7 scroll-mt-16">
            <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)] mb-2">
              Waiting to start · {pendingGames.length}
            </p>
            <div ref={pendingListRef} className="flex flex-col gap-1.5">
              {pendingGames.map(g => <GameRow key={g.id} {...itemProps(g)} />)}
            </div>
          </section>
        )}

        {layout === 'classic' && showWaiting && waitingGames.length > 0 && (
          <section>
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="text-[11px] font-semibold uppercase tracking-[.08em] text-[var(--text-tertiary)]">
                Waiting for others · {waitingGames.length}
              </p>
              {waitingExpanded && hiddenWhenCollapsed > 0 && (
                <button onClick={toggleWaiting} className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                  Show fewer
                </button>
              )}
            </div>
            <div ref={waitingListRef} className="flex flex-col gap-1.5">
              {shownWaiting.map(g => <GameRow key={g.id} {...itemProps(g)} />)}
            </div>
            {!waitingExpanded && hiddenWhenCollapsed > 0 && (
              <button onClick={toggleWaiting} className="mt-2 w-full text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] py-1.5 rounded-md border border-dashed border-[var(--border-default)]">
                Show {hiddenWhenCollapsed} more
              </button>
            )}
          </section>
        )}
      </div>

      {detailGame && (() => {
        const p = itemProps(detailGame)
        const title = detailGame.gameType || detailGame.gameName
        return (
          <GameDetailPanel
            game={detailGame}
            onClose={() => setDetailId(null)}
            onOpen={p.onOpen}
            priority={p.priority}
            onCyclePriority={p.onCyclePriority}
            note={p.note}
            onSaveNote={p.onSaveNote}
            tableLabel={p.tableLabel}
            onSaveTableLabel={p.onSaveTableLabel}
            now={now}
            opponentSlowDays={opponentSlowDays}
            deadlineSoonHours={deadlineSoonHours}
            tournament={p.tournament}
            backlogLists={p.backlogLists}
            onToggleBacklogList={list => backlog.toggleOrAdd({ platform: detailGame.platform, gameName: title, gameUrl: detailGame.gameUrl, list })}
            backlogBusy={backlog.isAdding(detailGame.platform, title)}
            gameTags={p.gameTags}
            allTags={allTags}
            onSaveTags={tags => gameTags.saveTags(detailGame.platform, title, tags)}
            siblings={games.filter(g => g.id !== detailGame.id && !g.pending && g.platform === detailGame.platform && (g.gameType || g.gameName) === title)}
            tableLabels={tableLabels}
            onSelectGame={setDetailId}
          />
        )
      })()}
    </div>
  )
}

function FavoriteSuggestion({ item, onDismiss }: { item: BacklogItem; onDismiss: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-amber-300 bg-amber-50">
      <span className="shrink-0 text-amber-500" aria-hidden="true">★</span>
      <span className="hidden sm:inline text-xs text-amber-700">No game running in your favorite:</span>
      <span title={PLATFORM_LABELS[item.platform]} className={`shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-px rounded-full ${BADGE_COLORS[item.platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
        {PLATFORM_SHORT_LABELS[item.platform]}
      </span>
      <span className="text-sm font-medium text-[var(--text-primary)] truncate flex-1 min-w-0">{item.gameName}</span>
      <InviteAgainButton platform={item.platform} gameName={item.gameName} url={item.playUrl} />
      <a
        href={item.playUrl}
        target={item.platform === 'bga' ? '_self' : '_blank'}
        rel="noopener noreferrer"
        className="shrink-0 text-xs font-medium px-3 py-1 rounded-md bg-amber-500 text-white hover:bg-amber-600">
        Play ↗
      </a>
      <button
        onClick={onDismiss}
        title="Remove from favorites"
        aria-label={`Remove ${item.gameName} from favorites`}
        className="shrink-0 text-xs text-amber-400 hover:text-red-500 px-1"
      >
        ✕
      </button>
      <NextGameNotes platform={item.platform} gameName={item.gameName} className="w-full" />
    </div>
  )
}

// Styled distinctly from Favorite (indigo, the app's own accent color,
// solid border instead of dashed) — this is meant to read as more
// prominent, not just another variant of the same nudge.
function GmSuggestion({ item, running }: { item: BacklogItem; running: number }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-[var(--accent)] bg-[var(--accent-tint)]">
      <span className="shrink-0 text-[var(--accent)]" aria-hidden="true">⇶</span>
      <span className="hidden sm:inline text-xs font-medium text-[var(--accent-hover)]">GM · running {running} of {item.parallelTarget}:</span>
      <span className="sm:hidden text-xs font-medium text-[var(--accent-hover)] tabular-nums">GM {running}/{item.parallelTarget}</span>
      <span title={PLATFORM_LABELS[item.platform]} className={`shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-px rounded-full ${BADGE_COLORS[item.platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
        {PLATFORM_SHORT_LABELS[item.platform]}
      </span>
      <span className="text-sm font-medium text-[var(--text-primary)] truncate flex-1 min-w-0">{item.gameName}</span>
      <InviteAgainButton platform={item.platform} gameName={item.gameName} url={item.playUrl} />
      <a
        href={item.playUrl}
        target={item.platform === 'bga' ? '_self' : '_blank'}
        rel="noopener noreferrer"
        className="shrink-0 text-xs font-medium px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]">
        Start another ↗
      </a>
      <NextGameNotes platform={item.platform} gameName={item.gameName} className="w-full" />
    </div>
  )
}

function WildcardSuggestion({ item, mode, onDismiss }: { item: BacklogItem; mode: WildcardMode; onDismiss: () => void }) {
  return (
    <div data-testid="wildcard-suggestion" className="mb-3 flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-[var(--accent)] bg-[var(--accent-tint)]">
      <span className="text-xs font-medium text-[var(--accent-hover)]" title={WILDCARD_HINTS[mode]}>
        🎲 Lately mostly top picks. Wildcard · {WILDCARD_LABELS[mode]}:
      </span>
      <span title={PLATFORM_LABELS[item.platform]} className={`shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-px rounded-full ${BADGE_COLORS[item.platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
        {PLATFORM_SHORT_LABELS[item.platform]}
      </span>
      <span className="text-sm font-medium text-[var(--text-primary)] truncate flex-1 min-w-0">{item.gameName}</span>
      <InviteAgainButton platform={item.platform} gameName={item.gameName} url={item.playUrl} />
      <a
        href={item.playUrl}
        target={item.platform === 'bga' ? '_self' : '_blank'}
        rel="noopener noreferrer"
        className="shrink-0 text-xs font-medium px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]">
        Play ↗
      </a>
      <button
        onClick={onDismiss}
        title="Not today"
        aria-label="Dismiss the wildcard for today"
        className="shrink-0 text-xs text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] px-1"
      >
        ✕
      </button>
      <NextGameNotes platform={item.platform} gameName={item.gameName} className="w-full" />
    </div>
  )
}

// The capacity verdict, with its "Set a limit" tail turned into a link to /pace
function VerdictText({ verdict }: { verdict: CapacityVerdict }) {
  if (!verdict.needsLimit) return <span>{verdict.text}</span>
  return (
    <span>
      {verdict.text.slice(0, -SET_A_LIMIT.length)}
      <Link href="/pace" className="underline hover:text-[var(--text-primary)]">{SET_A_LIMIT}</Link>
    </span>
  )
}

function BacklogSuggestion({ item, verdict, className, onRemove }: { item: BacklogItem; verdict: CapacityVerdict; className: string; onRemove: () => void }) {
  return (
    <div className={`${className} px-3 py-2 rounded-lg border border-dashed border-[var(--accent-border-hover)] bg-[var(--accent-tint-alt)]`}>
      {/* Shown on a phone too — whether there's room for another game is the
          thing to know before picking one from the backlog. On its own line so
          it never squeezes the suggested game's name off a phone screen. */}
      <div data-testid="suggestion-verdict" className="mb-1 text-xs text-[var(--text-secondary)]">
        <VerdictText verdict={verdict} />
      </div>
      <div data-testid="suggestion-row" className="flex items-center gap-2 min-w-0">
        <span className="shrink-0 text-xs text-[var(--text-secondary)]">Next:</span>
        <span title={PLATFORM_LABELS[item.platform]} className={`shrink-0 text-[10px] font-bold uppercase tracking-wide px-1.5 py-px rounded-full ${BADGE_COLORS[item.platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
          {PLATFORM_SHORT_LABELS[item.platform]}
        </span>
        <span className="text-sm font-medium text-[var(--text-primary)] truncate flex-1 min-w-0">{item.gameName}</span>
        <InviteAgainButton platform={item.platform} gameName={item.gameName} url={item.playUrl} />
        <a
          href={item.playUrl}
          target={item.platform === 'bga' ? '_self' : '_blank'}
          rel="noopener noreferrer"
          className="shrink-0 text-xs font-medium px-3 py-1 rounded-md bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]">
          Play ↗
        </a>
        <button
          onClick={onRemove}
          title="Remove from backlog"
          aria-label={`Remove ${item.gameName} from backlog`}
          className="shrink-0 text-xs text-[var(--text-tertiary)] hover:text-red-500 px-1"
        >
          ✕
        </button>
      </div>
      <NextGameNotes platform={item.platform} gameName={item.gameName} className="mt-1.5" />
    </div>
  )
}
