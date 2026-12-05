'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Platform, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'
import { gameHistoryHref } from '@/lib/gameStats'
import type { StartedRow } from '@/lib/startedGames/view'
import GameLink from './GameLink'
import { GameTagBadge, PlayerNames, TableLabelEditor } from './GameCard'
import Pagination, { usePagination } from './Pagination'

const PAGE_SIZE = 20

// "today 14:32", "yesterday 09:10", "3 Dec 18:45" — when the dashboard noticed it
export function startedLabel(iso: string, now = new Date()): string {
  const at = new Date(iso)
  const time = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((dayStart(now) - dayStart(at)) / 86_400_000)
  if (days === 0) return `today ${time}`
  if (days === 1) return `yesterday ${time}`
  return `${at.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`
}

// The rows already narrowed to the History page's period, platforms, filters and
// search (see startedInView); the part of the page that is the list, in the same
// column as the finished games. The sites rarely say when a table started, so a
// row is mostly when the dashboard noticed, which only goes back to when it began
// recording; for the running games a site does date (BGA, Boardgamers, 18xx,
// Hansa, BoardTogether, TableTapas) the site's own time is used too.
export default function RecentlyStarted({ rows, anyRecorded, tagsOf, tableLabels, onSaveTableLabel }: {
  rows: StartedRow[]
  anyRecorded: boolean // false: nothing was ever recorded, so an empty list needs explaining
  tagsOf: (g: { platform: Platform; gameType?: string; gameName: string }) => string[]
  // A short label of my own for the game ("the Friday one"), the same as on the Active tab
  tableLabels: Record<string, string>
  onSaveTableLabel: (id: string, text: string) => void
}) {
  const [onlyWaiting, setOnlyWaiting] = useState(false)
  const list = onlyWaiting ? rows.filter(g => g.wasWaiting) : rows
  const paging = usePagination(list, PAGE_SIZE, `${onlyWaiting}|${rows.length}`)

  return (
    <div>
      {rows.some(g => g.wasWaiting) && (
        <div className="mb-2">
          <button
            onClick={() => setOnlyWaiting(w => !w)}
            aria-pressed={onlyWaiting}
            title="Only games that were waiting for players when they were last seen"
            className={`shrink-0 whitespace-nowrap text-[11px] font-semibold px-2 py-0.5 rounded-full transition-colors
              ${onlyWaiting ? 'bg-[var(--text-primary)] text-[var(--bg-surface)]' : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)]'}`}>
            Were waiting
          </button>
        </div>
      )}
      {list.length === 0 ? (
        <div className="text-center py-12 text-xs text-[var(--text-tertiary)]">
          {!anyRecorded
            ? 'No starts recorded yet. From now on, every lobby that fills up and begins — and every game that shows up running — is listed here with when it was noticed.'
            : 'Nothing started in this period.'}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {paging.pageItems.map(g => (
            <div key={g.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2 px-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <div className="flex items-center gap-3 min-w-[160px] flex-1">
                <span title={PLATFORM_LABELS[g.platform]} className={`shrink-0 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${BADGE_COLORS[g.platform] ?? 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'}`}>
                  {PLATFORM_SHORT_LABELS[g.platform]}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    {/* Its history page is where the game's descriptive tags are added */}
                    <Link href={gameHistoryHref(g)} title="All your games of it — tag it there" className="text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline">{g.gameName}</Link>
                    <GameTagBadge tags={tagsOf(g)} small />
                    <TableLabelEditor game={g} label={tableLabels[g.id]} onSaveLabel={onSaveTableLabel} />
                    {g.wasWaiting && <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent-tint)] text-[var(--accent)]">was waiting</span>}
                  </div>
                  <p className="text-xs text-[var(--text-tertiary)]" title={new Date(g.at).toLocaleString()}>
                    {g.created ? 'created' : 'started'} {startedLabel(g.at)}
                  </p>
                  {g.players && g.players.length > 0 && (
                    <p className="text-xs text-[var(--text-tertiary)] whitespace-normal break-words">
                      with <PlayerNames platform={g.platform} names={g.players} avatars={g.playerAvatars} />
                    </p>
                  )}
                </div>
              </div>
              <div className="w-full flex flex-wrap items-center gap-x-2 gap-y-1">
                <GameLink url={g.gameUrl} platform={g.platform} />
              </div>
            </div>
          ))}
        </div>
      )}
      <Pagination pagination={paging} label="Started games" className="mt-4" />
    </div>
  )
}
