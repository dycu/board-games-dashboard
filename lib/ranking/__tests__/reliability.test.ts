import { Duel } from '../rating'
import { splitHalfReliability, tierReliability, reliabilityAtScale, scaleNeeded, reliabilityLabel, RELIABLE, TIER_TARGET } from '../reliability'

function rng(seed: number) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 } }

// n games with hidden strengths; `sharp` = how reliably the stronger one wins
function duelsFor(n: number, perGame: number, sharp: number, seed = 3): { keys: string[]; duels: Duel[] } {
  const rand = rng(seed)
  const keys = Array.from({ length: n }, (_, i) => `g${i}`)
  const truth = keys.map((_, i) => i)
  const duels: Duel[] = []
  for (let c = 0; c < n * perGame; c++) {
    const a = Math.floor(rand() * n)
    let b = Math.floor(rand() * n)
    if (b === a) b = (b + 1) % n
    const pA = 1 / (1 + Math.exp(-(truth[a] - truth[b]) * sharp))
    duels.push({ a: keys[a], b: keys[b], winner: rand() < pA ? keys[a] : keys[b] })
  }
  return { keys, duels }
}

describe('Spearman-Brown helpers', () => {
  it('more data raises reliability and k=1 changes nothing', () => {
    expect(reliabilityAtScale(0.6, 1)).toBeCloseTo(0.6)
    expect(reliabilityAtScale(0.6, 2)).toBeCloseTo(0.75)
  })

  it('scaleNeeded inverts it: scaling by k reaches the target', () => {
    const k = scaleNeeded(0.7)
    expect(reliabilityAtScale(0.7, k)).toBeCloseTo(RELIABLE, 5)
    expect(scaleNeeded(0.95)).toBe(1)
    expect(scaleNeeded(0)).toBe(Infinity)
  })
})

describe('splitHalfReliability', () => {
  it('needs a minimum number of duels', () => {
    expect(splitHalfReliability(['a', 'b', 'c'], [{ a: 'a', b: 'b', winner: 'a' }])).toBeNull()
  })

  it('stays silent below 2 duels per game, where the reading would be noise', () => {
    const sparse = duelsFor(100, 1.5, 0.5) // 150 duels over 100 games
    expect(splitHalfReliability(sparse.keys, sparse.duels)).toBeNull()
    const enough = duelsFor(100, 3, 0.5)
    expect(splitHalfReliability(enough.keys, enough.duels)).not.toBeNull()
  })

  it('is high for consistent answers over plenty of duels', () => {
    const { keys, duels } = duelsFor(20, 12, 1.5)
    const r = splitHalfReliability(keys, duels)!
    expect(r.value).toBeGreaterThan(0.85)
    expect(r.duelsNeeded).toBeLessThan(duels.length)
  })

  it('is low for random answers, and asks for a lot more data', () => {
    const { keys, duels } = duelsFor(20, 12, 0) // coin flips
    const r = splitHalfReliability(keys, duels)!
    expect(r.value).toBeLessThan(0.5)
  })

  it('grows as more duels come in', () => {
    const few = duelsFor(20, 4, 0.8)
    const many = duelsFor(20, 14, 0.8)
    expect(splitHalfReliability(many.keys, many.duels)!.value).toBeGreaterThan(splitHalfReliability(few.keys, few.duels)!.value)
  })

  it('gives the same reading every time for the same duels', () => {
    const { keys, duels } = duelsFor(15, 8, 1)
    expect(splitHalfReliability(keys, duels)).toEqual(splitHalfReliability(keys, duels))
  })
})

describe('reliabilityLabel', () => {
  it('buckets the value', () => {
    expect(reliabilityLabel(0.95)).toBe('settled')
    expect(reliabilityLabel(0.85)).toBe('getting good')
    expect(reliabilityLabel(0.7)).toBe('decent')
    expect(reliabilityLabel(0.3)).toBe('rough')
  })
})

describe('tierReliability', () => {
  it('is null for a tier too small to rank', () => {
    expect(tierReliability(['a', 'b', 'c'], [])).toBeNull()
  })

  it('reports progress, not a number, until there are 2 duels per game inside the tier', () => {
    const { keys, duels } = duelsFor(20, 1, 1)
    const r = tierReliability(keys, duels)!
    expect(r.value).toBeNull()
    expect(r.readingAt).toBe(40)
    expect(r.duels).toBe(20)
    expect(r.duelsNeeded).toBe(20)
  })

  it('counts only duels between two games of the tier', () => {
    const { keys, duels } = duelsFor(10, 3, 1)
    const outside: Duel[] = Array.from({ length: 50 }, () => ({ a: 'g0', b: 'other', winner: 'g0' as string }))
    expect(tierReliability(keys, [...duels, ...outside])!.duels).toBe(duels.length)
  })

  it('gives a value once there is enough, high for consistent answers, and says how many more to reach the target', () => {
    const { keys, duels } = duelsFor(20, 12, 1.5)
    const r = tierReliability(keys, duels)!
    expect(r.value).toBeGreaterThan(TIER_TARGET)
    expect(r.duelsNeeded).toBe(0)
    const noisy = duelsFor(20, 3, 0) // coin flips
    const n = tierReliability(noisy.keys, noisy.duels)!
    expect(n.value).toBeLessThan(TIER_TARGET)
    expect(n.duelsNeeded).toBeGreaterThan(0)
  })
})
