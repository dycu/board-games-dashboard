'use client'
import { useEffect } from 'react'
import { Tier, TIER_LABELS, RatedGame } from '@/lib/ranking/rating'
import TierBadge from './TierBadge'

// Every game of one place (games the duels can't tell apart), alphabetical since
// they have no order among themselves. Opens over the after-game panel, so its
// backdrop click and Escape must close only this popup.
export default function PlaceGamesPopup({ title, tier, games, nameOf, onClose }: {
  title: string // e.g. "Place 2 of 6"
  tier?: Tier
  games: RatedGame[]
  nameOf: (key: string) => string
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation() // the panel under it listens for Escape too
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const sorted = [...games].sort((a, b) => nameOf(a.key).localeCompare(nameOf(b.key)))
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
      onClick={e => { e.stopPropagation(); onClose() }}
      data-testid="place-games-popup"
    >
      <div
        role="dialog"
        aria-label={`${title}${tier ? ` in ${TIER_LABELS[tier]}` : ''}`}
        className="w-full sm:max-w-md max-h-[75vh] flex flex-col rounded-t-xl sm:rounded-xl bg-[var(--bg-surface)] border border-[var(--border-default)] shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-4 py-3 border-b border-[var(--border-default)]">
          {tier && <TierBadge tier={tier} />}
          <span className="text-sm font-semibold text-[var(--text-primary)]">{title}</span>
          <span className="text-xs text-[var(--text-tertiary)]">{sorted.length} {sorted.length === 1 ? 'game' : 'games'} · ★ {sorted[0]?.score.toFixed(1)}</span>
          <button onClick={onClose} aria-label="Close" className="ml-auto text-[var(--text-tertiary)] hover:text-[var(--text-primary)] px-1">✕</button>
        </div>
        <p className="px-4 pt-2 text-[11px] text-[var(--text-tertiary)]">The duels can&apos;t tell these apart yet, so they are listed alphabetically and share a score.</p>
        <ul className="overflow-y-auto px-2 py-2 flex flex-col">
          {sorted.map(g => (
            <li key={g.key} className="px-2 py-1 text-xs text-[var(--text-primary)] truncate">{nameOf(g.key)}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}
