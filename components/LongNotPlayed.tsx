'use client'
import { useState } from 'react'
import { LongNotPlayedRow } from '@/lib/backlog/longNotPlayed'
import PlatformBadge from './PlatformBadge'
import TierBadge from './TierBadge'
import { SMALL_BUTTON } from './GameLink'
import Pagination, { usePagination } from './Pagination'

const fmtDate = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

function note(row: LongNotPlayedRow): string {
  const plays = `${row.plays} ${row.plays === 1 ? 'play' : 'plays'}`
  // Plays without a date: counted by the site's lifetime total, but older than the fetched history
  if (!row.lastPlayedAt) return row.plays > 0 ? `${plays} · not in recent history` : 'no history'
  return `last played ${fmtDate(row.lastPlayedAt)} · ${plays}`
}

// Favourite games that haven't been played in a while, so they don't get
// forgotten — each can be queued, put off for a month or dismissed for good.
// Games dismissed for good stay reachable under "Hidden" in case of a change of heart.
export default function LongNotPlayed({ rows, hiddenForever, onPlay, onSnooze, onNever, onRestore }: {
  rows: LongNotPlayedRow[]
  hiddenForever: { key: string; name: string }[]
  onPlay: (row: LongNotPlayedRow) => void
  onSnooze: (row: LongNotPlayedRow) => void
  onNever: (row: LongNotPlayedRow) => void
  onRestore: (key: string) => void
}) {
  const [showHidden, setShowHidden] = useState(false)
  const paging = usePagination(rows, 10, 'long-not-played')

  // No heading or card of its own: it is a tab of the Add games panel, which names it
  return (
    <div className="min-w-0" data-testid="long-not-played">
      <p className="text-xs text-[var(--text-tertiary)] mb-2">Top picks untouched 30+ days, Great 60+</p>
      {rows.length === 0 && (
        <p className="text-xs text-[var(--text-tertiary)] mt-2">Nothing long unplayed for the chosen sites and tag</p>
      )}
      {rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-[var(--border-subtle)]">
          {paging.pageItems.map(row => (
            <li key={row.key} className="flex flex-wrap items-center gap-2 py-2">
              <PlatformBadge platform={row.platform} />
              <div className="min-w-[140px] flex-1">
                <p className="flex items-center gap-1.5">
                  <span className="text-sm text-[var(--text-primary)] truncate">{row.gameName}</span>
                  <TierBadge tier={row.tier} />
                </p>
                <p className="text-xs text-[var(--text-tertiary)]">{note(row)}</p>
              </div>
              <div className="shrink-0 flex items-center gap-2 ml-auto">
                <button onClick={() => onPlay(row)} title="Add to the Play list" className={SMALL_BUTTON}>+ Play</button>
                <button onClick={() => onSnooze(row)} title="Remind me again in 30 days" className={SMALL_BUTTON}>Not now</button>
                <button onClick={() => onNever(row)} title="Never suggest this game here again" className={SMALL_BUTTON}>Don’t remind</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination pagination={paging} label="Long not played" className="mt-3" />
      {hiddenForever.length > 0 && (
        <div className="mt-2">
          <button
            onClick={() => setShowHidden(s => !s)}
            aria-expanded={showHidden}
            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Hidden ({hiddenForever.length}) {showHidden ? '▴' : '▾'}
          </button>
          {showHidden && (
            <ul className="mt-1 flex flex-col divide-y divide-[var(--border-subtle)]">
              {hiddenForever.map(h => (
                <li key={h.key} className="flex items-center gap-2 py-1.5">
                  <span className="flex-1 min-w-0 truncate text-sm text-[var(--text-secondary)]">{h.name}</span>
                  <button onClick={() => onRestore(h.key)} className={SMALL_BUTTON}>Restore</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
