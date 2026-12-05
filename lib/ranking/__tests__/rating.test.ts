import { isReaction, REACTIONS, rate, nextPair, nextGroup, withoutGame, tierAbove, TIERS, Duel, Tier, reactionOutcome, recheckWeight, quickDuelsNeeded, bandLabel } from '../rating'

const keys = ['a', 'b', 'c', 'd']

describe('rate', () => {
  it('returns nothing until a game has a tier or a duel', () => {
    expect(rate(keys, [], {})).toEqual([])
  })

  it('orders games by duel wins; with so few duels nobody is clearly on top, so scores stay near the middle', () => {
    const duels: Duel[] = [
      { a: 'a', b: 'b', winner: 'a' },
      { a: 'b', b: 'c', winner: 'b' },
      { a: 'c', b: 'd', winner: 'c' },
      { a: 'a', b: 'd', winner: 'a' },
    ]
    const r = rate(keys, duels, {})
    expect(r.map(x => x.key)).toEqual(['a', 'b', 'c', 'd'])
    expect(r.map(x => x.rank)).toEqual([1, 2, 3, 4])
    // never higher further down the list, always on the 1-10 scale
    for (let i = 1; i < r.length; i++) expect(r[i].score).toBeLessThanOrEqual(r[i - 1].score)
    for (const g of r) { expect(g.score).toBeGreaterThanOrEqual(1); expect(g.score).toBeLessThanOrEqual(10) }
    expect(r[0].score).toBeGreaterThan(r[3].score)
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

describe('nextGroup (best of N)', () => {
  const fixed = () => 0.5
  const great = (...ks: string[]) => Object.fromEntries(ks.map(k => [k, 'great' as Tier]))

  it('picks four distinct games from one tier', () => {
    const ks = ['a', 'b', 'c', 'd', 'e', 'f']
    const g = nextGroup(ks, [], great(...ks), 4, fixed)!
    expect(g).toHaveLength(4)
    expect(new Set(g).size).toBe(4)
  })

  it('never mixes tiers', () => {
    const tiers: Record<string, Tier> = { a: 'great', b: 'great', c: 'great', d: 'good', e: 'good', f: 'good', g: 'okay' }
    for (let i = 0; i < 20; i++) {
      const g = nextGroup(Object.keys(tiers), [], tiers, 4, Math.random)!
      expect(new Set(g.map(k => tiers[k])).size).toBe(1)
    }
  })

  it('shrinks to the tier when it has only three games', () => {
    const g = nextGroup(['a', 'b', 'c', 'x'], [], { a: 'great', b: 'great', c: 'great', x: 'good' }, 4, fixed)!
    expect([...g].sort()).toEqual(['a', 'b', 'c'])
  })

  it('returns null when no tier has three games', () => {
    expect(nextGroup(['a', 'b', 'c'], [], { a: 'great', b: 'great', c: 'good' }, 4, fixed)).toBeNull()
    expect(nextGroup([], [], {}, 4, fixed)).toBeNull()
  })

  it('builds the group around a game whose position is still uncertain', () => {
    const ks = ['a', 'b', 'c', 'd', 'e', 'f']
    const duels: Duel[] = []
    for (let i = 0; i < 10; i++) for (const [x, y] of [['a', 'b'], ['b', 'c'], ['c', 'd'], ['a', 'd']]) duels.push({ a: x, b: y, winner: i % 2 ? x : y })
    const g = nextGroup(ks, duels, great(...ks), 4, fixed)!
    expect(g.includes('e') || g.includes('f')).toBe(true) // never duelled yet
  })
})

describe('reactionOutcome', () => {
  // inside "great", a > b > c; d is alone in "good"
  const tiers: Record<string, Tier> = { a: 'great', b: 'great', c: 'great', d: 'good' }
  const duels: Duel[] = [
    { a: 'a', b: 'b', winner: 'a' },
    { a: 'b', b: 'c', winner: 'b' },
  ]
  const all = ['a', 'b', 'c', 'd']

  it('gives a game with no tier its first one', () => {
    expect(reactionOutcome('x', '-', [], {})).toEqual({ tier: 'okay' })
    expect(reactionOutcome('x', '+', [], {})).toEqual({ tier: 'good' })
    expect(reactionOutcome('x', '++', [], {})).toEqual({ tier: 'great' })
  })

  it('never changes the tier of a game that has one; it adds a weighted duel with a neighbour in the tier', () => {
    const o = reactionOutcome('c', '+', duels, tiers, 'bga:1')
    expect(o.tier).toBeUndefined()
    expect(o.duel).toEqual({ a: 'c', b: 'b', winner: 'c', w: 0.5, ref: 'bga:1' }) // b is just above c
  })

  it('++ reaches two places up and counts fully; − loses to the game just below', () => {
    expect(reactionOutcome('c', '++', duels, tiers).duel).toMatchObject({ b: 'a', winner: 'c', w: 1 })
    expect(reactionOutcome('a', '-', duels, tiers).duel).toMatchObject({ b: 'b', winner: 'b', w: 0.5 })
  })

  it('= (as expected) neither sets a tier nor adds a duel', () => {
    expect(reactionOutcome('x', '=', [], {})).toEqual({})
    expect(reactionOutcome('b', '=', duels, tiers, 'bga:1')).toEqual({})
  })

  it('cannot move a game past the edge of its tier', () => {
    expect(reactionOutcome('a', '++', duels, tiers)).toEqual({})
    expect(reactionOutcome('c', '-', duels, tiers)).toEqual({})
    expect(reactionOutcome('d', '+', duels, tiers)).toEqual({})
  })

  it('moves a game up inside its tier, more for ++ than +, and never above a higher tier or out of its own', () => {
    const rating = (r: ReturnType<typeof rate>, k: string) => r.find(g => g.key === k)!
    const base = rate(all, duels, tiers)
    const plus = reactionOutcome('c', '+', duels, tiers).duel!
    const pp = reactionOutcome('c', '++', duels, tiers).duel!
    const afterPlus = rate(all, [...duels, plus], tiers)
    const afterPP = rate(all, [...duels, pp], tiers)
    expect(rating(afterPlus, 'c').rating).toBeGreaterThan(rating(base, 'c').rating)
    expect(rating(afterPP, 'c').rating).toBeGreaterThan(rating(afterPlus, 'c').rating)
    expect(rating(afterPP, 'c').tier).toBe('great')
    expect(rating(afterPP, 'd').rank).toBe(4) // a lower tier still ranks below
  })
})

describe('re-checking a nudged game', () => {
  const nudge = (key: string, against: string, w: number): Duel => ({ a: key, b: against, winner: key, w, ref: 'bga:9' })
  const real = (a: string, b: string): Duel => ({ a, b, winner: a })

  it('a nudge asks for re-checking in proportion to its weight, and duels settle it', () => {
    expect(recheckWeight([nudge('x', 'y', 0.5)]).get('x')).toBe(1)
    expect(recheckWeight([nudge('x', 'y', 1)]).get('x')).toBe(2)
    expect(recheckWeight([nudge('x', 'y', 1), real('x', 'z')]).get('x')).toBe(1)
    expect(recheckWeight([nudge('x', 'y', 1), real('x', 'z'), real('w', 'x')]).has('x')).toBe(false)
  })

  it('only the nudged game is re-checked, not the neighbour it was set against', () => {
    expect(recheckWeight([nudge('x', 'y', 1)]).has('y')).toBe(false)
  })

  it('never asks for more than the cap, however many duels the tier calls for', () => {
    const tiers: Record<string, Tier> = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i === 0 ? 'x' : `g${i}`, 'great' as Tier]))
    expect(quickDuelsNeeded(12, true)).toBe(5)
    expect(recheckWeight([nudge('x', 'g1', 1)], tiers).get('x')).toBe(4)
  })

  describe('until it has found its place', () => {
    const tierOf = (n: number): Record<string, Tier> => Object.fromEntries(Array.from({ length: n }, (_, i) => [i === 0 ? 'x' : `g${i}`, 'great' as Tier]))
    const duelsWith = (opponents: string[]): Duel[] => opponents.map(o => real('x', o))

    it('asks about as many duels as it takes to find a place among the tier\'s games, 3 to 5', () => {
      expect(quickDuelsNeeded(10)).toBe(5)
      expect(quickDuelsNeeded(6)).toBe(4)
      expect(quickDuelsNeeded(3)).toBe(2) // never more than there are other games
      expect(quickDuelsNeeded(10, true)).toBe(5)
      expect(quickDuelsNeeded(6, true)).toBe(5)
      expect(quickDuelsNeeded(2)).toBe(1)
    })

    it('stays pending after one or two duels in a tier of ten, and clears after the fifth', () => {
      const tiers = tierOf(10)
      const nudged = [nudge('x', 'g1', 0.5)]
      expect(recheckWeight(nudged, tiers).get('x')).toBe(4)
      expect(recheckWeight([...nudged, ...duelsWith(['g2'])], tiers).get('x')).toBe(4)
      expect(recheckWeight([...nudged, ...duelsWith(['g2', 'g3', 'g4'])], tiers).get('x')).toBe(2)
      expect(recheckWeight([...nudged, ...duelsWith(['g2', 'g3', 'g4', 'g5'])], tiers).get('x')).toBe(1)
      expect(recheckWeight([...nudged, ...duelsWith(['g2', 'g3', 'g4', 'g5', 'g6'])], tiers).has('x')).toBe(false)
    })

    it('a smaller tier settles sooner', () => {
      const tiers = tierOf(4)
      expect(recheckWeight([nudge('x', 'g1', 0.5), ...duelsWith(['g2', 'g3'])], tiers).get('x')).toBe(1)
      expect(recheckWeight([nudge('x', 'g1', 0.5), ...duelsWith(['g2', 'g3', 'g1'])], tiers).has('x')).toBe(false)
    })

    it('a newer nudge starts the count again', () => {
      const tiers = tierOf(6)
      const first = [nudge('x', 'g1', 1), ...duelsWith(['g2', 'g3', 'g4', 'g5'])]
      expect(recheckWeight(first, tiers).get('x')).toBe(1)
      expect(recheckWeight([...first, nudge('x', 'g1', 1)], tiers).get('x')).toBe(4)
    })

    it('counts the duels the game was the second name in as well', () => {
      const tiers = tierOf(4)
      const nudged = [nudge('x', 'g1', 0.5)]
      expect(recheckWeight([...nudged, real('g2', 'x'), real('g3', 'x'), real('g1', 'x')], tiers).has('x')).toBe(false)
    })
  })

  describe('duel selection', () => {
    const tiers: Record<string, Tier> = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map(k => [k, 'great' as Tier]))
    const keys = Object.keys(tiers)
    // plenty of settled duels, so no game is uncertain by itself
    const settled: Duel[] = []
    for (let r = 0; r < 3; r++) for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) settled.push(real(keys[i], keys[j]))
    const fixed = () => 0.5

    it('a freshly nudged game is shown in the next pair', () => {
      const [x, y] = nextPair(keys, [...settled, nudge('d', 'c', 1)], tiers, fixed)!
      expect([x, y]).toContain('d')
    })

    it('and in the next best-of-N group', () => {
      expect(nextGroup(keys, [...settled, nudge('e', 'd', 1)], tiers, 4, fixed)).toContain('e')
    })

    it('`must` forces the pair and the group to include that game', () => {
      for (const k of keys) {
        expect(nextPair(keys, settled, tiers, Math.random, k)).toContain(k)
        expect(nextGroup(keys, settled, tiers, 4, Math.random, k)).toContain(k)
      }
    })

    it('`must` is ignored when the game is not among the keys', () => {
      expect(nextPair(keys, settled, tiers, Math.random, 'zzz')).not.toBeNull()
    })

    it('goes back to normal once the re-checking duels were played', () => {
      const after = [...settled, nudge('d', 'c', 1), real('d', 'a'), real('d', 'b'), real('d', 'c'), real('d', 'e'), real('d', 'f')]
      expect(recheckWeight(after, tiers).has('d')).toBe(false)
    })
  })
})

