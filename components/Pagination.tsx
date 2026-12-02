'use client'
import { useState } from 'react'

// Which page numbers to show: always the first and last, the current page and
// its neighbours, with "…" standing in for each skipped run. Pure so it can be
// tested without rendering.
export function pageWindow(current: number, count: number): (number | '…')[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i)
  const pages = new Set([0, count - 1, current - 1, current, current + 1])
  if (current <= 2) { pages.add(1); pages.add(2); pages.add(3) }
  if (current >= count - 3) { pages.add(count - 2); pages.add(count - 3); pages.add(count - 4) }
  const sorted = [...pages].filter(p => p >= 0 && p < count).sort((a, b) => a - b)
  const out: (number | '…')[] = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push('…')
    out.push(p)
  })
  return out
}

// Pages `items`; the page goes back to the first whenever `resetKey` changes
// (a filter, search or sort — anything that makes the old page number meaningless)
// and is kept inside range when the list shrinks.
export function usePagination<T>(items: T[], pageSize: number, resetKey: string = '') {
  const [state, setState] = useState({ page: 0, key: resetKey })
  if (state.key !== resetKey) setState({ page: 0, key: resetKey })
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const page = Math.min(state.page, pageCount - 1)
  const start = page * pageSize
  return {
    page,
    pageCount,
    pageItems: items.slice(start, start + pageSize),
    from: items.length === 0 ? 0 : start + 1,
    to: Math.min(items.length, start + pageSize),
    total: items.length,
    setPage: (p: number) => setState(s => ({ ...s, page: Math.max(0, Math.min(p, pageCount - 1)) })),
  }
}

const btn = 'min-w-[2rem] text-xs px-2 py-1 rounded-md border border-[var(--border-default)] transition-colors'

// Previous / numbered pages / next, with "21–40 of 318". Renders nothing when
// everything fits on one page.
export default function Pagination({ pagination, label = 'Pagination', className = '' }: {
  pagination: Pick<ReturnType<typeof usePagination>, 'page' | 'pageCount' | 'from' | 'to' | 'total' | 'setPage'>
  label?: string
  className?: string
}) {
  const { page, pageCount, from, to, total, setPage } = pagination
  if (pageCount <= 1) return null
  return (
    <nav aria-label={label} className={`flex flex-wrap items-center justify-center gap-1 ${className}`}>
      <button
        onClick={() => setPage(page - 1)}
        disabled={page === 0}
        aria-label="Previous page"
        className={`${btn} bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)] disabled:opacity-40 disabled:cursor-not-allowed`}
      >
        ‹
      </button>
      {pageWindow(page, pageCount).map((p, i) => p === '…'
        ? <span key={`gap${i}`} className="px-1 text-xs text-[var(--text-tertiary)]">…</span>
        : (
          <button
            key={p}
            onClick={() => setPage(p)}
            aria-label={`Page ${p + 1}`}
            aria-current={p === page ? 'page' : undefined}
            className={`${btn} ${p === page
              ? 'bg-[var(--text-primary)] text-[var(--bg-surface)] font-semibold'
              : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)]'}`}
          >
            {p + 1}
          </button>
        ))}
      <button
        onClick={() => setPage(page + 1)}
        disabled={page === pageCount - 1}
        aria-label="Next page"
        className={`${btn} bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:bg-[var(--bg-muted-hover)] disabled:opacity-40 disabled:cursor-not-allowed`}
      >
        ›
      </button>
      <span className="ml-2 text-[11px] text-[var(--text-tertiary)] tabular-nums">{from}–{to} of {total}</span>
    </nav>
  )
}
