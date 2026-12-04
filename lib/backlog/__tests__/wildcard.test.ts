import { BacklogItem } from '../list'
import { PlayedGame } from '../played'
import { Tier } from '../../ranking/rating'
import { pickWildcard, seededRng, wildcardDue, wildcardModeForDay, wildcardPool } from '../wildcard'

const item = (name: string): BacklogItem => ({
  id: `bga:${name.toLowerCase()}`, platform: 'bga', gameName: name, playUrl: 'x', addedAt: '2026-01-01T00:00:00Z',
})
const game = (name: string, plays: number, last: string | null): PlayedGame => ({
  platform: 'bga', gameName: name, gameUrl: 'x', plays, playingNow: 0, lastPlayedAt: last ? new Date(last) : null,
})

const A = item('A'), B = item('B'), C = item('C'), D = item('D'), E = item('E')
const scores: Record<string, number> = { A: 9, B: 7, C: 5, D: 3 } // E is unranked
const rankOf = (i: BacklogItem) => (i.gameName in scores ? { score: scores[i.gameName] } : undefined)
const first = () => 0
const last = () => 0.999

describe('pickWildcard', () => {
  it('returns null for an empty list', () => {
    expect(pickWildcard('random', { items: [], rankOf, played: [] })).toBeNull()
  })

  it('random: picks by the rng and honours skip', () => {
    const input = { items: [A, B, C], rankOf, played: [] }
    expect(pickWildcard('random', { ...input, rng: first })?.id).toBe(A.id)
    expect(pickWildcard('random', { ...input, rng: last })?.id).toBe(C.id)
    expect(pickWildcard('random', { ...input, rng: first, skip: [A.id] })?.id).toBe(B.id)
  })

  it('random: falls back to the only game even when it is skipped', () => {
    expect(pickWildcard('random', { items: [A], rankOf, played: [], skip: [A.id] })?.id).toBe(A.id)
  })

  it('bottom draws from the three lowest-scored good-tier games', () => {
    const ranked: Record<string, { score: number; tier: Tier }> = {
      A: { score: 9, tier: 'top' }, B: { score: 7, tier: 'good' }, C: { score: 6, tier: 'good' },
      D: { score: 5, tier: 'good' }, E: { score: 4, tier: 'good' }, F: { score: 1, tier: 'okay' },
    }
    const items = ['A', 'B', 'C', 'D', 'E', 'F'].map(item)
    const input = { items, rankOf: (i: BacklogItem) => ranked[i.gameName], played: [] }
    const picks = [first, () => 0.5, last].map(rng => pickWildcard('bottom', { ...input, rng })?.gameName)
    // F (okay) is lower but not good-tier; B is the fourth-lowest good game
    expect(picks).toEqual(['E', 'D', 'C'])
  })

  it('bottom falls back to the lowest scored when no good-tier game is in the pool', () => {
    const ranked: Record<string, { score: number; tier: Tier }> = {
      A: { score: 9, tier: 'top' }, B: { score: 8, tier: 'great' }, C: { score: 2, tier: 'okay' },
    }
    const input = { items: [A, B, C], rankOf: (i: BacklogItem) => ranked[i.gameName], played: [] }
    expect(pickWildcard('bottom', { ...input, rng: first })?.gameName).toBe('C')
  })

  it('bottom: draws only from the lowest-scored ranked games, ignoring unranked', () => {
    const input = { items: [A, B, C, D, E], rankOf, played: [] }
    const picks = [first, () => 0.5, last].map(rng => pickWildcard('bottom', { ...input, rng })?.gameName)
    expect(picks).toEqual(['D', 'C', 'B'])
  })

  it('bottom: uses unranked games when nothing is ranked', () => {
    expect(pickWildcard('bottom', { items: [E], rankOf, played: [], rng: first })?.id).toBe(E.id)
  })

  it('forgotten: prefers a never-played game', () => {
    const played = [game('A', 5, '2026-01-01'), game('B', 2, '2025-01-01')]
    expect(pickWildcard('forgotten', { items: [A, B, C], rankOf, played, rng: first })?.id).toBe(C.id)
  })

  it('forgotten: otherwise the longest untouched', () => {
    const played = [game('A', 5, '2026-03-01'), game('B', 2, '2025-01-01'), game('C', 1, '2026-01-01')]
    expect(pickWildcard('forgotten', { items: [A, B, C], rankOf, played, rng: first })?.id).toBe(B.id)
  })

  it('rare: weights by 1 / (1 + plays)', () => {
    // weights: A 1/11, B 1 -> a roll of 0 lands on A, anything past A's sliver on B
    const played = [game('A', 10, '2026-01-01')]
    const input = { items: [A, B], rankOf, played }
    expect(pickWildcard('rare', { ...input, rng: first })?.id).toBe(A.id)
    expect(pickWildcard('rare', { ...input, rng: () => 0.5 })?.id).toBe(B.id)
    expect(pickWildcard('rare', { ...input, rng: last })?.id).toBe(B.id)
  })
})

describe('wildcardPool', () => {
  const played = [game('Azul', 3, '2026-01-01'), game('Carcassonne', 1, '2025-06-01'), game('Ark Nova', 2, '2026-02-01'), game('Wingspan', 5, '2026-03-01')]
  const now = Date.parse('2026-12-04T00:00:00Z')

  it('wildcardPool drops running and hidden-forever games and keeps snoozed', () => {
    const pool = wildcardPool(played, {
      runningKeys: new Set(['bga:azul']),
      hides: { 'bga:carcassonne': 0, 'bga:ark nova': now + 864e5, 'bga:wingspan': now - 864e5 },
      now,
    })
    expect(pool.map(i => i.gameName)).toEqual(['Ark Nova', 'Wingspan'])
    expect(pool[0]).toEqual({ id: 'bga:arknova', platform: 'bga', gameName: 'Ark Nova', playUrl: 'x', lists: ['play'], addedAt: '' })
  })
})

describe('wildcardDue', () => {
  it('needs a full window of recent games', () => {
    expect(wildcardDue(['top', 'top', 'great', 'top'])).toBe(false)
  })
  it('is due when the latest games are nearly all top-tier', () => {
    expect(wildcardDue(['top', 'great', 'top', 'good', 'great'])).toBe(true)
  })
  it('is not due with enough variety, and unranked games count as variety', () => {
    expect(wildcardDue(['top', 'great', 'good', 'okay', 'top'])).toBe(false)
    expect(wildcardDue(['top', 'great', undefined, 'top', 'great'])).toBe(true)
    expect(wildcardDue(['top', undefined, undefined, 'top', 'great'])).toBe(false)
  })
  it('only looks at the newest five', () => {
    expect(wildcardDue(['good', 'okay', 'good', 'okay', 'good', 'top', 'top', 'top', 'top', 'top'])).toBe(false)
  })
})

describe('seededRng / wildcardModeForDay', () => {
  it('is stable for a seed and in [0, 1)', () => {
    const a = seededRng('x'), b = seededRng('x')
    const va = [a(), a(), a()], vb = [b(), b(), b()]
    expect(va).toEqual(vb)
    va.forEach(v => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1) })
  })
  it('gives the same mode for a day', () => {
    expect(wildcardModeForDay('2026-12-02')).toBe(wildcardModeForDay('2026-12-02'))
  })
})