describe('a nudge is about one game only', () => {
  const ks = ['a', 'b', 'c', 'd', 'e', 'f']
  const tiers: Record<string, Tier> = Object.fromEntries(ks.map(k => [k, 'great' as Tier]))
  const real = (x: string, y: string): Duel => ({ a: x, b: y, winner: x })
  const base: Duel[] = [real('a', 'b'), real('b', 'c'), real('c', 'd'), real('d', 'e'), real('e', 'f'), real('a', 'c'), real('c', 'e')]
  const nudge: Duel = { a: 'e', b: 'c', winner: 'e', w: 1, ref: 'bga:9' }
  const ranks = (d: Duel[]) => Object.fromEntries(rate(ks, d, tiers).map(r => [r.key, r]))

  it('lifts the nudged game', () => {
    expect(ranks([...base, nudge]).e.rating).toBeGreaterThan(ranks(base).e.rating)
  })

  it('leaves the game it was set against exactly where it was, and its duel count', () => {
    const before = ranks(base), after = ranks([...base, nudge])
    expect(after.c.duels).toBe(before.c.duels)
    // the neighbour keeps its place relative to every game that was not nudged
    const others = ['a', 'b', 'c', 'd', 'f']
    const order = (r: typeof before) => [...others].sort((x, y) => r[y].rating - r[x].rating)
    expect(order(after)).toEqual(order(before))
  })

  it('a nudge that lowers a game (it loses to the one below) lowers only that game', () => {
    const down: Duel = { a: 'b', b: 'c', winner: 'c', w: 0.5, ref: 'bga:9' }
    const before = ranks(base), after = ranks([...base, down])
    expect(after.b.rating).toBeLessThan(before.b.rating)
    expect(after.c.duels).toBe(before.c.duels)
  })
})

