import { standingLadder } from '../ladder'
import { Duel, Tier } from '../rating'

const tiers: Record<string, Tier> = { a: 'great', b: 'great', c: 'great', d: 'great', e: 'great', f: 'good' }
// a > b > c > d > e inside great
const duels: Duel[] = [
  { a: 'a', b: 'b', winner: 'a' }, { a: 'b', b: 'c', winner: 'b' },
  { a: 'c', b: 'd', winner: 'c' }, { a: 'd', b: 'e', winner: 'd' },
  { a: 'a', b: 'c', winner: 'a' }, { a: 'b', b: 'd', winner: 'b' }, { a: 'c', b: 'e', winner: 'c' },
]

describe('standingLadder', () => {
  it('has nothing to compare a game with no tier against', () => {
    expect(standingLadder('x', tiers, duels)).toBeNull()
  })

  it('shows the games just above and below inside its own tier', () => {
    const l = standingLadder('c', tiers, duels)!
    expect(l.above.map(g => g.key)).toEqual(['a', 'b'])
    expect(l.below.map(g => g.key)).toEqual(['d', 'e'])
    expect(l.self.tier).toBe('great')
    expect(l.tierPos).toBe(3)
    expect(l.tierSize).toBe(5)
    expect(l.total).toBe(6)
  })

  it('has nobody above the best of its tier, and never reaches into another tier', () => {
    const l = standingLadder('a', tiers, duels)!
    expect(l.above).toEqual([])
    expect(l.below.map(g => g.key)).toEqual(['b', 'c'])
    expect(standingLadder('e', tiers, duels)!.below).toEqual([]) // f is in a lower tier
  })
})
