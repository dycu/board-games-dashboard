import { rate, nextPair, withoutGame, tierAbove, TIERS, Duel, Tier } from '../rating'

const keys = ['a', 'b', 'c', 'd']

describe('rate', () => {
  it('returns nothing until a game has a tier or a duel', () => {
    expect(rate(keys, [], {})).toEqual([])
  })

  it('orders games by duel wins and spreads scores from 10 down to 1', () => {
    const duels: Duel[] = [
      { a: 'a', b: 'b', winner: 'a' },
      { a: 'b', b: 'c', winner: 'b' },
      { a: 'c', b: 'd', winner: 'c' },
      { a: 'a', b: 'd', winner: 'a' },
    ]
    const r = rate(keys, duels, {})
    expect(r.map(x => x.key)).toEqual(['a', 'b', 'c', 'd'])
    expect(r[0].score).toBe(10)
    expect(r[3].score).toBe(1)
    expect(r.map(x => x.rank)).toEqual([1, 2, 3, 4])
  })

  it('a tie keeps two otherwise equal games level', () => {
    const r = rate(['a', 'b'], [{ a: 'a', b: 'b', winner: null }], {})
    expect(r[0].rating).toBeCloseTo(r[1].rating, 5)
  })

  it('uses tiers as a prior before any duel', () => {
    const tiers: Record<string, Tier> = { a: 'okay', b: 'great', c: 'good' }
    expect(rate(['a', 'b', 'c'], [], tiers).map(x => x.key)).toEqual(['b', 'c', 'a'])
  })

  it('always ranks a higher tier above a lower one, whatever the duels say', () => {
    const tiers: Record<string, Tier> = { a: 'okay', b: 'great' }
    const duels: Duel[] = Array.from({ length: 6 }, () => ({ a: 'a', b: 'b', winner: 'a' as string }))
    const r = rate(['a', 'b'], duels, tiers)
    expect(r.map(x => x.key)).toEqual(['b', 'a'])
    expect(r.map(x => x.tier)).toEqual(['great', 'okay'])
  })

  it('puts Top picks above Great, and orders the games inside a tier by their duels', () => {
    const tiers: Record<string, Tier> = { a: 'great', b: 'great', c: 'top', d: 'good' }
    const duels: Duel[] = [{ a: 'b', b: 'a', winner: 'b' }, { a: 'b', b: 'a', winner: 'b' }]
    expect(rate(['a', 'b', 'c', 'd'], duels, tiers).map(x => x.key)).toEqual(['c', 'b', 'a', 'd'])
  })

  it('spreads scores down the whole ladder, best tier first', () => {
    const tiers: Record<string, Tier> = { a: 'top', b: 'great', c: 'good', d: 'okay' }
    const r = rate(['a', 'b', 'c', 'd'], [], tiers)
    expect(r.map(x => x.score)).toEqual([10, 7, 4, 1])
  })
  it('survives contradictions (a>b>c>a) without breaking', () => {
    const duels: Duel[] = [
      { a: 'a', b: 'b', winner: 'a' },
      { a: 'b', b: 'c', winner: 'b' },
      { a: 'c', b: 'a', winner: 'c' },
    ]
    const r = rate(['a', 'b', 'c'], duels, {})
    expect(r).toHaveLength(3)
    expect(Math.abs(r[0].rating - r[2].rating)).toBeLessThan(0.1)
  })

  it('grows confidence and shrinks the error with more duels', () => {
    const few = rate(['a', 'b'], [{ a: 'a', b: 'b', winner: 'a' }], {})
    const many = rate(['a', 'b'], Array.from({ length: 10 }, () => ({ a: 'a', b: 'b', winner: 'a' as string })), {})
    expect(few[0].confidence).toBe('low')
    expect(many[0].confidence).toBe('high')
    expect(many[0].se).toBeLessThan(few[0].se)
  })

  it('ignores duels about games that are no longer in the list', () => {
    const r = rate(['a', 'b'], [{ a: 'a', b: 'gone', winner: 'gone' }], { a: 'good', b: 'good' })
    expect(r).toHaveLength(2)
  })
})

describe('nextPair', () => {
  const fixed = () => 0.99

  it('needs at least two games', () => {
    expect(nextPair(['a'], [], {})).toBeNull()
  })

  it('never pairs games from different tiers, even neighbouring ones', () => {
    expect(nextPair(['a', 'b'], [], { a: 'great', b: 'okay' })).toBeNull()
    expect(nextPair(['a', 'b'], [], { a: 'top', b: 'great' })).toBeNull()
    expect(nextPair(['a', 'b'], [], { a: 'good', b: 'good' })).not.toBeNull()
  })

  it('skips a pair already answered while a fresh one exists', () => {
    const duels: Duel[] = [{ a: 'a', b: 'b', winner: 'a' }]
    const pair = nextPair(['a', 'b', 'c'], duels, {}, fixed)!
    expect([...pair].sort()).not.toEqual(['a', 'b'])
  })

  it('repeats a pair once every pair has been answered', () => {
    const duels: Duel[] = [{ a: 'a', b: 'b', winner: 'a' }]
    expect(nextPair(['a', 'b'], duels, {}, fixed)).not.toBeNull()
  })

  it('prefers the game whose position is least certain', () => {
    const duels: Duel[] = Array.from({ length: 8 }, () => ({ a: 'a', b: 'b', winner: null as string | null }))
    const pair = nextPair(['a', 'b', 'c'], duels, {}, fixed)!
    expect(pair).toContain('c')
  })
})

describe('withoutGame', () => {
  it('drops every duel the game was in and keeps the rest', () => {
    const duels: Duel[] = [
      { a: 'a', b: 'b', winner: 'a' },
      { a: 'b', b: 'c', winner: 'b' },
      { a: 'c', b: 'a', winner: null },
    ]
    expect(withoutGame(duels, 'a')).toEqual([{ a: 'b', b: 'c', winner: 'b' }])
  })

  it('lets a game be placed afresh: its old wins no longer count', () => {
    const duels: Duel[] = Array.from({ length: 6 }, () => ({ a: 'a', b: 'b', winner: 'a' as string }))
    expect(rate(['a', 'b'], duels, {})[0].key).toBe('a')
    const after = [...withoutGame(duels, 'a'), { a: 'a', b: 'b', winner: 'b' as string }]
    expect(rate(['a', 'b'], after, {})[0].key).toBe('b')
  })
})

describe('tier ladder', () => {
  it('runs from Top picks down to Okay, and tierAbove steps up one', () => {
    expect(TIERS).toEqual(['top', 'great', 'good', 'okay'])
    expect(tierAbove('okay')).toBe('good')
    expect(tierAbove('good')).toBe('great')
    expect(tierAbove('great')).toBe('top')
    expect(tierAbove('top')).toBeNull()
  })
})