describe('games with no duels yet', () => {
  const ks = ['a', 'b', 'c', 'd', 'e']
  const tiers: Record<string, Tier> = Object.fromEntries(ks.map(k => [k, 'great' as Tier]))
  const real = (x: string, y: string): Duel => ({ a: x, b: y, winner: x })

  it('sit at the bottom of their tier, whatever rating the tier prior gives them', () => {
    // a, b, c have duels (and low ratings, since each lost a lot); d and e have none
    const duels = [real('c', 'b'), real('c', 'a'), real('b', 'a'), real('c', 'a'), real('c', 'b'), real('b', 'a')]
    const rated = rate(ks, duels, tiers)
    expect(rated.map(r => r.key).slice(0, 3).sort()).toEqual(['a', 'b', 'c'])
    expect(rated.slice(3).map(r => r.key).sort()).toEqual(['d', 'e'])
    expect(rated.slice(3).every(r => r.duels === 0)).toBe(true)
  })

  it('do not stay there: one duel puts a game among the others', () => {
    const duels = [real('c', 'b'), real('c', 'a'), real('b', 'a'), real('d', 'a')]
    const rated = rate(ks, duels, tiers)
    expect(rated[rated.length - 1].key).toBe('e')
    expect(rated.find(r => r.key === 'd')!.rank).toBeLessThan(rated.find(r => r.key === 'e')!.rank)
  })

  it('stay inside their own tier: a better tier still ranks above', () => {
    const t: Record<string, Tier> = { a: 'good', b: 'good', c: 'top' }
    const rated = rate(['a', 'b', 'c'], [real('a', 'b')], t)
    expect(rated.map(r => r.key)).toEqual(['c', 'a', 'b'])
  })

  it('do not take the place of a neighbour in a nudge', () => {
    // e has no duels and the lowest place; a game nudged up goes against the dueled game above it
    const duels = [real('a', 'b'), real('b', 'c'), real('a', 'c')]
    const out = reactionOutcome('c', '+', duels, tiers, 'bga:9')
    expect(out.duel?.b).toBe('b')
  })
})

