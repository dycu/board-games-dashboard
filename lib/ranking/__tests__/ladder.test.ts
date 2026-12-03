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

  describe('the places next to it', () => {
    // a beats everyone repeatedly and z loses to everyone; b..y are level, so they share a place
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'z']
    const t: Record<string, Tier> = Object.fromEntries(names.map(k => [k, 'great' as Tier]))
    const d: Duel[] = []
    for (let r = 0; r < 6; r++) for (const k of names.slice(1)) d.push({ a: 'a', b: k, winner: 'a' })
    for (let r = 0; r < 6; r++) for (const k of names.slice(0, -1)) d.push({ a: k, b: 'z', winner: k })
    for (let r = 0; r < 2; r++) for (let i = 1; i < 8; i++) for (let j = i + 1; j < 8; j++) { d.push({ a: names[i], b: names[j], winner: names[i] }); d.push({ a: names[j], b: names[i], winner: names[j] }) }

    it('puts the games it cannot be told apart from in its own place, not above or below it', () => {
      const l = standingLadder('d', t, d)!
      expect(l.self.band!.size).toBeGreaterThan(1)
      const same = l.placeSame!.all.map(g => g.key)
      expect(same).not.toContain('d')
      expect(same.every(k => ['b', 'c', 'e', 'f', 'g', 'h'].includes(k))).toBe(true)
      expect(l.placeSame!.index).toBe(l.self.band!.index)
    })

    it('shows the place above and below, with the nearest games as examples and all of them for a list', () => {
      const l = standingLadder('d', t, d)!
      expect(l.placeAbove!.all.map(g => g.key)).toEqual(['a'])
      expect(l.placeBelow!.all.map(g => g.key)).toEqual(['z'])
      expect(l.placeAbove!.index).toBe(l.self.band!.index - 1)
      expect(l.placeBelow!.index).toBe(l.self.band!.index + 1)
      expect(l.placeSame!.examples.length).toBeLessThanOrEqual(3)
      expect(l.placeSame!.all.length).toBeGreaterThan(l.placeSame!.examples.length)
    })

    it('has nothing above the best place of its tier or below the last, and nothing for a game with no duels', () => {
      expect(standingLadder('a', t, d)!.placeAbove).toBeUndefined()
      expect(standingLadder('z', t, d)!.placeBelow).toBeUndefined()
      const none = standingLadder('x', { ...t, x: 'great' }, d)!
      expect(none.placeAbove).toBeUndefined()
      expect(none.placeSame).toBeUndefined()
    })
  })
})
