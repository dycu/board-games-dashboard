import { BacklogItem } from '../list'
import { PlayedGame } from '../played'
import { pickWildcard } from '../wildcard'

const item = (name: string): BacklogItem => ({
  id: `bga:${name.toLowerCase()}`, platform: 'bga', gameName: name, playUrl: 'x', addedAt: '2026-01-01T00:00:00Z',
})
const game = (name: string, plays: number, last: string | null): PlayedGame => ({
  platform: 'bga', gameName: name, gameUrl: 'x', plays, playingNow: 0, lastPlayedAt: last ? new Date(last) : null,
})

const A = item('A'), B = item('B'), C = item('C'), D = item('D'), E = item('E')
const scores: Record<string, number> = { A: 9, B: 7, C: 5, D: 3 } // E is unranked
const scoreOf = (i: BacklogItem) => scores[i.gameName]
const first = () => 0
const last = () => 0.999

describe('pickWildcard', () => {
  it('returns null for an empty list', () => {
    expect(pickWildcard('random', { items: [], scoreOf, played: [] })).toBeNull()
  })

  it('random: picks by the rng and honours skip', () => {
    const input = { items: [A, B, C], scoreOf, played: [] }
    expect(pickWildcard('random', { ...input, rng: first })?.id).toBe(A.id)
    expect(pickWildcard('random', { ...input, rng: last })?.id).toBe(C.id)
    expect(pickWildcard('random', { ...input, rng: first, skip: [A.id] })?.id).toBe(B.id)
  })

  it('random: falls back to the only game even when it is skipped', () => {
    expect(pickWildcard('random', { items: [A], scoreOf, played: [], skip: [A.id] })?.id).toBe(A.id)
  })

  it('bottom: draws only from the lowest-scored ranked games, ignoring unranked', () => {
    const input = { items: [A, B, C, D, E], scoreOf, played: [] }
    const picks = [first, () => 0.5, last].map(rng => pickWildcard('bottom', { ...input, rng })?.gameName)
    expect(picks).toEqual(['D', 'C', 'B'])
  })

  it('bottom: uses unranked games when nothing is ranked', () => {
    expect(pickWildcard('bottom', { items: [E], scoreOf, played: [], rng: first })?.id).toBe(E.id)
  })

  it('forgotten: prefers a never-played game', () => {
    const played = [game('A', 5, '2026-01-01'), game('B', 2, '2025-01-01')]
    expect(pickWildcard('forgotten', { items: [A, B, C], scoreOf, played, rng: first })?.id).toBe(C.id)
  })

  it('forgotten: otherwise the longest untouched', () => {
    const played = [game('A', 5, '2026-03-01'), game('B', 2, '2025-01-01'), game('C', 1, '2026-01-01')]
    expect(pickWildcard('forgotten', { items: [A, B, C], scoreOf, played, rng: first })?.id).toBe(B.id)
  })

  it('rare: weights by 1 / (1 + plays)', () => {
    // weights: A 1/11, B 1 -> a roll of 0 lands on A, anything past A's sliver on B
    const played = [game('A', 10, '2026-01-01')]
    const input = { items: [A, B], scoreOf, played }
    expect(pickWildcard('rare', { ...input, rng: first })?.id).toBe(A.id)
    expect(pickWildcard('rare', { ...input, rng: () => 0.5 })?.id).toBe(B.id)
    expect(pickWildcard('rare', { ...input, rng: last })?.id).toBe(B.id)
  })
})