describe('score follows how sure the order is', () => {
  const real = (x: string, y: string): Duel => ({ a: x, b: y, winner: x })
  const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  const great: Record<string, Tier> = Object.fromEntries(many.map(k => [k, 'great' as Tier]))

  it('a clear leader and a clear last keep the ends of the scale', () => {
    const duels: Duel[] = []
    for (let r = 0; r < 6; r++) for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) duels.push(real(many[i], many[j]))
    const r = rate(many, duels, great)
    expect(r[0].score).toBe(10)
    expect(r[7].score).toBe(1)
  })

  it('games that cannot be told apart share (nearly) one score instead of a step per place', () => {
    // b..h are level with each other; a beats them all
    const duels: Duel[] = []
    for (let r = 0; r < 6; r++) for (const k of many.slice(1)) duels.push(real('a', k))
    for (let r = 0; r < 2; r++) for (let i = 1; i < 8; i++) for (let j = i + 1; j < 8; j++) { duels.push(real(many[i], many[j])); duels.push(real(many[j], many[i])) }
    const r = rate(many, duels, great)
    const crowd = r.filter(x => x.key !== 'a').map(x => x.score)
    const stepIfPlaced = 9 / 7 // the old scale: ~1.3 points per place
    expect(Math.max(...crowd) - Math.min(...crowd)).toBeLessThan(stepIfPlaced * 4) // far less than the 6 places it spans
    expect(r[0].score).toBeGreaterThan(Math.max(...crowd))
  })

  it('games with no duels keep a score from their own place', () => {
    const r = rate(['a', 'b', 'c'], [], { a: 'great', b: 'great', c: 'great' })
    expect(r.map(x => x.score)).toEqual([10, 5.5, 1])
  })
})

