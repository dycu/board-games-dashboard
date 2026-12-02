import { Duel, Tier, TIERS, nextPair, tierAbove } from '../rating'
import { suggestMoves, testCandidates, boundaryPair } from '../suggest'

// Accepting every suggestion over and over must settle, not feed games up and down
// forever. 60 games with a hidden true strength, tiers cut from it exactly, answers
// that follow it with the usual human noise.
function rng(seed: number) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 } }

it('runs out of suggestions once the duels have nothing new to say, and keeps the tiers near their size', () => {
  const rand = rng(7)
  const N = 60
  const keys = Array.from({ length: N }, (_, i) => `g${i}`)
  const strength: Record<string, number> = Object.fromEntries(keys.map(k => [k, (rand() + rand() + rand() - 1.5) * 2]))
  const sorted = [...keys].sort((a, b) => strength[b] - strength[a])
  const cut = (f: number) => Math.round(N * f)
  const tiers: Record<string, Tier> = {}
  sorted.forEach((k, i) => { tiers[k] = i < cut(0.1) ? 'top' : i < cut(0.4) ? 'great' : i < cut(0.8) ? 'good' : 'okay' })
  const duels: Duel[] = []
  const answer = (a: string, b: string): Duel => {
    const p = 1 / (1 + Math.exp(-(strength[a] - strength[b])))
    return { a, b, winner: rand() < p ? a : b }
  }
  const size = (t: Tier) => keys.filter(k => tiers[k] === t).length
  const start = size('top')

  const counts: number[] = []
  for (let round = 0; round < 6; round++) {
    for (let i = 0; i < 150; i++) {
      const p = nextPair(keys, duels, tiers, rand)
      if (p) duels.push(answer(p[0], p[1]))
    }
    // the user also tests whatever is worth testing, across each boundary
    const prefer = new Set(testCandidates(keys, duels, tiers).map(c => c.key))
    for (const lowerTier of TIERS.filter(t => tierAbove(t))) {
      for (let i = 0; i < 12; i++) {
        const p = boundaryPair(keys.filter(k => tiers[k] === lowerTier), keys.filter(k => tiers[k] === tierAbove(lowerTier)), duels, rand, prefer)
        if (p) duels.push(answer(p[0], p[1]))
      }
    }
    const suggestions = suggestMoves(keys, duels, tiers)
    counts.push(suggestions.length)
    for (const s of suggestions) tiers[s.key] = s.to
  }
  console.log(`suggestions per round: ${counts.join(', ')}; Top ${start} → ${size('top')} of ${N}`)
  // and what is worth testing has been tested, rather than a new strongest game always taking its place
  expect(testCandidates(keys, duels, tiers).length).toBeLessThanOrEqual(3)
  // the late rounds ask for (almost) nothing, and Top has not run away
  expect(Math.max(...counts.slice(-2))).toBeLessThanOrEqual(2)
  expect(size('top') / N).toBeLessThanOrEqual(0.15)
})
