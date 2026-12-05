import { rankingAttention, attentionMessage, shouldNotify, NUDGE_COOLDOWN_MS } from '../attention'
import { Duel, Tier } from '../rating'

const tiers = (n: number, tier: Tier = 'great'): Record<string, Tier> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`g${i}`, tier]))
const nudge = (key: string): Duel => ({ a: key, b: 'g1', winner: key, w: 1, ref: 'bga:1' })

describe('rankingAttention', () => {
  it('asks for nothing from a ranking with no tiers or nudges', () => {
    expect(rankingAttention({}, [])).toMatchObject({ recheck: [], thin: [], total: 0 })
    expect(attentionMessage(rankingAttention({}, []))).toBeNull()
  })

  it('lists games nudged after a play that no duel has re-placed yet', () => {
    const a = rankingAttention(tiers(5), [nudge('g3')])
    expect(a.recheck).toEqual(['g3'])
    expect(attentionMessage(a)).toContain('1 game you nudged is waiting')
  })

  it('keeps asking after a duel or two — it has not found its place yet — and stops once it has', () => {
    const played = (...others: string[]): Duel[] => others.map(o => ({ a: 'g3', b: o, winner: 'g3' }))
    expect(rankingAttention(tiers(5), [nudge('g3'), ...played('g0')]).recheck).toEqual(['g3'])
    expect(rankingAttention(tiers(5), [nudge('g3'), ...played('g0', 'g2')]).recheck).toEqual(['g3'])
    expect(rankingAttention(tiers(5), [nudge('g3'), ...played('g0', 'g2', 'g1', 'g4')]).recheck).toEqual([])
  })

  it('flags a tier too thinly covered by duels, and names the worst one', () => {
    const a = rankingAttention({ ...tiers(6, 'great'), ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`o${i}`, 'okay' as Tier])) }, [])
    expect(a.thin.map(t => t.tier).sort()).toEqual(['great', 'okay'])
    expect(attentionMessage(a)).toMatch(/thinly covered \(about \d+ more duels\)/)
  })

  it('ignores a tier too small to rank', () => {
    expect(rankingAttention(tiers(3), []).thin).toEqual([])
  })
})

describe('shouldNotify', () => {
  const a = rankingAttention(tiers(5), [nudge('g3')])
  const now = 1_000_000_000_000

  it('never when there is nothing to do', () => {
    expect(shouldNotify(rankingAttention({}, []), null, now)).toBe(false)
  })
  it('the first time', () => {
    expect(shouldNotify(a, null, now)).toBe(true)
  })
  it('stays quiet inside the cooldown for the same games', () => {
    expect(shouldNotify(a, { at: now - 1000, recheck: ['g3'] }, now)).toBe(false)
  })
  it('speaks up at once for a newly nudged game', () => {
    expect(shouldNotify(a, { at: now - 1000, recheck: [] }, now)).toBe(true)
  })
  it('repeats after the cooldown', () => {
    expect(shouldNotify(a, { at: now - NUDGE_COOLDOWN_MS, recheck: ['g3'] }, now)).toBe(true)
  })
})
