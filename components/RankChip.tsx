import type { RankInfo } from '@/hooks/useRankLookup'
import TierBadge from './TierBadge'
import { bandLabel } from '@/lib/ranking/rating'

// A game's tier and ★ score from my ranking, small enough for a list row. Renders
// nothing for a game that isn't ranked (never finished, so there is nothing to show).
export default function RankChip({ info }: { info?: RankInfo }) {
  if (!info) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1" data-testid="rank-chip">
      {info.tier && <TierBadge tier={info.tier} />}
      <span className="text-[11px] font-medium tabular-nums text-[var(--text-secondary)]" title={`Score from your pairwise ranking (1–10) · ${bandLabel(info)}`}>★ {info.score.toFixed(1)}</span>
    </span>
  )
}
