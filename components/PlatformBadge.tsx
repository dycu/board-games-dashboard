import { Platform, PLATFORM_LABELS, PLATFORM_SHORT_LABELS } from '@/lib/types'
import { BADGE_COLORS } from '@/lib/platform-colors'

export const BADGE_FALLBACK = 'bg-[var(--bg-muted)] text-[var(--text-secondary)]'

// The platform's short name as a coloured pill, for list rows on the Backlog page
export default function PlatformBadge({ platform }: { platform: Platform }) {
  return (
    <span title={PLATFORM_LABELS[platform]} className={`shrink-0 text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${BADGE_COLORS[platform] ?? BADGE_FALLBACK}`}>
      {PLATFORM_SHORT_LABELS[platform]}
    </span>
  )
}
