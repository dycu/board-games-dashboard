'use client'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { version } from '@/package.json'
import { useRankingAttention } from '@/components/RankingAttentionProvider'
import { attentionMessage } from '@/lib/ranking/attention'

const TABS = [
  { href: '/', label: 'Active', shortLabel: 'Active' },
  { href: '/overview', label: 'History', shortLabel: 'History' },
  { href: '/tournaments', label: 'Tournaments', shortLabel: 'Tourney' },
  { href: '/players', label: 'Players', shortLabel: 'Players' },
  { href: '/games', label: 'Games', shortLabel: 'Games' },
  { href: '/backlog', label: 'Backlog', shortLabel: 'Backlog' },
  { href: '/rank', label: 'Rank', shortLabel: 'Rank' },
  { href: '/pace', label: 'Pace', shortLabel: 'Pace' },
  { href: '/search', label: 'Find a Game', shortLabel: 'Find' },
  { href: '/setup', label: 'Settings', shortLabel: 'Settings' },
]

export default function TopNav({ right }: { right?: React.ReactNode }) {
  const path = usePathname()
  const { attention } = useRankingAttention()
  const rankHint = attention ? attentionMessage(attention) : null
  const activeRef = useRef<HTMLAnchorElement>(null)
  // With ten tabs the row scrolls sideways on a phone, so the current one is
  // brought into view instead of sitting off-screen
  useEffect(() => { activeRef.current?.scrollIntoView?.({ inline: 'center', block: 'nearest' }) }, [path])
  return (
    <nav id="app-top-nav" className="bg-[var(--bg-surface)] border-b border-[var(--border-default)] px-3 sm:px-5 flex flex-col sm:flex-row sm:items-center sm:justify-between sm:h-11 shrink-0">
      {/* min-w-0 lets the tab row shrink and scroll on its own instead of
          pushing the right-hand controls onto a second line */}
      <div className="flex items-center overflow-x-auto [scrollbar-width:none] h-11 min-w-0 sm:flex-1">
        {/* A quiet "is this the build I just pushed?" check — small enough
            to not compete with the tabs for attention or space, but visible
            without opening devtools. Reads package.json's version, which
            this repo already bumps on essentially every commit. */}
        <span className="flex items-baseline gap-1 pr-2 sm:pr-4 mr-2 sm:mr-3 border-r border-[var(--border-default)] shrink-0" title={`Build v${version}`}>
          <span className="text-sm font-semibold text-[var(--text-primary)]">🎲</span>
          <span className="text-[9px] text-[var(--text-tertiary)]">v{version}</span>
        </span>
        {TABS.map(t => {
          const active = path === t.href || (t.href === '/overview' && !!path?.startsWith('/history'))
          return (
          <Link
            key={t.href}
            ref={active ? activeRef : undefined}
            href={t.href}
            aria-label={t.label}
            className={`text-sm px-1.5 sm:px-2 lg:px-3 h-11 flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0
              ${active
                ? 'border-[var(--accent)] text-[var(--text-primary)] font-medium'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
          >
            {/* short names until there's room for all ten full ones */}
            <span className="lg:hidden" aria-hidden="true">{t.shortLabel}</span>
            <span className="hidden lg:inline" aria-hidden="true">{t.label}</span>
            {t.href === '/rank' && rankHint && path !== '/rank' && (
              <span title={rankHint} role="img" aria-label={rankHint} className="ml-1 w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0" />
            )}
          </Link>
          )
        })}
      </div>
      {right && <div className="text-xs text-[var(--text-tertiary)] flex items-center gap-3 pb-2 sm:pb-0 sm:pl-3 shrink-0">{right}</div>}
    </nav>
  )
}
