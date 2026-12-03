import { Duel, Tier, rate } from '../rating'
import { rankRanges, withinNoise } from '../noise'

const real = (a: string, b: string): Duel => ({ a, b, winner: a })

describe('rankRanges', () => {
  it('gives a lone game and a clear leader a narrow range, and an evenly matched crowd a wide one', () => {
    const keys = ['a', 'b', 'c', 'd', 'e', 'f']
    const tiers: Record<string, Tier> = Object.fromEntries(keys.map(k => [k, 'great' as Tier]))
    // a beats everyone repeatedly; b..f are all level with one another
    const duels: Duel[] = []
    for (let r = 0; r < 6; r++) for (const k of keys.slice(1)) duels.push(real('a', k))
    for (let r = 0; r < 2; r++) for (let i = 1; i < 6; i++) for (let j = i + 1; j < 6; j++) { duels.push(real(keys[i], keys[j])); duels.push(real(keys[j], keys[i])) }
    const ranges = rankRanges(rate(keys, duels, tiers))
    expect(ranges.get('a')).toEqual({ best: 1, worst: 1 })
    const middle = ranges.get('d')!
    expect(middle.worst - middle.best).toBeGreaterThanOrEqual(3)
  })

  it('never mixes tiers, and leaves out games with no duels', () => {
    const keys = ['a', 'b', 'c']
    const tiers: Record<string, Tier> = { a: 'top', b: 'okay', c: 'okay' }
    const ranges = rankRanges(rate(keys, [real('a', 'b')], tiers))
    expect(ranges.get('a')).toEqual({ best: 1, worst: 1 })
    expect(ranges.has('c')).toBe(false)
  })

  it('a range always contains the game\'s own place', () => {
    const keys = Array.from({ length: 12 }, (_, i) => `g${i}`)
    const tiers: Record<string, Tier> = Object.fromEntries(keys.map(k => [k, 'good' as Tier]))
    const duels: Duel[] = []
    for (let i = 0; i < 12; i++) for (let j = i + 1; j < Math.min(12, i + 3); j++) duels.push(real(keys[i], keys[j]))
    const rated = rate(keys, duels, tiers)
    const ranges = rankRanges(rated)
    for (const r of rated) { const g = ranges.get(r.key)!; expect(g.best).toBeLessThanOrEqual(r.rank); expect(g.worst).toBeGreaterThanOrEqual(r.rank) }
  })
})

describe('withinNoise', () => {
  const range = { best: 55, worst: 70 }
  it('is noise when the old place is inside the new range', () => {
    expect(withinNoise(58, 63, range)).toBe(true)
  })
  it('is a real move when the old place is outside it', () => {
    expect(withinNoise(40, 63, range)).toBe(false)
  })
  it('is never noise for a new game, no move, or no range', () => {
    expect(withinNoise(null, 63, range)).toBe(false)
    expect(withinNoise(63, 63, range)).toBe(false)
    expect(withinNoise(58, 63, undefined)).toBe(false)
  })
})
