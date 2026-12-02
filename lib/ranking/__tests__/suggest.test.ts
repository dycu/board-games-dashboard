import { suggestMoves, testCandidates, moveStatus, boundaryPair } from '../suggest'
import { Duel, Tier, tierBelow, tierAbove } from '../rating'

const fixed = () => 0.5

// n games in one tier, in a strict order g0 > g1 > ..., every pair met `times` times
function ladder(prefix: string, n: number, times: number): { keys: string[]; duels: Duel[] } {
  const keys = Array.from({ length: n }, (_, i) => `${prefix}${i}`)
  const duels: Duel[] = []
  for (let t = 0; t < times; t++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) duels.push({ a: keys[i], b: keys[j], winner: keys[i] })
  return { keys, duels }
}
// `winner` beats each of `losers` once, one duel per entry
const wins = (winner: string, losers: string[]): Duel[] => losers.map(l => ({ a: winner, b: l, winner }))
const tiersOf = (keys: string[], tier: Tier) => Object.fromEntries(keys.map(k => [k, tier]))

describe('tier steps', () => {
  it('tierBelow mirrors tierAbove', () => {
    expect(tierBelow('top')).toBe('great')
    expect(tierBelow('okay')).toBeNull()
    expect(tierAbove('top')).toBeNull()
  })
})

