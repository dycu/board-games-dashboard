import { suggestMoves, boundaryPair } from '../suggest'
import { Duel, Tier, tierBelow, tierAbove } from '../rating'

const fixed = () => 0.5

// n games in one tier, in a strict order g0 > g1 > ..., every pair met `times` times
function ladder(prefix: string, n: number, times: number): { keys: string[]; duels: Duel[] } {
  const keys = Array.from({ length: n }, (_, i) => `${prefix}${i}`)
  const duels: Duel[] = []
  for (let t = 0; t < times; t++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) duels.push({ a: keys[i], b: keys[j], winner: keys[i] })
  return { keys, duels }
}
const tiersOf = (keys: string[], tier: Tier) => Object.fromEntries(keys.map(k => [k, tier]))

describe('tier steps', () => {
  it('tierBelow mirrors tierAbove', () => {
    expect(tierBelow('top')).toBe('great')
    expect(tierBelow('okay')).toBeNull()
    expect(tierAbove('top')).toBeNull()
  })
})

describe('suggestMoves inside a tier', () => {
  it('proposes the clear winner at the top of a tier for promotion, and the clear loser for demotion', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const s = suggestMoves(keys, duels, tiersOf(keys, 'great'))
    const promote = s.find(x => x.kind === 'promote')!
    const demote = s.find(x => x.kind === 'demote')!
    expect(promote).toMatchObject({ key: 'g0', from: 'great', to: 'top' })
    expect(promote.within).toMatchObject({ rank: 1, size: 8 })
    expect(promote.within!.wins).toBe(promote.within!.total)
    expect(demote).toMatchObject({ key: 'g7', from: 'great', to: 'good' })
  })

  it('lists promotions before demotions', () => {
    const { keys, duels } = ladder('g', 8, 3)
    expect(suggestMoves(keys, duels, tiersOf(keys, 'great')).map(s => s.kind)).toEqual(['promote', 'demote'])
  })

  it('never proposes going above the top tier or below the bottom one', () => {
    const top = ladder('t', 8, 3)
    expect(suggestMoves(top.keys, top.duels, tiersOf(top.keys, 'top')).map(s => s.kind)).toEqual(['demote'])
    const okay = ladder('o', 8, 3)
    expect(suggestMoves(okay.keys, okay.duels, tiersOf(okay.keys, 'okay')).map(s => s.kind)).toEqual(['promote'])
  })

  it('says nothing for a tier too small to have a top, or without enough duels behind it', () => {
    const small = ladder('s', 5, 5)
    expect(suggestMoves(small.keys, small.duels, tiersOf(small.keys, 'great'))).toEqual([])
    const thin = ladder('t', 8, 1) // 7 duels per game: enough games, but let one duel less decide...
    const fewDuels = thin.duels.slice(0, 6)
    expect(suggestMoves(thin.keys, fewDuels, tiersOf(thin.keys, 'great'))).toEqual([])
  })

  it('says nothing when the order inside the tier is just noise', () => {
    const keys = Array.from({ length: 8 }, (_, i) => `n${i}`)
    const duels: Duel[] = []
    let flip = 0
    for (let t = 0; t < 6; t++) for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) duels.push({ a: keys[i], b: keys[j], winner: (flip++ * 7919) % 2 ? keys[i] : keys[j] })
    expect(suggestMoves(keys, duels, tiersOf(keys, 'great'))).toEqual([])
  })
})

