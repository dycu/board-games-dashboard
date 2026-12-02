const fmtDate = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// ELO over time as a small line; the axis labels are the lowest and highest rating
export default function EloChart({ series }: { series: { t: number; elo: number }[] }) {
  if (series.length < 2) return null
  const W = 600, H = 120, P = 6
  const t0 = series[0].t, t1 = series[series.length - 1].t
  const lo = Math.min(...series.map(p => p.elo)), hi = Math.max(...series.map(p => p.elo))
  const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P)
  const y = (e: number) => H - P - ((e - lo) / Math.max(1, hi - lo)) * (H - 2 * P)
  const d = series.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.elo).toFixed(1)}`).join(' ')
  return (
    <div className="bg-[var(--bg-surface)] rounded-lg border border-[var(--border-default)] p-3">
      <div className="flex justify-between text-[11px] text-[var(--text-tertiary)] mb-1">
        <span>ELO over time</span>
        <span>{lo}–{hi}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-28" preserveAspectRatio="none" role="img" aria-label={`ELO from ${series[0].elo} to ${series[series.length - 1].elo}`}>
        <path d={d} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        {series.map(p => <circle key={p.t} cx={x(p.t)} cy={y(p.elo)} r="2.5" fill="var(--accent)"><title>{`${fmtDate(new Date(p.t))}: ${p.elo}`}</title></circle>)}
      </svg>
      <div className="flex justify-between text-[11px] text-[var(--text-tertiary)]">
        <span>{fmtDate(new Date(t0))}</span>
        <span>{fmtDate(new Date(t1))}</span>
      </div>
    </div>
  )
}