describe('testCandidates inside a tier', () => {
  it('proposes the clear winner at the top of a tier for promotion, and the clear loser for demotion', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const s = testCandidates(keys, duels, tiersOf(keys, 'great'))
    const promote = s.find(x => x.kind === 'promote')!
    const demote = s.find(x => x.kind === 'demote')!
    expect(promote).toMatchObject({ key: 'g0', from: 'great', to: 'top' })
    expect(promote.within).toMatchObject({ rank: 1, size: 8 })
    expect(promote.within!.wins).toBe(promote.within!.total)
    expect(demote).toMatchObject({ key: 'g7', from: 'great', to: 'good' })
  })

  it('lists promotions before demotions', () => {
    const { keys, duels } = ladder('g', 8, 3)
    expect(testCandidates(keys, duels, tiersOf(keys, 'great')).map(s => s.kind)).toEqual(['promote', 'demote'])
  })

  it('never proposes going above the top tier or below the bottom one', () => {
    const top = ladder('t', 8, 3)
    expect(testCandidates(top.keys, top.duels, tiersOf(top.keys, 'top')).map(s => s.kind)).toEqual(['demote'])
    const okay = ladder('o', 8, 3)
    expect(testCandidates(okay.keys, okay.duels, tiersOf(okay.keys, 'okay')).map(s => s.kind)).toEqual(['promote'])
  })

  it('says nothing for a tier too small to have a top, or without enough duels behind it', () => {
    const small = ladder('s', 5, 5)
    expect(testCandidates(small.keys, small.duels, tiersOf(small.keys, 'great'))).toEqual([])
    const thin = ladder('t', 8, 1) // 7 duels per game: enough games, but let one duel less decide...
    const fewDuels = thin.duels.slice(0, 6)
    expect(testCandidates(thin.keys, fewDuels, tiersOf(thin.keys, 'great'))).toEqual([])
  })

  it('says nothing when the order inside the tier is just noise', () => {
    const keys = Array.from({ length: 8 }, (_, i) => `n${i}`)
    const duels: Duel[] = []
    let flip = 0
    for (let t = 0; t < 6; t++) for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) duels.push({ a: keys[i], b: keys[j], winner: (flip++ * 7919) % 2 ? keys[i] : keys[j] })
    expect(testCandidates(keys, duels, tiersOf(keys, 'great'))).toEqual([])
  })

  it('inside-tier results alone never become a move, however clear they are', () => {
    // the top of any tier wins most of its duels by definition, so proposing on that
    // would feed games upward without end
    const { keys, duels } = ladder('g', 8, 3)
    expect(suggestMoves(keys, duels, tiersOf(keys, 'great'))).toEqual([])
  })

  it('counts the results across the boundary so far, towards the number a move needs', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const ups = ['u1', 'u2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(ups, 'top') }
    const none = testCandidates([...keys, ...ups], duels, all).find(c => c.key === 'g0')!
    expect(none.evidence).toMatchObject({ surprising: 0, expected: 0, needed: 4 })
    const some: Duel[] = [{ a: 'g0', b: 'u1', winner: 'g0' }, { a: 'g0', b: 'u2', winner: 'u2' }, { a: 'g0', b: 'u1', winner: 'g0' }]
    expect(testCandidates([...keys, ...ups], [...duels, ...some], all).find(c => c.key === 'g0')!.evidence).toMatchObject({ surprising: 2, expected: 1 })
  })

  it('says how many more wins in a row would make it a suggestion', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const ups = ['u1', 'u2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(ups, 'top') }
    const results = (w: number, l: number): Duel[] => [
      ...Array.from({ length: w }, (_, i) => ({ a: 'g0', b: ups[i % 2], winner: 'g0' })),
      ...Array.from({ length: l }, (_, i) => ({ a: 'g0', b: ups[i % 2], winner: ups[i % 2] })),
    ]
    const ev = (w: number, l: number) => testCandidates([...keys, ...ups], [...duels, ...results(w, l)], all).find(c => c.key === 'g0')?.evidence
    expect(ev(5, 3)).toMatchObject({ surprising: 5, expected: 3, winsToGo: 4 }) // 9 of 12 = 75%
    expect(ev(1, 0)).toMatchObject({ winsToGo: 3 }) // four results are needed first
    expect(ev(3, 0)).toMatchObject({ winsToGo: 1 })
  })

  it('stops listing a game that has been tested enough and stays: fewer than half of its results for the move', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const ups = ['u1', 'u2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(ups, 'top') }
    const mostlyLost: Duel[] = [
      { a: 'g0', b: 'u1', winner: 'g0' }, { a: 'g0', b: 'u2', winner: 'u2' }, { a: 'g0', b: 'u1', winner: 'u1' }, { a: 'g0', b: 'u2', winner: 'u2' },
    ]
    expect(testCandidates([...keys, ...ups], [...duels, ...mostlyLost], all).map(c => c.key)).not.toContain('g0')
    const fewResults = mostlyLost.slice(0, 3) // not enough results to call it
    expect(testCandidates([...keys, ...ups], [...duels, ...fewResults], all).map(c => c.key)).toContain('g0')
  })

  it('stops listing a game after twelve results without a suggestion: it has been decided', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const ups = ['u1', 'u2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(ups, 'top') }
    // 7 for the move, 5 against = 58%: undecided, but tested thoroughly
    const results = (w: number, l: number): Duel[] => [
      ...Array.from({ length: w }, (_, i) => ({ a: 'g0', b: ups[i % 2], winner: 'g0' })),
      ...Array.from({ length: l }, (_, i) => ({ a: 'g0', b: ups[i % 2], winner: ups[i % 2] })),
    ]
    expect(testCandidates([...keys, ...ups], [...duels, ...results(5, 3)], all).map(c => c.key)).toContain('g0') // 8 results: still open
    expect(testCandidates([...keys, ...ups], [...duels, ...results(7, 5)], all).map(c => c.key)).not.toContain('g0')
  })

  it('leaves out a game that was put off with "Not now", until there are more duels', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const all = tiersOf(keys, 'great')
    const at = duels.filter(d => d.a === 'g0' || d.b === 'g0').length
    const dismissed = { g0: { tier: 'great' as Tier, duels: at } }
    expect(testCandidates(keys, duels, all, dismissed).map(c => c.key)).not.toContain('g0')
    expect(testCandidates(keys, duels, all, {}).map(c => c.key)).toContain('g0')
  })

  it('leaves out a game already proposed on boundary evidence', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const ups = ['u1', 'u2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(ups, 'top') }
    const cross: Duel[] = ['u1', 'u2', 'u1', 'u2'].map(u => ({ a: 'g0', b: u, winner: 'g0' }))
    const withBoundary = [...duels, ...cross]
    expect(testCandidates([...keys, ...ups], withBoundary, all).map(c => c.key)).not.toContain('g0')
    expect(suggestMoves([...keys, ...ups], withBoundary, all).map(c => c.key)).toContain('g0')
  })
})

