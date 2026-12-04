import { capacityVerdict } from '../capacityVerdict'
import { Game } from '../types'

function game(id: number, extra: Partial<Game> = {}): Game {
  return {
    id: `bga:${id}`,
    platform: 'bga',
    gameName: `Game ${id}`,
    myTurn: false,
    lastMoveAt: new Date(),
    lastMoveAgo: '1h ago',
    urgent: false,
    gameUrl: `https://example.com/${id}`,
    platformUrl: 'https://example.com',
    players: [],
    ...extra,
  }
}

function games(n: number): Game[] {
  return Array.from({ length: n }, (_, i) => game(i))
}

function withProgress(g: Game, percent: number): Game {
  return {
    ...g,
    progress: { percent, turnsSoFar: 1, estimatedTotalTurns: 2, sampleCount: 1, samples: [2], sameSizeOnly: false },
  }
}

describe('capacityVerdict', () => {
  it('room for 6 at 49/55', () => {
    const v = capacityVerdict({ games: games(49), maxGames: 55, erroredPlatforms: [] })
    expect(v.text).toBe('49/55 games · room for 6')
    expect(v.full).toBe(false)
    expect(v.lowerBound).toBe(false)
    expect(v.closest).toEqual([])
    expect(v.needsLimit).toBe(false)
  })

  it('full at 55/55 lists the two games closest to the end', () => {
    const list = games(55)
    list[3] = withProgress({ ...list[3], gameName: 'My table', gameType: 'Agent Avenue' }, 91.6)
    list[10] = withProgress({ ...list[10], gameName: 'Toy Battle' }, 88.2)
    list[20] = withProgress(list[20], 40)
    const v = capacityVerdict({ games: list, maxGames: 55, erroredPlatforms: [] })
    expect(v.full).toBe(true)
    expect(v.closest).toEqual([{ name: 'Agent Avenue', percent: 92 }, { name: 'Toy Battle', percent: 88 }])
    expect(v.text).toBe('Full (55/55) · closest to the end: Agent Avenue 92%, Toy Battle 88%')
  })

  it('over the limit counts as full', () => {
    const v = capacityVerdict({ games: games(58), maxGames: 55, erroredPlatforms: [] })
    expect(v.full).toBe(true)
    expect(v.text).toBe('Full (58/55)')
    expect(v.needsLimit).toBe(false)
  })

  it('full with no progress data omits the closest part', () => {
    const v = capacityVerdict({ games: games(55), maxGames: 55, erroredPlatforms: [] })
    expect(v.text).toBe('Full (55/55)')
    expect(v.closest).toEqual([])
  })

  it('an errored platform makes it ≥49/55 and room for up to 6', () => {
    const v = capacityVerdict({ games: games(49), maxGames: 55, erroredPlatforms: ['yucata'] })
    expect(v.lowerBound).toBe(true)
    expect(v.text).toBe('≥49/55 games · room for up to 6')
  })

  it('an errored platform while full reads Full (≥55/55)', () => {
    const v = capacityVerdict({ games: games(55), maxGames: 55, erroredPlatforms: ['yucata'] })
    expect(v.text).toBe('Full (≥55/55)')
  })

  it('pending lobbies are not counted', () => {
    const list = [...games(49), game(100, { pending: true }), withProgress(game(101, { pending: true }), 99)]
    const v = capacityVerdict({ games: list, maxGames: 55, erroredPlatforms: [] })
    expect(v.text).toBe('49/55 games · room for 6')
  })

  it('no limit set → Set a limit', () => {
    const v = capacityVerdict({ games: games(49), erroredPlatforms: [] })
    expect(v.text).toBe('49 games running · Set a limit')
    expect(v.needsLimit).toBe(true)
    expect(v.full).toBe(false)
  })
})
