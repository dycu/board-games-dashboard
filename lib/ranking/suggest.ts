import { Duel, Tier, TIERS, tierAbove, tierBelow, rate } from './rating'
import { tierReliability } from './reliability'

// Tiers are the user's own judgement, so nothing moves by itself: the app looks at
// the duels and proposes moves, and each one is accepted or dismissed.
//
// A move is only proposed on evidence ACROSS a tier boundary: a game that keeps
// beating games of the tier above it (or an upper game that keeps losing to the
// tier below). Doing well inside its own tier is not enough: the top of any tier
// wins most of its duels by definition, so proposing on that alone would feed
// games upward without end. It marks a game as worth testing instead (see
// testCandidates), and a boundary duel then supplies the real evidence.
//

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

// How far a game is towards a move on boundary evidence: results across the
// boundary so far ("surprising" = it beat the tier above / lost to the tier below)
export interface Evidence {
  surprising: number
  expected: number
  needed: number // results required in all (MIN_BOUNDARY_RESULTS)
  ratio: number // share of them that must be surprising (BOUNDARY_RATIO)
  winsToGo: number // further results for the move, with none against, that would make it a suggestion
}

export interface Dismissal { tier: Tier; duels: number }
export type DismissedMap = Record<string, Dismissal>

const MIN_TIER_GAMES = 6 // a smaller tier has no meaningful "top" or "bottom"
export const MIN_TIER_RELIABILITY = 0.35 // below this the order inside the tier is mostly noise
const MIN_WITHIN_DUELS = 5
const WIN_RATE_FOR_PROMOTION = 0.75
const WIN_RATE_FOR_DEMOTION = 0.25
const TOP_SHARE = 0.1 // the top (bottom) tenth of a tier is the candidate pool
// Evidence across a boundary has to be convincing: one or two lucky results are
// common by chance, and acting on them kept games hopping between tiers. Measured
// on simulated duels, four results at three quarters settles within a round or two.
const MIN_BOUNDARY_RESULTS = 4
const BOUNDARY_RATIO = 3 / 4
const STAYS_BELOW = 0.5 // with enough results, fewer than half for the move means it stays where it is
// A game this thoroughly tested with no move suggested has been decided: it stays.
// Without an end the list never empties, since every tier always has a strongest game.
const STOP_AFTER_RESULTS = 12
const REASK_AFTER = 8 // a dismissed suggestion is only raised again after this many more duels

interface Analysis {
  duelCount: Map<string, number>
  within: Map<string, Suggestion> // strong inside its own tier (win rate at the top / bottom of it)
  boundary: Map<string, Suggestion> // backed by duels across a tier boundary
  conflict: Set<string> // strong evidence both ways (beats the tier above AND loses to the tier below): nothing is proposed
}

function analyse(keys: string[], duels: Duel[], tiers: Record<string, Tier>): Analysis {
  const duelCount = new Map<string, number>()
  for (const d of duels) {
    duelCount.set(d.a, (duelCount.get(d.a) ?? 0) + 1)
    duelCount.set(d.b, (duelCount.get(d.b) ?? 0) + 1)
  }
  const base = (key: string, kind: Suggestion['kind']) => {
    const from = tiers[key]
    const to = kind === 'promote' ? tierAbove(from) : tierBelow(from)
    return to ? { key, from, to, kind, duels: duelCount.get(key) ?? 0 } : null
  }

  // inside each tier
  const within = new Map<string, Suggestion>()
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
      if (b) within.set(key, { ...b, within: { wins: s.wins, total: s.total, rank, size: ranked.length } })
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
  const boundary = new Map<string, Suggestion>()
  const conflict = new Set<string>()
  const addBoundary = (k: string, kind: Suggestion['kind'], e: { for: string[]; against: string[] }) => {
    const b = base(k, kind)
    if (!b) return
    const w = within.get(k)
    boundary.set(k, { ...b, boundary: e, ...(w && w.kind === kind && w.within && { within: w.within }) })
  }
  for (const [k, e] of lowerSide) if (strong(e)) addBoundary(k, 'promote', e)
  for (const [k, e] of upperSide) if (strong(e)) {
    // the evidence disagrees with itself: say nothing
    if (boundary.has(k)) { boundary.delete(k); conflict.add(k) }
    else addBoundary(k, 'demote', e)
  }
  return { duelCount, within, boundary, conflict }
}

const isDismissed = (s: Suggestion, dismissed: DismissedMap): boolean => {
  const d = dismissed[s.key]
  return !!d && d.tier === s.from && s.duels < d.duels + REASK_AFTER
}