describe('suggestMoves across a boundary', () => {
  const tiers: Record<string, Tier> = { u1: 'top', u2: 'top', l1: 'great', l2: 'great' }

  it('proposes promoting a game that keeps beating the tier above it', () => {
    const s = suggestMoves(Object.keys(tiers), wins('l1', ['u1', 'u2', 'u1', 'u2']), tiers)
    expect(s.find(x => x.key === 'l1')).toMatchObject({ kind: 'promote', from: 'great', to: 'top', boundary: { for: ['u1', 'u2', 'u1', 'u2'], against: [] } })
  })

  it('proposes demoting an upper game that keeps losing to the tier below', () => {
    const duels: Duel[] = ['l1', 'l2', 'l1', 'l2'].map(l => ({ a: 'u1', b: l, winner: l }))
    const s = suggestMoves(Object.keys(tiers), duels, tiers)
    expect(s.find(x => x.key === 'u1')).toMatchObject({ kind: 'demote', from: 'top', to: 'great' })
  })

  it('needs four surprising results and a clear majority', () => {
    expect(suggestMoves(Object.keys(tiers), wins('l1', ['u1', 'u2', 'u1']), tiers).filter(s => s.key === 'l1')).toEqual([]) // three is not enough
    const mixed: Duel[] = [...wins('l1', ['u1', 'u2', 'u1', 'u2']), { a: 'l1', b: 'u1', winner: 'u1' }, { a: 'l1', b: 'u2', winner: 'u2' }]
    expect(suggestMoves(Object.keys(tiers), mixed, tiers).filter(s => s.key === 'l1')).toEqual([]) // 4 of 6 is not a clear majority
    const mostly: Duel[] = [...wins('l1', ['u1', 'u2', 'u1', 'u2', 'u1', 'u2']), { a: 'l1', b: 'u1', winner: 'u1' }]
    expect(suggestMoves(Object.keys(tiers), mostly, tiers).map(s => s.key)).toContain('l1') // 6 of 7 is
  })

  it('ignores ties and duels between tiers that are not neighbours', () => {
    const tied: Duel[] = ['u1', 'u2', 'u1', 'u2'].map(u => ({ a: 'l1', b: u, winner: null }))
    expect(suggestMoves(Object.keys(tiers), tied, tiers)).toEqual([])
    const far: Record<string, Tier> = { u: 'top', l: 'good', l2: 'good' }
    const farDuels: Duel[] = ['l', 'l2', 'l', 'l2', 'l', 'l2'].map(l => ({ a: l, b: 'u', winner: l }))
    expect(suggestMoves(Object.keys(far), farDuels, far)).toEqual([])
  })

  it('lets boundary evidence decide over a strong showing inside the tier', () => {
    // top of its tier by results inside Great, but it keeps losing to Good games
    const { keys, duels } = ladder('g', 8, 3)
    const goods = ['x1', 'x2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(goods, 'good') }
    const cross: Duel[] = ['x1', 'x2', 'x1', 'x2'].map(x => ({ a: 'g0', b: x, winner: x }))
    const s = suggestMoves([...keys, ...goods], [...duels, ...cross], all)
    expect(s.find(x => x.key === 'g0')).toMatchObject({ kind: 'demote', from: 'great', to: 'good' })
  })

  it('says nothing for a game that both beats the tier above and loses to the tier below', () => {
    const tiers: Record<string, Tier> = { u1: 'top', u2: 'top', m: 'great', l1: 'good', l2: 'good' }
    const duels: Duel[] = [
      ...['u1', 'u2', 'u1', 'u2'].map(u => ({ a: 'm', b: u, winner: 'm' })),
      ...['l1', 'l2', 'l1', 'l2'].map(l => ({ a: 'm', b: l, winner: l })),
    ]
    expect(suggestMoves(Object.keys(tiers), duels, tiers).find(x => x.key === 'm')).toBeUndefined()
  })

  it('has no size limit: a game with convincing evidence is proposed whatever the size of the tier above', () => {
    const many = Array.from({ length: 30 }, (_, i) => `u${i}`)
    const tiers: Record<string, Tier> = { ...tiersOf(many, 'top'), c: 'great' }
    const results = wins('c', ['u0', 'u1', 'u0', 'u1'])
    expect(suggestMoves(Object.keys(tiers), results, tiers).map(s => s.key)).toContain('c')
  })

  it('merges inside-tier and boundary evidence for the same move', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const ups = ['u1', 'u2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(ups, 'top') }
    const cross: Duel[] = ['u1', 'u2', 'u1', 'u2'].map(u => ({ a: 'g0', b: u, winner: 'g0' }))
    const p = suggestMoves([...keys, ...ups], [...duels, ...cross], all).find(x => x.key === 'g0')!
    expect(p.within).toBeDefined()
    expect(p.boundary?.for).toEqual(['u1', 'u2', 'u1', 'u2'])
  })
})

describe('moveStatus', () => {
  const tiers: Record<string, Tier> = { u1: 'top', u2: 'top', c: 'great', l1: 'good', l2: 'good' }
  const keys = Object.keys(tiers)
  const status = (duels: Duel[], dismissed = {}) => moveStatus('c', 'promote', keys, duels, tiers, dismissed)

  it('is collecting while there are too few results, with what is still missing', () => {
    expect(status(wins('c', ['u1', 'u2']))).toMatchObject({ state: 'collecting', evidence: { surprising: 2, expected: 0, winsToGo: 2 } })
  })
  it('is a suggestion once the results are convincing, and says so', () => {
    expect(status(wins('c', ['u1', 'u2', 'u1', 'u2']))).toMatchObject({ state: 'suggested', suggestion: { key: 'c', to: 'top' } })
  })
  it('says when a suggestion was dismissed earlier', () => {
    expect(status(wins('c', ['u1', 'u2', 'u1', 'u2']), { c: { tier: 'great', duels: 4 } })).toMatchObject({ state: 'dismissed' })
  })
  it('says when the evidence disagrees with itself, instead of going silent', () => {
    const both = [...wins('c', ['u1', 'u2', 'u1', 'u2']), ...['l1', 'l2', 'l1', 'l2'].map(l => ({ a: 'c', b: l, winner: l }))]
    expect(status(both)).toMatchObject({ state: 'conflict' })
  })
  it('has nothing for a game with no tier above', () => {
    expect(moveStatus('u1', 'promote', keys, [], tiers)).toBeNull()
  })
})

describe('dismissed suggestions', () => {
  const tiers: Record<string, Tier> = { u1: 'top', u2: 'top', l1: 'great' }
  const duels: Duel[] = wins('l1', ['u1', 'u2', 'u1', 'u2'])

  it('stay hidden while the game is in the same tier and has little new evidence', () => {
    expect(suggestMoves(Object.keys(tiers), duels, tiers, { l1: { tier: 'great', duels: 4 } })).toEqual([])
  })

  it('come back after enough new duels', () => {
    const more: Duel[] = Array.from({ length: 8 }, (_, i) => ({ a: 'l1', b: i % 2 ? 'u1' : 'u2', winner: 'l1' }))
    const s = suggestMoves(Object.keys(tiers), [...duels, ...more], tiers, { l1: { tier: 'great', duels: 4 } })
    expect(s.map(x => x.key)).toContain('l1')
  })

  it('come back if the game has moved tier since', () => {
    expect(suggestMoves(Object.keys(tiers), duels, tiers, { l1: { tier: 'good', duels: 4 } }).map(x => x.key)).toContain('l1')
  })
})

describe('boundaryPair opponents', () => {
  const upper = Array.from({ length: 20 }, (_, i) => `u${i}`)

  it('meets each opponent of a wide edge once before any comes round again', () => {
    const duels: Duel[] = []
    const seen: string[] = []
    for (let i = 0; i < 8; i++) {
      const [a, b] = boundaryPair(['x'], upper, duels, Math.random, new Set(), 8)!
      const opponent = a === 'x' ? b : a
      seen.push(opponent)
      duels.push({ a: 'x', b: opponent, winner: 'x' })
    }
    expect(new Set(seen).size).toBe(8)
  })

  it('with the default width, a pair does not repeat before five opponents were met', () => {
    const duels: Duel[] = []
    const seen: string[] = []
    for (let i = 0; i < 5; i++) {
      const [a, b] = boundaryPair(['x'], upper, duels)!
      const opponent = a === 'x' ? b : a
      seen.push(opponent)
      duels.push({ a: 'x', b: opponent, winner: 'x' })
    }
    expect(new Set(seen).size).toBe(5)
  })
})

describe('boundaryPair', () => {
  it('pairs a game of the lower tier with a game of the upper tier', () => {
    const p = boundaryPair(['l1', 'l2', 'l3'], ['u1', 'u2', 'u3'], [], fixed)!
    expect(p.filter(k => k.startsWith('l'))).toHaveLength(1)
    expect(p.filter(k => k.startsWith('u'))).toHaveLength(1)
  })

  it('is null when either tier is empty', () => {
    expect(boundaryPair([], ['u1'], [], fixed)).toBeNull()
    expect(boundaryPair(['l1'], [], [], fixed)).toBeNull()
  })

  it('takes the best of the lower tier and the weakest of the upper one, as many from each edge as the width says', () => {
    const lower = ladder('l', 6, 3)
    const upper = ladder('u', 6, 3)
    for (let i = 0; i < 20; i++) {
      const [x, y] = boundaryPair(lower.keys, upper.keys, [...lower.duels, ...upper.duels], Math.random, new Set(), 3)!
      const l = x.startsWith('l') ? x : y
      const u = x.startsWith('u') ? x : y
      expect(['l0', 'l1', 'l2']).toContain(l)
      expect(['u3', 'u4', 'u5']).toContain(u)
    }
  })

  it('prefers pairs that have not met', () => {
    const lower = ['l1']
    const upper = ['u1', 'u2', 'u3']
    const met: Duel[] = [{ a: 'l1', b: 'u1', winner: 'l1' }, { a: 'l1', b: 'u2', winner: 'l1' }]
    const p = boundaryPair(lower, upper, met, fixed)!
    expect(p).toContain('u3')
  })
})
