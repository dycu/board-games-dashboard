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

const MIN_DUELS = 20
const MIN_COMMON = 6
const ROUNDS = 6

export function splitHalfReliability(keys: string[], duels: Duel[]): Reliability | null {
  const live = duels.filter(d => keys.includes(d.a) && keys.includes(d.b))
  if (live.length < MIN_DUELS) return null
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
    if (common.length < MIN_COMMON) continue
    corrs.push(spearman(common.map(k => ra.get(k)!), common.map(k => rb.get(k)!)))
  }
  if (corrs.length === 0) return null
  const half = Math.max(0, corrs.reduce((s, v) => s + v, 0) / corrs.length)
  const value = reliabilityAtScale(half, 2) // two halves -> the whole set
  const k = scaleNeeded(value)
  return { value, duelsNeeded: k === Infinity ? Infinity : Math.max(0, Math.ceil((k - 1) * live.length)) }
}

export function reliabilityLabel(value: number): string {
  if (value >= RELIABLE) return 'settled'
  if (value >= 0.8) return 'getting good'
  if (value >= 0.6) return 'decent'
  return 'rough'
}
