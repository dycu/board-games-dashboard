import { Duel, Tier } from '../rating'
import { recentMoves } from '../moves'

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