describe('bands', () => {
  const real = (x: string, y: string): Duel => ({ a: x, b: y, winner: x })
  const ks = Array.from({ length: 12 }, (_, i) => `g${String(i).padStart(2, '0')}`)
  const tiers: Record<string, Tier> = Object.fromEntries(ks.map(k => [k, 'great' as Tier]))
  // a settled order g00 > g01 > ..., each pair meeting `rounds` times (sparser for far-apart pairs)
  const duelsFor = (rounds: number): Duel[] => {
    const d: Duel[] = []
    for (let r = 0; r < rounds; r++) for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < Math.min(ks.length, i + 4); j++) d.push(real(ks[i], ks[j]))
    return d
  }

  it('split a tier into contiguous groups that cover every dueled game once', () => {
    const rated = rate(ks, duelsFor(3), tiers)
    const bands = rated.map(r => r.band!)
    expect(bands.every(b => !!b)).toBe(true)
    let expectedFirst = 1
    for (const b of [...new Set(bands)]) { expect(b.first).toBe(expectedFirst); expectedFirst = b.last + 1 }
    expect(expectedFirst).toBe(ks.length + 1)
    expect(bands[0].index).toBe(1)
    expect(bands[bands.length - 1].index).toBe(bands[0].count)
  })

  it('games in one place share one score, and a lower place never scores higher', () => {
    const rated = rate(ks, duelsFor(2), tiers)
    for (const r of rated) for (const o of rated) if (r.band === o.band) expect(r.score).toBe(o.score)
    for (let i = 1; i < rated.length; i++) expect(rated[i].score).toBeLessThanOrEqual(rated[i - 1].score)
  })

  it('more duels make more, narrower bands', () => {
    const few = rate(ks, duelsFor(1), tiers), many = rate(ks, duelsFor(12), tiers)
    expect(many[0].band!.count).toBeGreaterThan(few[0].band!.count)
    const widest = (rs: typeof few) => Math.max(...rs.map(r => r.band!.size))
    expect(widest(many)).toBeLessThanOrEqual(widest(few))
  })

  it('a game with no duels is in no place, and tiers are never mixed in one place', () => {
    const t: Record<string, Tier> = { a: 'top', b: 'okay', c: 'okay', d: 'okay' }
    const rated = rate(['a', 'b', 'c', 'd'], [real('b', 'c')], t)
    expect(rated.find(r => r.key === 'd')!.band).toBeUndefined()
    expect(rated.find(r => r.key === 'a')).toBeDefined()
    const b = rated.find(r => r.key === 'b')!, c = rated.find(r => r.key === 'c')!
    expect(b.band!.last).toBeLessThanOrEqual(3)
    expect(c.band!.first).toBeGreaterThanOrEqual(2)
  })

  it('names a place, or says there are no duels yet', () => {
    const rated = rate(ks, duelsFor(2), tiers)
    expect(bandLabel(rated[0])).toMatch(/^Great · place 1 of \d+$/)
    expect(bandLabel({})).toBe('no duels yet')
  })
})

describe('isReaction', () => {
  it('knows = (as expected), listed first', () => {
    expect(isReaction('=')).toBe(true)
    expect(REACTIONS).toEqual(['=', '-', '+', '++'])
    expect(isReaction('==')).toBe(false)
  })
})
