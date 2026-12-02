import { Duel, Tier, TIERS, tierAbove, tierBelow, rate } from './rating'
import { tierReliability } from './reliability'

// Tiers are the user's own judgement, so nothing moves by itself: the app looks at
// the duels and proposes moves, and each one is accepted or dismissed. Two kinds
// of evidence:
//   - inside a tier: a game that wins nearly every duel at the top of its tier
//     (or loses nearly all at the bottom) is proposed for a step up (or down);
//   - across a tier boundary: when a game keeps beating games of the tier above
//     it (or an upper game keeps losing to the tier below), that is proposed.

export interface Suggestion {
  key: string
  from: Tier
  to: Tier
  kind: 'promote' | 'demote'
  duels: number // all duels of this game; "Not now" is remembered against it
  within?: { wins: number; total: number; rank: number; size: number }
  // the surprising results (beat a higher tier / lost to a lower one) against the expected ones
  boundary?: { for: string[]; against: string[] }
}

export interface Dismissal { tier: Tier; duels: number }
export type DismissedMap = Record<string, Dismissal>

const MIN_TIER_GAMES = 6 // a smaller tier has no meaningful "top" or "bottom"
export const MIN_TIER_RELIABILITY = 0.35 // below this the order inside the tier is mostly noise
const MIN_WITHIN_DUELS = 5
const WIN_RATE_FOR_PROMOTION = 0.75
const WIN_RATE_FOR_DEMOTION = 0.25
const TOP_SHARE = 0.1 // the top (bottom) tenth of a tier is the candidate pool
const MIN_BOUNDARY_RESULTS = 2
const BOUNDARY_RATIO = 2 / 3
const REASK_AFTER = 8 // a dismissed suggestion is only raised again after this many more duels

