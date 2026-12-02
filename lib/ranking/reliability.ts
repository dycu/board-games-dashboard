import { Duel, rate } from './rating'

// "Is the ranking settled yet?" — the app can't know the truth, so it asks
// whether two independent halves of my own duels agree. Duels are shuffled and
// split in two, each half is ranked on its own (tiers left out, or both halves
// would agree through the shared prior), and the two rankings are compared with
// Spearman correlation. The Spearman-Brown correction turns that half-data
// agreement into the reliability of the full duel set.

export const RELIABLE = 0.9 // past this, more duels barely change the order

export interface Reliability {
  value: number // 0..1, reliability of the full ranking
  duelsNeeded: number // roughly how many more duels to reach RELIABLE (0 once there)
}

// Small seeded generator so the reading doesn't jitter from render to render
function seeded(seed: number): () => number {
  let s = seed
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 }
}

function spearman(a: number[], b: number[]): number {
  const rank = (x: number[]) => {
    const order = x.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0])
    const r = new Array<number>(x.length)
    order.forEach(([, i], k) => { r[i] = k })
    return r
  }
  const n = a.length
  const ra = rank(a), rb = rank(b)
  const d2 = ra.reduce((s, v, i) => s + (v - rb[i]) ** 2, 0)
  return 1 - (6 * d2) / (n * (n * n - 1))
}

// Spearman-Brown: reliability when the data is multiplied by k
export function reliabilityAtScale(r: number, k: number): number {
  return (k * r) / (1 + (k - 1) * r)
}

// How many times more data reaches `target` from reliability r (1 = already there)
export function scaleNeeded(r: number, target = RELIABLE): number {
  if (r >= target) return 1
  if (r <= 0) return Infinity
  return (target * (1 - r)) / (r * (1 - target))
}

// Below ~2 duels per game each half covers too few games to compare, and the
// reading is noise (seen live: 0.14 "needing 23860 more duels" at a handful of
// duels over ~100 games). Stay silent until the data can support a number.
export const MIN_DUELS_PER_GAME = 2
export const TARGET_DUELS_PER_GAME = 4 // measured: ~0.9 agreement with the truth around here
const MIN_COMMON_SHARE = 0.5 // of the games, ranked in both halves
const ROUNDS = 6

export function splitHalfReliability(keys: string[], duels: Duel[], target = RELIABLE): Reliability | null {
  const live = duels.filter(d => keys.includes(d.a) && keys.includes(d.b))
  if (keys.length < 2 || live.length < MIN_DUELS_PER_GAME * keys.length) return null
  const rand = seeded(12345)
  const corrs: number[] = []
  for (let round = 0; round < ROUNDS; round++) {
    const shuffled = [...live]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    const mid = Math.floor(shuffled.length / 2)
    const ra = new Map(rate(keys, shuffled.slice(0, mid), {}).map(r => [r.key, r.rating]))
    const rb = new Map(rate(keys, shuffled.slice(mid), {}).map(r => [r.key, r.rating]))
    const common = keys.filter(k => ra.has(k) && rb.has(k))
    // half of the games must be ranked in both halves (and at least 4, or every game for a tiny tier)
    if (common.length < Math.min(keys.length, Math.max(4, Math.ceil(MIN_COMMON_SHARE * keys.length)))) continue
    corrs.push(spearman(common.map(k => ra.get(k)!), common.map(k => rb.get(k)!)))
  }
  if (corrs.length === 0) return null
  const half = Math.max(0, corrs.reduce((s, v) => s + v, 0) / corrs.length)
  const value = reliabilityAtScale(half, 2) // two halves -> the whole set
  const k = scaleNeeded(value, target)
  return { value, duelsNeeded: k === Infinity ? Infinity : Math.max(0, Math.ceil((k - 1) * live.length)) }
}

// What counts as a usable order inside one tier (settled, 0.9, is for the whole list)
export const TIER_TARGET = 0.6

export interface TierReliability {
  games: number
  duels: number // duels between two games of this tier — the only ones that order it
  readingAt: number // duels before a reading is possible (2 per game)
  value: number | null // null until readingAt
  duelsNeeded: number // more duels to reach TIER_TARGET (to reach a reading while value is null)
}

// How settled the order inside one tier is. Only duels between two games of the
// tier count: those are what order it. Null for a tier too small to rank.
export function tierReliability(games: string[], duels: Duel[], target = TIER_TARGET): TierReliability | null {
  if (games.length < 4) return null
  const inTier = new Set(games)
  const own = duels.filter(d => inTier.has(d.a) && inTier.has(d.b))
  const readingAt = MIN_DUELS_PER_GAME * games.length
  const base = { games: games.length, duels: own.length, readingAt }
  const r = splitHalfReliability(games, own, target)
  if (!r) return { ...base, value: null, duelsNeeded: Math.max(0, readingAt - own.length) }
  return { ...base, value: r.value, duelsNeeded: r.duelsNeeded }
}

export function reliabilityLabel(value: number): string {
  if (value >= RELIABLE) return 'settled'
  if (value >= 0.8) return 'getting good'
  if (value >= 0.6) return 'decent'
  return 'rough'
}
