import { splitQueue } from '../split'
import { Tier } from '../rating'

describe('splitQueue', () => {
  const ordered = ['a', 'b', 'c', 'd', 'e']
  const tiers: Record<string, Tier> = { a: 'great', b: 'top', c: 'great', d: 'good', e: 'great' }

  it('lists the games of the tier, best first, leaving out other tiers', () => {
    expect(splitQueue('great', ordered, tiers, {})).toEqual(['a', 'c', 'e'])
  })

  it('skips games already reviewed in that tier', () => {
    expect(splitQueue('great', ordered, tiers, { a: 'great' })).toEqual(['c', 'e'])
  })

  it('looks again at a game that was reviewed in a different tier and has since moved', () => {
    expect(splitQueue('great', ordered, tiers, { c: 'good' })).toEqual(['a', 'c', 'e'])
  })

  it('is empty once everything has been looked at', () => {
    expect(splitQueue('great', ordered, tiers, { a: 'great', c: 'great', e: 'great' })).toEqual([])
  })
})