export function suggestMoves(keys: string[], duels: Duel[], tiers: Record<string, Tier>, dismissed: DismissedMap = {}): Suggestion[] {
  const { boundary } = analyse(keys, duels, tiers)
  const list = [...boundary.values()].filter(s => !isDismissed(s, dismissed))
  const weight = (s: Suggestion) => (s.within?.total ?? 0) + (s.boundary ? s.boundary.for.length * 3 : 0)
  return list.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'promote' ? -1 : 1) || weight(y) - weight(x) || x.key.localeCompare(y.key))
}

function evidenceFor(s: Suggestion, duels: Duel[], tiers: Record<string, Tier>): Evidence {
  let surprising = 0, expected = 0
  for (const d of duels) {
    if (d.winner === null || (d.a !== s.key && d.b !== s.key)) continue
    const other = d.a === s.key ? d.b : d.a
    if (tiers[other] !== s.to) continue // only the boundary this move would cross
    const won = d.winner === s.key
    if (won === (s.kind === 'promote')) surprising++
    else expected++
  }
  const n = surprising + expected
  const byRatio = Math.ceil((BOUNDARY_RATIO * n - surprising) / (1 - BOUNDARY_RATIO) - 1e-9)
  return { surprising, expected, needed: MIN_BOUNDARY_RESULTS, ratio: BOUNDARY_RATIO, winsToGo: Math.max(0, byRatio, MIN_BOUNDARY_RESULTS - n) }
}

// Games that look strong (or weak) inside their own tier but have no boundary
// evidence yet: worth a boundary duel, not yet a move. Excludes those already
// suggested on boundary evidence.
export function testCandidates(keys: string[], duels: Duel[], tiers: Record<string, Tier>, dismissed: DismissedMap = {}): (Suggestion & { evidence: Evidence })[] {
  const { within, boundary } = analyse(keys, duels, tiers)
  return [...within.values()]
    .filter(s => !boundary.has(s.key))
    .map(s => ({ ...s, evidence: evidenceFor(s, duels, tiers) }))
    // tested enough, and the results say it stays: no longer worth testing
    .filter(s => {
      const n = s.evidence.surprising + s.evidence.expected
      if (isDismissed(s, dismissed)) return false
      if (n >= STOP_AFTER_RESULTS) return false
      return n < s.evidence.needed || s.evidence.surprising / n >= STAYS_BELOW
    })
    .sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'promote' ? -1 : 1) || (y.within?.total ?? 0) - (x.within?.total ?? 0) || x.key.localeCompare(y.key))
}

// A duel across a boundary: the best of the lower tier against the weakest of the
// tier above it (by their order inside their own tiers), plus any game worth testing. If the lower game keeps
// winning, suggestMoves proposes the promotion. Pairs that have met least come first.
// `width` is how many games at each edge of the two tiers take part: the wider it is,
// the longer it takes before the same pairs come round again.
export function boundaryPair(lower: string[], upper: string[], duels: Duel[], random: () => number = Math.random, prefer: ReadonlySet<string> = new Set(), width = 5): [string, string] | null {
  if (lower.length === 0 || upper.length === 0) return null
  const order = (games: string[]) => {
    const inTier = new Set(games)
    const own = duels.filter(d => inTier.has(d.a) && inTier.has(d.b))
    const known = rate(games, own, {}).map(r => r.key)
    return [...known, ...games.filter(k => !known.includes(k))] // games never duelled count as the unknown end
  }
  // games worth testing (see testCandidates) are always among the contenders
  const withPreferred = (all: string[], edge: string[]) => [...new Set([...all.filter(k => prefer.has(k)), ...edge])]
  const lowerTop = withPreferred(lower, order(lower).slice(0, width))
  const upperBottom = withPreferred(upper, order(upper).slice(-width))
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

// Where one game stands towards a move across its boundary: still collecting
// results, a suggestion, or why there is none despite enough results.
export type MoveStatus =
  | { state: 'collecting'; evidence: Evidence }
  | { state: 'suggested'; evidence: Evidence; suggestion: Suggestion }
  | { state: 'conflict'; evidence: Evidence }
  | { state: 'dismissed'; evidence: Evidence }

export function moveStatus(key: string, kind: Suggestion['kind'], keys: string[], duels: Duel[], tiers: Record<string, Tier>, dismissed: DismissedMap = {}): MoveStatus | null {
  const from = tiers[key]
  const to = from && (kind === 'promote' ? tierAbove(from) : tierBelow(from))
  if (!from || !to) return null
  const evidence = evidenceFor({ key, from, to, kind, duels: 0 }, duels, tiers)
  const { boundary, conflict } = analyse(keys, duels, tiers)
  const suggestion = boundary.get(key)
  if (suggestion && suggestion.kind === kind) return isDismissed(suggestion, dismissed) ? { state: 'dismissed', evidence } : { state: 'suggested', evidence, suggestion }
  if (conflict.has(key)) return { state: 'conflict', evidence }
  return { state: 'collecting', evidence }
}
