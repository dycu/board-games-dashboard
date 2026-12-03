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

  describe('the tiers next to it', () => {
    const many: Record<string, Tier> = {
      t1: 'top', t2: 'top', t3: 'top', t4: 'top', t5: 'top',
      g1: 'great', g2: 'great',
      o1: 'good', o2: 'good', o3: 'good', o4: 'good',
    }
    const d: Duel[] = [
      { a: 't1', b: 't2', winner: 't1' }, { a: 't2', b: 't3', winner: 't2' }, { a: 't3', b: 't4', winner: 't3' }, { a: 't4', b: 't5', winner: 't4' },
      { a: 'g1', b: 'g2', winner: 'g1' },
      { a: 'o1', b: 'o2', winner: 'o1' }, { a: 'o2', b: 'o3', winner: 'o2' }, { a: 'o3', b: 'o4', winner: 'o3' },
    ]

    it('shows the tier above with its games nearest the boundary (its weakest) and every game for a full list', () => {
      const l = standingLadder('g1', many, d)!
      expect(l.upper!.tier).toBe('top')
      expect(l.upper!.examples.map(g => g.key)).toEqual(['t5', 't4', 't3']) // nearest first
      expect(l.upper!.all.map(g => g.key)).toEqual(['t1', 't2', 't3', 't4', 't5']) // best first
    })

    it('shows the tier below with its best games first', () => {
      const l = standingLadder('g1', many, d)!
      expect(l.lower!.tier).toBe('good')
      expect(l.lower!.examples.map(g => g.key)).toEqual(['o1', 'o2', 'o3'])
      expect(l.lower!.all).toHaveLength(4)
    })

    it('has no tier above the top one or below the bottom one, nor one with no games', () => {
      expect(standingLadder('t1', many, d)!.upper).toBeUndefined()
      expect(standingLadder('o1', many, d)!.lower).toBeUndefined() // nothing in okay
      const l = standingLadder('c', tiers, duels)!
      expect(l.upper).toBeUndefined() // nothing in top
      expect(l.lower!.all.map(g => g.key)).toEqual(['f'])
    })
  })
})
