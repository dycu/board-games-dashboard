'use client'
import { Tier, TIERS, TIER_LABELS, TIER_SHORT } from '@/lib/ranking/rating'

export const TIER_STYLE: Record<Tier, string> = {
  top: 'bg-amber-50 text-amber-700 border-amber-200',
  great: 'bg-green-50 text-green-700 border-green-200',
  good: 'bg-sky-50 text-sky-700 border-sky-200',
  okay: 'bg-[var(--bg-muted)] text-[var(--text-secondary)] border-[var(--border-default)]',
}

// A game's tier as a small coloured badge. With `onChange` it is a select, so a
// tier can be changed right where it is shown.
export default function TierBadge({ tier, onChange, gameName }: { tier: Tier; onChange?: (tier: Tier) => void; gameName?: string }) {
  const style = `shrink-0 text-[10px] font-semibold rounded-full border px-2 py-px ${TIER_STYLE[tier]}`
  if (!onChange) return <span className={style} title={`Tier: ${TIER_LABELS[tier]}`}>{TIER_SHORT[tier]}</span>
  return (
    <select
      value={tier}
      onChange={e => onChange(e.target.value as Tier)}
      aria-label={gameName ? `Tier of ${gameName}` : 'Tier'}
      title="Change this game's tier"
      className={`${style} cursor-pointer appearance-none text-center`}
    >
      {TIERS.map(t => <option key={t} value={t}>{TIER_LABELS[t]}</option>)}
    </select>
  )
}
