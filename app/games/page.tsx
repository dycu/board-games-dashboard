'use client'
import { Fragment, useMemo, useState } from 'react'
import { Platform, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'
import { useBacklog } from '@/hooks/useBacklog'
import { useFinishedGamesData } from '@/hooks/useFinishedGamesData'
import { useBgaPlayTotals, totalsOf } from '@/hooks/useBgaPlayTotals'
import { useActiveSnapshot } from '@/hooks/useActiveSnapshot'
import { aggregatePlayed, playedKey, playedNote, sortPlayed, PlayedGame, PlayedSort } from '@/lib/backlog/played'
import { usePlayedGames } from '@/hooks/usePlayedGames'
import { useRanking } from '@/hooks/useRanking'
import { useGameTagsContext } from '@/components/GameTagsProvider'
import { gameTagsOf, allGameTags } from '@/lib/gameTags/match'
import TopNav from '@/components/TopNav'
import PlatformFilterChips from '@/components/PlatformFilterChips'
import TagFilterChips from '@/components/TagFilterChips'
import TagEditor from '@/components/TagEditor'
import Link from 'next/link'
import { gameHistoryHref } from '@/lib/gameStats'
import BacklogListChips from '@/components/BacklogListChips'
import TierBadge from '@/components/TierBadge'
import { Tier, TIERS, TIER_LABELS, Band } from '@/lib/ranking/rating'
import Pagination, { usePagination } from '@/components/Pagination'

const BADGE_FALLBACK = 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'

type GamesSort = PlayedSort | 'score'
const SORTS: [GamesSort, string][] = [['recent', 'Recent'], ['most', 'Most played'], ['least', 'Least played'], ['name', 'A–Z'], ['score', 'Score']]

const pill = (active: boolean) => `text-xs px-3 py-1 rounded-full font-medium transition-colors
  ${active ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:bg-[var(--bg-muted-hover)]'}`

function Badge({ platform }: { platform: Platform }) {
  return (
    <span title={PLATFORM_LABELS[platform]} className={`shrink-0 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${BADGE_COLORS[platform] ?? BADGE_FALLBACK}`}>
      {PLATFORM_SHORT_LABELS[platform]}
    </span>
  )
}

// Every title that's active, finished or in the backlog, merged into one
// list — a backlog-only title (added to Learn/Solo/etc. but never actually
// played yet) has no entry from aggregatePlayed alone, so it's added here
// with zero plays rather than being left off a page whose whole point is
// "every game, so I can tag all of them in one pass".
function useAllGames(): PlayedGame[] {
  const backlog = useBacklog()
  const finished = useFinishedGamesData()
  const bgaTotals = useBgaPlayTotals()
  const activeGames = useActiveSnapshot() // running now, from the server: the same on every device

  return useMemo(() => {
    const played = aggregatePlayed(activeGames ?? [], finished.data?.games ?? [], totalsOf(bgaTotals))
    const playedKeys = new Set(played.map(playedKey))
    const backlogOnly: PlayedGame[] = (backlog.items ?? [])
      .filter(item => !playedKeys.has(playedKey(item)))
      .map(item => ({ platform: item.platform, gameName: item.gameName, gameUrl: item.playUrl, plays: 0, playingNow: 0, lastPlayedAt: null }))
    return [...played, ...backlogOnly]
  }, [backlog.items, activeGames, finished.data, bgaTotals])
}

export default function GamesPage() {
  const backlog = useBacklog()
  const finished = useFinishedGamesData()
  const gameTags = useGameTagsContext()
  const games = useAllGames()
  // Scores are ranked among played games only, the same set the Rank page uses
  const rankedKeys = usePlayedGames().games.map(playedKey)
  const ranking = useRanking(rankedKeys)

  const [search, setSearch] = useState('')
  const [platformFilter, setPlatformFilter] = useState<Platform[] | null>(null)
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [untaggedOnly, setUntaggedOnly] = useState(false)
  const [sort, setSort] = useState<GamesSort>('name')
  const [tierFilter, setTierFilter] = useState<Tier | 'none' | null>(null) // null = every tier

  const platformsPresent = Object.keys(PLATFORM_LABELS) as Platform[] // every site, fixed order
  const selectedPlatforms = platformFilter ?? platformsPresent
  const allTags = useMemo(() => allGameTags(gameTags.byPlatform), [gameTags.byPlatform])

  const q = search.trim().toLowerCase()
  const scoreOf = (g: PlayedGame) => ranking.byKey.get(playedKey(g))?.score ?? null
  const tierOf = (g: PlayedGame): Tier | undefined => ranking.tiers[playedKey(g)]
  const visible = useMemo(() => {
    const filtered = games
    .filter(g => selectedPlatforms.includes(g.platform))
    .filter(g => !q || g.gameName.toLowerCase().includes(q))
    .filter(g => tierFilter === null || (tierFilter === 'none' ? !tierOf(g) : tierOf(g) === tierFilter))
    .filter(g => {
      const tags = gameTagsOf(gameTags.byPlatform, g.platform, g.gameName)
      if (untaggedOnly) return tags.length === 0
      return !tagFilter || tags.includes(tagFilter)
    })
    if (sort !== 'score') return sortPlayed(filtered, sort)
    // In the Rank tab's order, so the games of one place stay together (each place is listed under
    // a header, alphabetically inside it); games with no rating last, A–Z
    const placeOf = (g: PlayedGame) => { const r = ranking.byKey.get(playedKey(g)); return r ? (r.band?.first ?? r.rank) : Infinity }
    return sortPlayed(filtered, 'name').sort((a, b) => placeOf(a) - placeOf(b))
  },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [games, selectedPlatforms, q, untaggedOnly, tagFilter, tierFilter, gameTags.byPlatform, sort, ranking.byKey, ranking.tiers])
  const paging = usePagination(visible, 50, `${q}|${sort}|${tagFilter}|${tierFilter}|${untaggedOnly}|${selectedPlatforms.join(',')}`)

  // The group a game belongs to when sorted by Score: its place in its tier, as on the Rank tab
  const placeGroup = (g: PlayedGame): { id: string; tier?: Tier; band?: Band; rated: boolean } => {
    const r = ranking.byKey.get(playedKey(g))
    if (!r) return { id: 'unrated', rated: false }
    return { id: `${r.tier ?? 'none'}:${r.band?.index ?? 'none'}`, tier: r.tier, band: r.band, rated: true }
  }
  const loading = backlog.items === null && !finished.data && finished.isLoading

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <TopNav right={<span className="hidden sm:inline">{games.length} games</span>} />
      <div className="flex-1 overflow-y-auto p-5 max-w-3xl mx-auto w-full">
        {backlog.error && <p className="mb-3 text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">⚠ {backlog.error}</p>}
        {finished.lastError && <p className="mb-3 text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">⚠ Failed to load finished games: {finished.lastError}</p>}
        {gameTags.error && <p className="mb-3 text-xs bg-red-100 text-red-600 px-2 py-1 rounded-md">⚠ Failed to load tags: {gameTags.error}</p>}

        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={`Filter ${games.length} games…`}
          className="w-full text-xs bg-[var(--bg-surface)] border border-[var(--border-default)] rounded px-2 py-1.5 mb-2 placeholder:text-[var(--text-tertiary)]"
        />
        <PlatformFilterChips platforms={platformsPresent} selected={selectedPlatforms} onChange={setPlatformFilter} className="mb-2" />
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          {SORTS.map(([key, label]) => (
            <button key={key} onClick={() => setSort(key)} className={pill(sort === key)}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 mb-2" role="group" aria-label="Filter by tier">
          <span className="text-xs text-[var(--text-tertiary)] mr-0.5">Tier</span>
          <button onClick={() => setTierFilter(null)} aria-pressed={tierFilter === null} className={pill(tierFilter === null)}>All</button>
          {TIERS.map(t => (
            <button key={t} onClick={() => setTierFilter(t)} aria-pressed={tierFilter === t} className={pill(tierFilter === t)}>{TIER_LABELS[t]}</button>
          ))}
          <button onClick={() => setTierFilter('none')} aria-pressed={tierFilter === 'none'} className={pill(tierFilter === 'none')}>Not ranked</button>
        </div>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <TagFilterChips tags={allTags} selected={tagFilter} onChange={t => { setTagFilter(t); if (t) setUntaggedOnly(false) }} />
          <label className="ml-auto flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={untaggedOnly}
              onChange={e => { setUntaggedOnly(e.target.checked); if (e.target.checked) setTagFilter(null) }}
            />
            Untagged only
          </label>
        </div>

        {loading ? (
          <p className="text-sm text-[var(--text-tertiary)] text-center py-8">Loading…</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-[var(--text-tertiary)] text-center py-8">No games match</p>
        ) : (
          <>
          <ul className="flex flex-col divide-y divide-[var(--border-subtle)]">
            {paging.pageItems.map((g, i) => {
              const group = placeGroup(g)
              const header = sort === 'score' && (i === 0 || placeGroup(paging.pageItems[i - 1]).id !== group.id)
              return (
              <Fragment key={playedKey(g)}>
              {header && (
                <li role="presentation" data-testid="games-place" className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-3 pb-1 text-xs text-[var(--text-secondary)]">
                  {!group.rated ? (
                    <span className="text-[var(--text-tertiary)]">Not ranked</span>
                  ) : (
                    <>
                      {group.tier && <TierBadge tier={group.tier} />}
                      {group.band ? (
                        <>
                          <b className="text-[var(--text-primary)]">Place {group.band.index} of {group.band.count}</b>
                          <span>{group.band.size === 1 ? `rank #${group.band.first}` : `${group.band.size} games, ranks ≈ #${group.band.first}–#${group.band.last}`}</span>
                          <span className="tabular-nums">★ {scoreOf(g)!.toFixed(1)}</span>
                        </>
                      ) : (
                        <span className="text-[var(--text-tertiary)]">no duels yet</span>
                      )}
                    </>
                  )}
                </li>
              )}
              <li className="flex flex-wrap items-center gap-2 py-2.5">
                <Badge platform={g.platform} />
                <div className="min-w-[140px] flex-1">
                  {/* The name opens the game's details (its history page, where tags and
                      the games of it are) — no separate 🕘 to find */}
                  <p className="text-sm text-[var(--text-primary)] truncate">
                    <Link href={gameHistoryHref(g)} title="Your history of this game" className="hover:text-[var(--accent)] hover:underline">{g.gameName}</Link>
                  </p>
                  <p className="text-xs text-[var(--text-tertiary)]">{playedNote(g)}</p>
                </div>
                {tierOf(g) && <TierBadge tier={tierOf(g)!} />}
                {scoreOf(g) !== null && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[var(--bg-muted)] text-[var(--text-primary)] border border-[var(--border-default)]" title="Score from your pairwise ranking (Rank tab)">
                    ★ {scoreOf(g)!.toFixed(1)}
                  </span>
                )}
                {backlog.items && (
                  <BacklogListChips
                    lists={backlog.listsFor(g.platform, g.gameName)}
                    disabled={backlog.isAdding(g.platform, g.gameName)}
                    gameName={g.gameName}
                    onToggle={list => backlog.toggleOrAdd({ platform: g.platform, gameName: g.gameName, gameUrl: g.gameUrl, list })}
                  />
                )}
                <TagEditor
                  tags={gameTagsOf(gameTags.byPlatform, g.platform, g.gameName)}
                  suggestions={allTags}
                  onSave={tags => gameTags.saveTags(g.platform, g.gameName, tags)}
                />
              </li>
              </Fragment>
              )
            })}
          </ul>
          <Pagination pagination={paging} label="Games" className="mt-4" />
          </>
        )}
      </div>
    </div>
  )
}
