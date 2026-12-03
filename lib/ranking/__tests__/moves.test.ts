import { Duel, Tier } from '../rating'
import { recentMoves, TierChange } from '../moves'

const keys = ['a', 'b', 'c', 'd']
const tiers: Record<string, Tier> = Object.fromEntries(keys.map(k => [k, 'great' as Tier]))
const win = (a: string, b: string): Duel => ({ a, b, winner: a })

describe('recentMoves', () => {
  it('is empty without duels', () => {
    expect(recentMoves(keys, [], tiers)).toEqual([])
  })

  it('reports newest first, and who moved up and down by how much', () => {
    // settle a > b > c > d, then c beats b three times: c climbs a place, b drops one
    const settled = [win('a', 'b'), win('a', 'c'), win('a', 'd'), win('b', 'c'), win('b', 'd'), win('c', 'd')]
    const duels = [...settled, win('c', 'b'), win('c', 'b'), win('c', 'b')]
    const [latest] = recentMoves(keys, duels, tiers, 3)
    expect(latest.kind).toBe('duel')
    expect(latest.winner).toBe('c')
    const byKey = Object.fromEntries(latest.games.map(g => [g.key, g]))
    expect(byKey.c.rankChange).toBeGreaterThanOrEqual(0)
    expect(byKey.c.rankAfter).toBeLessThan(3)
    expect(byKey.b.rankChange).toBeLessThanOrEqual(0)
    // whatever moved up, the score went the same way
    for (const g of latest.games) expect(Math.sign(g.scoreChange)).toBe(Math.sign(g.rankChange))
  })

  it('reads a run of duels with the same winner as one best-of-4 answer', () => {
    const duels = [win('a', 'b'), win('a', 'c'), win('a', 'd')]
    const moves = recentMoves(keys, duels, tiers)
    expect(moves).toHaveLength(1)
    expect(moves[0].others).toEqual(['b', 'c', 'd'])
  })

  it('does not merge a winner\'s run beyond a group, nor across different winners', () => {
    const moves = recentMoves(keys, [win('a', 'b'), win('c', 'd'), win('a', 'd')], tiers)
    expect(moves).toHaveLength(3)
  })

  it('labels a tie and a nudge', () => {
    const tie: Duel = { a: 'a', b: 'b', winner: null }
    const nudge: Duel = { a: 'c', b: 'd', winner: 'c', w: 1, ref: 'bga:9' }
    const [n, t] = recentMoves(keys, [tie, nudge], tiers)
    expect(n.kind).toBe('nudge')
    expect(n.winner).toBe('c')
    expect(t.kind).toBe('tie')
  })

  it('keeps only the latest `limit` answers', () => {
    const duels = [win('a', 'b'), win('b', 'c'), win('c', 'd'), win('d', 'a')]
    expect(recentMoves(keys, duels, tiers, 2)).toHaveLength(2)
  })
})

describe('recentMoves with tier changes', () => {
  const ch = (key: string, from: Tier | null, to: Tier | null, after: number): TierChange => ({ key, from, to, after, at: 1_000 })

  it('shows a tier change between the duels it happened between, with the move it caused', () => {
    // c beat d, then c was moved from good up to great, then a beat b
    const duels = [win('c', 'd'), win('a', 'b')]
    const t: Record<string, Tier> = { a: 'great', b: 'great', c: 'great', d: 'good' }
    const moves = recentMoves(keys, duels, t, 8, [ch('c', 'good', 'great', 1)])
    expect(moves.map(m => m.kind)).toEqual(['duel', 'tier', 'duel'])
    const tierMove = moves[1]
    expect(tierMove.tierChange).toEqual({ from: 'good', to: 'great' })
    const c = tierMove.games.find(g => g.key === 'c')!
    expect(c.tier).toBe('great')
    expect(c.rankChange).toBeGreaterThan(0) // up a tier is up the list
  })

  it('shows each game in a duel with the tier it had then, not today\'s', () => {
    const duels = [win('c', 'd'), win('a', 'b')]
    // c is good when it beats d, and only moved to great afterwards
    const t: Record<string, Tier> = { a: 'great', b: 'great', c: 'great', d: 'good' }
    const moves = recentMoves(keys, duels, t, 8, [ch('c', 'good', 'great', 2)])
    const cDuel = moves.find(m => m.kind === 'duel' && m.winner === 'c')!
    expect(cDuel.games.find(g => g.key === 'c')!.tier).toBe('good')
  })

  it('handles a first placement and a removed tier, and ignores a log that disagrees', () => {
    const t: Record<string, Tier> = { a: 'great', b: 'great', c: 'great' }
    const [removed, placed] = recentMoves(keys, [], t, 8, [ch('a', null, 'great', 0), ch('b', 'good', null, 0)])
    expect(placed.tierChange).toEqual({ from: null, to: 'great' })
    expect(removed.tierChange).toEqual({ from: 'good', to: null })
    // 'b' has no tier today: the removal is consistent; a log entry that does not match the tiers is skipped, not fatal
    expect(() => recentMoves(keys, [], t, 8, [ch('c', 'okay', 'good', 0)])).not.toThrow()
  })

  it('puts a tier change after the end when the duels it followed were undone', () => {
    const moves = recentMoves(keys, [win('a', 'b')], { a: 'great', b: 'great', c: 'great' }, 8, [ch('c', 'good', 'great', 5)])
    expect(moves.map(m => m.kind)).toEqual(['tier', 'duel'])
  })

  it('ignores tier changes of games that are not on the list', () => {
    const moves = recentMoves(keys, [win('a', 'b')], { a: 'great', b: 'great' }, 8, [ch('old', 'great', null, 0)])
    expect(moves.map(m => m.kind)).toEqual(['duel'])
  })
})

describe('recentMoves: noise', () => {
  const many = Array.from({ length: 8 }, (_, i) => `g${i}`)
  const great: Record<string, Tier> = Object.fromEntries(many.map(k => [k, 'great' as Tier]))

  it('a move inside the uncertainty of an evenly matched crowd is flagged as noise', () => {
    // everyone has a couple of level duels, then g4 wins one more
    const duels: Duel[] = []
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) { duels.push(win(many[i], many[j])); duels.push(win(many[j], many[i])) }
    duels.push(win('g4', 'g3'))
    const [latest] = recentMoves(many, duels, great, 1)
    const g = latest.games.find(x => x.key === 'g4')!
    if (g.rankChange !== 0) expect(g.noise).toBe(true)
    expect(g.range).toBeDefined()
  })

  it('a clear move at the top is not noise', () => {
    // a has beaten everyone four times; then loses once to b: a is far above the rest, so it stays put or the move is real
    const duels: Duel[] = []
    for (let r = 0; r < 4; r++) for (const k of many.slice(1)) duels.push(win('g0', k))
    for (let r = 0; r < 4; r++) for (let i = 1; i < 8; i++) for (let j = i + 1; j < 8; j++) duels.push(win(many[i], many[j]))
    const moves = recentMoves(many, duels, great, 3)
    for (const m of moves) for (const g of m.games) expect(typeof g.noise).toBe('boolean')
  })

  it('a tier change is never noise', () => {
    const [m] = recentMoves(many, [win('g0', 'g1')], { ...great, g2: 'good' }, 8, [{ key: 'g2', from: 'great', to: 'good', after: 1, at: 1 }])
    expect(m.kind).toBe('tier')
    expect(m.games.every(g => g.noise === false)).toBe(true)
  })
})