describe('suggestMoves across a boundary', () => {
  const tiers: Record<string, Tier> = { u1: 'top', u2: 'top', l1: 'great', l2: 'great' }

  it('proposes promoting a game that keeps beating the tier above it', () => {
    const duels: Duel[] = [{ a: 'l1', b: 'u1', winner: 'l1' }, { a: 'l1', b: 'u2', winner: 'l1' }]
    const s = suggestMoves(Object.keys(tiers), duels, tiers)
    expect(s.find(x => x.key === 'l1')).toMatchObject({ kind: 'promote', from: 'great', to: 'top', boundary: { for: ['u1', 'u2'], against: [] } })
  })

  it('proposes demoting an upper game that keeps losing to the tier below', () => {
    const duels: Duel[] = [{ a: 'u1', b: 'l1', winner: 'l1' }, { a: 'u1', b: 'l2', winner: 'l2' }]
    const s = suggestMoves(Object.keys(tiers), duels, tiers)
    expect(s.find(x => x.key === 'u1')).toMatchObject({ kind: 'demote', from: 'top', to: 'great' })
  })

  it('needs two surprising results and a clear majority', () => {
    expect(suggestMoves(Object.keys(tiers), [{ a: 'l1', b: 'u1', winner: 'l1' }], tiers).filter(s => s.key === 'l1')).toEqual([])
    const mixed: Duel[] = [{ a: 'l1', b: 'u1', winner: 'l1' }, { a: 'l1', b: 'u2', winner: 'l1' }, { a: 'l1', b: 'u1', winner: 'u1' }, { a: 'l1', b: 'u2', winner: 'u2' }]
    expect(suggestMoves(Object.keys(tiers), mixed, tiers).filter(s => s.key === 'l1')).toEqual([])
  })

  it('ignores ties and duels between tiers that are not neighbours', () => {
    const tied: Duel[] = [{ a: 'l1', b: 'u1', winner: null }, { a: 'l1', b: 'u2', winner: null }]
    expect(suggestMoves(Object.keys(tiers), tied, tiers)).toEqual([])
    const far: Record<string, Tier> = { u: 'top', l: 'good', l2: 'good' }
    const farDuels: Duel[] = [{ a: 'l', b: 'u', winner: 'l' }, { a: 'l2', b: 'u', winner: 'l2' }, { a: 'l', b: 'u', winner: 'l' }]
    expect(suggestMoves(Object.keys(far), farDuels, far)).toEqual([])
  })

  it('drops a game whose two kinds of evidence disagree', () => {
    // top of its tier by results inside Great, but it keeps losing to Good games (a demotion signal)
    const { keys, duels } = ladder('g', 8, 3)
    const goods = ['x1', 'x2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(goods, 'good') }
    const cross: Duel[] = [{ a: 'g0', b: 'x1', winner: 'x1' }, { a: 'g0', b: 'x2', winner: 'x2' }]
    const s = suggestMoves([...keys, ...goods], [...duels, ...cross], all)
    expect(s.find(x => x.key === 'g0')).toBeUndefined()
  })

  it('merges inside-tier and boundary evidence for the same move', () => {
    const { keys, duels } = ladder('g', 8, 3)
    const ups = ['u1', 'u2']
    const all = { ...tiersOf(keys, 'great'), ...tiersOf(ups, 'top') }
    const cross: Duel[] = [{ a: 'g0', b: 'u1', winner: 'g0' }, { a: 'g0', b: 'u2', winner: 'g0' }]
    const p = suggestMoves([...keys, ...ups], [...duels, ...cross], all).find(x => x.key === 'g0')!
    expect(p.within).toBeDefined()
    expect(p.boundary?.for).toEqual(['u1', 'u2'])
  })
})

describe('dismissed suggestions', () => {
  const tiers: Record<string, Tier> = { u1: 'top', u2: 'top', l1: 'great' }
  const duels: Duel[] = [{ a: 'l1', b: 'u1', winner: 'l1' }, { a: 'l1', b: 'u2', winner: 'l1' }]

  it('stay hidden while the game is in the same tier and has little new evidence', () => {
    expect(suggestMoves(Object.keys(tiers), duels, tiers, { l1: { tier: 'great', duels: 2 } })).toEqual([])
  })

  it('come back after enough new duels', () => {
    const more: Duel[] = Array.from({ length: 8 }, (_, i) => ({ a: 'l1', b: i % 2 ? 'u1' : 'u2', winner: 'l1' }))
    const s = suggestMoves(Object.keys(tiers), [...duels, ...more], tiers, { l1: { tier: 'great', duels: 2 } })
    expect(s.map(x => x.key)).toContain('l1')
  })

  it('come back if the game has moved tier since', () => {
    expect(suggestMoves(Object.keys(tiers), duels, tiers, { l1: { tier: 'good', duels: 2 } }).map(x => x.key)).toContain('l1')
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

  it('takes the best of the lower tier and the weakest of the upper one', () => {
    const lower = ladder('l', 6, 3)
    const upper = ladder('u', 6, 3)
    for (let i = 0; i < 20; i++) {
      const [x, y] = boundaryPair(lower.keys, upper.keys, [...lower.duels, ...upper.duels], Math.random)!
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