export function suggestMoves(keys: string[], duels: Duel[], tiers: Record<string, Tier>, dismissed: DismissedMap = {}): Suggestion[] {
  const duelCount = new Map<string, number>()
  for (const d of duels) {
    duelCount.set(d.a, (duelCount.get(d.a) ?? 0) + 1)
    duelCount.set(d.b, (duelCount.get(d.b) ?? 0) + 1)
  }
  const found = new Map<string, Suggestion>()
  const base = (key: string, kind: Suggestion['kind']) => {
    const from = tiers[key]
    const to = kind === 'promote' ? tierAbove(from) : tierBelow(from)
    return to ? { key, from, to, kind, duels: duelCount.get(key) ?? 0 } : null
  }

  // inside each tier
  for (const t of TIERS) {
    const games = keys.filter(k => tiers[k] === t)
    if (games.length < MIN_TIER_GAMES) continue
    const rel = tierReliability(games, duels)
    if (!rel || rel.value === null || rel.value < MIN_TIER_RELIABILITY) continue
    const inTier = new Set(games)
    const own = duels.filter(d => inTier.has(d.a) && inTier.has(d.b))
    const stats = new Map<string, { wins: number; total: number }>()
    const bump = (k: string, win: number) => {
      const s = stats.get(k) ?? { wins: 0, total: 0 }
      s.wins += win
      s.total += 1
      stats.set(k, s)
    }
    for (const d of own) {
      if (d.winner === null) { bump(d.a, 0.5); bump(d.b, 0.5) } else { bump(d.winner, 1); bump(d.winner === d.a ? d.b : d.a, 0) }
    }
    const ranked = rate(games, own, {}).map(r => r.key)
    const slots = Math.max(1, Math.floor(ranked.length * TOP_SHARE))
    const consider = (key: string, rank: number, kind: Suggestion['kind']) => {
      const s = stats.get(key)
      if (!s || s.total < MIN_WITHIN_DUELS) return
      const rate_ = s.wins / s.total
      if (kind === 'promote' ? rate_ < WIN_RATE_FOR_PROMOTION : rate_ > WIN_RATE_FOR_DEMOTION) return
      const b = base(key, kind)
      if (b) found.set(key, { ...b, within: { wins: s.wins, total: s.total, rank, size: ranked.length } })
    }
    ranked.slice(0, slots).forEach((k, i) => consider(k, i + 1, 'promote'))
    ranked.slice(ranked.length - slots).forEach((k, i) => consider(k, ranked.length - slots + i + 1, 'demote'))
  }

  // across tier boundaries (adjacent tiers only)
  const lowerSide = new Map<string, { for: string[]; against: string[] }>()
  const upperSide = new Map<string, { for: string[]; against: string[] }>()
  const note = (m: typeof lowerSide, k: string, other: string, surprising: boolean) => {
    const e = m.get(k) ?? { for: [], against: [] }
    ;(surprising ? e.for : e.against).push(other)
    m.set(k, e)
  }
  for (const d of duels) {
    const ta = tiers[d.a], tb = tiers[d.b]
    if (!ta || !tb || d.winner === null) continue
    const ia = TIERS.indexOf(ta), ib = TIERS.indexOf(tb)
    if (Math.abs(ia - ib) !== 1) continue
    const upper = ia < ib ? d.a : d.b
    const lower = ia < ib ? d.b : d.a
    const lowerWon = d.winner === lower
    note(lowerSide, lower, upper, lowerWon)
    note(upperSide, upper, lower, lowerWon)
  }
  const strong = (e: { for: string[]; against: string[] }) =>
    e.for.length >= MIN_BOUNDARY_RESULTS && e.for.length / (e.for.length + e.against.length) >= BOUNDARY_RATIO
  const boundaryFor = new Map<string, { kind: Suggestion['kind']; e: { for: string[]; against: string[] } }>()
  for (const [k, e] of lowerSide) if (strong(e)) boundaryFor.set(k, { kind: 'promote', e })
  for (const [k, e] of upperSide) if (strong(e)) boundaryFor.set(k, { kind: 'demote', e })
  for (const [k, { kind, e }] of boundaryFor) {
    const existing = found.get(k)
    if (existing && existing.kind !== kind) { found.delete(k); continue } // the evidence disagrees: say nothing
    const b = existing ?? base(k, kind)
    if (b) found.set(k, { ...b, boundary: e })
  }

  const list = [...found.values()].filter(s => {
    const d = dismissed[s.key]
    return !d || d.tier !== s.from || s.duels >= d.duels + REASK_AFTER
  })
  const weight = (s: Suggestion) => (s.within?.total ?? 0) + (s.boundary ? s.boundary.for.length * 3 : 0)
  return list.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'promote' ? -1 : 1) || weight(y) - weight(x) || x.key.localeCompare(y.key))
}

// A duel across a boundary: the best of the lower tier against the weakest of the
// tier above it (by their order inside their own tiers). If the lower game keeps
// winning, suggestMoves proposes the promotion. Pairs that have met least come first.
export function boundaryPair(lower: string[], upper: string[], duels: Duel[], random: () => number = Math.random): [string, string] | null {
  if (lower.length === 0 || upper.length === 0) return null
  const order = (games: string[]) => {
    const inTier = new Set(games)
    const own = duels.filter(d => inTier.has(d.a) && inTier.has(d.b))
    const known = rate(games, own, {}).map(r => r.key)
    return [...known, ...games.filter(k => !known.includes(k))] // games never duelled count as the unknown end
  }
  const lowerTop = order(lower).slice(0, 3)
  const upperBottom = order(upper).slice(-3)
  const met = new Map<string, number>()
  for (const d of duels) {
    const id = d.a < d.b ? d.a + '\n' + d.b : d.b + '\n' + d.a
    met.set(id, (met.get(id) ?? 0) + 1)
  }
  let best: { pair: [string, string]; value: number } | null = null
  for (const l of lowerTop) {
    for (const u of upperBottom) {
      const id = l < u ? l + '\n' + u : u + '\n' + l
      const value = (met.get(id) ?? 0) + random() * 0.5
      if (!best || value < best.value) best = { pair: [l, u], value }
    }
  }
  if (!best) return null
  return random() < 0.5 ? best.pair : [best.pair[1], best.pair[0]]
}
