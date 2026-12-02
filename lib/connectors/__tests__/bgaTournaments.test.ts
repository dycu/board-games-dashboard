import { toTournament, collectMatches, findActiveTableIds, collectMyMatches, findMyFinalRank, activeTournamentLinks, tournamentDetailToRawRow } from '../bgaTournaments'

describe('toTournament', () => {
  const raw = {
    id: 283997,
    name: 'Saison 2 - Stage 1 - Group 1',
    championship_name: 'Baj Duel Ark Nova',
    game_name: 'arknova',
    status: 'finished',
    type: 'swissSystemV2',
    stage: 0,
    registered: 10,
    remaining: 0,
    progress: 1,
    encounter_total: 6,
    encounter_played: 6,
    encounter_won: 4,
    player_status: 'eliminated',
  }

  it('maps a getTournaments.html list row into a Tournament', () => {
    expect(toTournament(raw)).toEqual({
      id: 'bga:283997',
      platform: 'bga',
      name: 'Saison 2 - Stage 1 - Group 1',
      championshipName: 'Baj Duel Ark Nova',
      gameName: 'arknova',
      status: 'finished',
      typeLabel: 'Swiss system',
      stage: 0,
      registeredPlayers: 10,
      progress: 1,
      encountersTotal: 6,
      encountersPlayed: 6,
      encountersWon: 4,
      myStatus: 'eliminated',
      tournamentUrl: 'https://boardgamearena.com/tournament?id=283997',
    })
  })

  it('never surfaces BGA\'s own "remaining" field — its real values don\'t match a trustworthy reading', () => {
    expect(toTournament(raw)).not.toHaveProperty('remainingPlayers')
  })

  it('resolves the game slug to a display name via the name map', () => {
    const nameMap = new Map([['arknova', 'Ark Nova']])
    expect(toTournament(raw, undefined, nameMap).gameName).toBe('Ark Nova')
  })

  it('falls back to the raw slug when the name map has nothing for it', () => {
    expect(toTournament(raw, undefined, new Map()).gameName).toBe('arknova')
  })

  it('takes startDate from getTournament.html detail, not the list row', () => {
    expect(toTournament(raw).startDate).toBeUndefined()
    expect(toTournament(raw, { baseDate: '2024-03-30T22:00:00+02:00' }).startDate).toBe('2024-03-30T22:00:00+02:00')
  })

  it('falls back to the raw type id when it has no known label', () => {
    expect(toTournament({ id: 1, name: 'x', status: 'register', type: 'someNewFormat' }).typeLabel).toBe('someNewFormat')
  })

  it('omits optional fields the row did not provide', () => {
    const t = toTournament({ id: 1, name: 'x', status: 'register', type: 'swissSystem' })
    expect(t.championshipName).toBeUndefined()
    expect(t.gameName).toBeUndefined()
    expect(t.registeredPlayers).toBeUndefined()
    expect(t.myStatus).toBeUndefined()
    expect(t.progress).toBeNull()
  })
})

describe('activeTournamentLinks', () => {
  it('reads tournament id, table id and game slug off an active table', () => {
    const tables = [{ id: '955561610', game_name: 'sevenwondersduel', has_tournament: '1', tournament_id: '598200' }]
    expect(activeTournamentLinks(tables)).toEqual([{ tournamentId: 598200, tableIds: ['955561610'], gameSlug: 'sevenwondersduel' }])
  })

  it('skips tables with no tournament (tournament_id 0 or missing)', () => {
    const tables = [
      { id: '1', game_name: 'arknova', has_tournament: '0', tournament_id: '0' },
      { id: '2', game_name: 'catan' },
    ]
    expect(activeTournamentLinks(tables)).toEqual([])
  })

  it('collects every table of the same tournament under one link', () => {
    const tables = [
      { id: '1', game_name: 'carcassonne', tournament_id: '42' },
      { id: '2', game_name: 'carcassonne', tournament_id: '42' },
    ]
    expect(activeTournamentLinks(tables)).toEqual([{ tournamentId: 42, tableIds: ['1', '2'], gameSlug: 'carcassonne' }])
  })
})

describe('tournamentDetailToRawRow', () => {
  it('maps getTournament.html\'s camelCase detail into the list row shape toTournament expects', () => {
    const detail = {
      id: 598200,
      name: 'Stepwise 322',
      championshipName: 'Siberian Cup -',
      status: 'progress',
      type: 'singleElimination',
      stage: 0,
      registeredPlayers: 222,
      progress: 0.16,
    }
    expect(tournamentDetailToRawRow(detail, 'sevenwondersduel')).toEqual({
      id: 598200,
      name: 'Stepwise 322',
      championship_name: 'Siberian Cup -',
      game_name: 'sevenwondersduel',
      status: 'progress',
      type: 'singleElimination',
      stage: 0,
      registered: 222,
      progress: 0.16,
    })
  })

  it('round-trips through toTournament into a usable Tournament', () => {
    const detail = { id: 598200, name: 'Stepwise 322', championshipName: 'Siberian Cup -', status: 'progress', type: 'singleElimination', stage: 0, registeredPlayers: 222, progress: 0.16 }
    const tournament = toTournament(tournamentDetailToRawRow(detail, 'sevenwondersduel'), detail)
    expect(tournament.status).toBe('progress')
    expect(tournament.gameName).toBe('sevenwondersduel')
    expect(tournament.registeredPlayers).toBe(222)
  })
})

describe('collectMatches', () => {
  it('flattens stages -> groups -> steps -> matches', () => {
    const stages = {
      1: {
        groups: [
          { steps: [{ matches: [{ id: 1, status: 'finished', tableId: 111 }] }] },
          { steps: [{ matches: [{ id: 2, status: 'active', tableId: 222 }] }, { matches: [{ id: 3, status: 'active', tableId: null }] }] },
        ],
      },
    }
    const matches = collectMatches(stages)
    expect(matches.map(m => m.id)).toEqual([1, 2, 3])
  })

  it('returns an empty array for missing/empty stages', () => {
    expect(collectMatches(undefined)).toEqual([])
    expect(collectMatches({})).toEqual([])
  })
})

describe('findActiveTableIds', () => {
  const stages = {
    1: {
      groups: [{
        steps: [{
          matches: [
            { id: 1, status: 'finished', tableId: 111, players: [{ player_id: 42 }, { player_id: 7 }] },
            { id: 2, status: 'active', tableId: 222, players: [{ player_id: 42 }, { player_id: 9 }] },
            { id: 3, status: 'active', tableId: 333, players: [{ player_id: 5 }, { player_id: 9 }] },
          ],
        }],
      }],
    },
  }

  it('finds my current open match by player id, skipping finished ones', () => {
    expect(findActiveTableIds(stages, 42)).toEqual(['222'])
  })

  it('returns every open match of mine when several are running at once', () => {
    const many = {
      1: { groups: [{ steps: [{ matches: [
        { id: 1, status: 'active', tableId: 1, players: [{ player_id: 42 }] },
        { id: 2, status: 'active', tableId: 2, players: [{ player_id: 42 }] },
        { id: 3, status: 'active', tableId: 3, players: [{ player_id: 9 }] },
      ] }] }] },
    }
    expect(findActiveTableIds(many, 42)).toEqual(['1', '2'])
  })

  it('returns none when none of my matches are open', () => {
    expect(findActiveTableIds(stages, 7)).toEqual([])
  })

  it('returns undefined when I have no match at all', () => {
    expect(findActiveTableIds(stages, 999)).toEqual([])
  })

  it('skips a match with no table id yet (not yet paired/started)', () => {
    const pending = {
      1: { groups: [{ steps: [{ matches: [{ id: 1, status: 'active', tableId: null, players: [{ player_id: 42 }] }] }] }] },
    }
    expect(findActiveTableIds(pending, 42)).toEqual([])
  })
})

describe('collectMyMatches', () => {
  const stages = {
    1: { groups: [{ steps: [{ matches: [
      { id: 1, status: 'finished', tableId: 111, players: [{ player_id: 42, rank: 1 }, { player_id: 7, name: 'Bob', rank: 2 }] },
      { id: 2, status: 'finished', tableId: 222, players: [{ player_id: 42, rank: 2 }, { player_id: 9, name: 'Cy', rank: 1 }] },
      { id: 3, status: 'active', tableId: 333, players: [{ player_id: 42 }, { player_id: 5, name: 'Di' }] },
      { id: 4, status: 'finished', tableId: 444, players: [{ player_id: 8 }, { player_id: 9 }] },
    ] }] }] },
  }

  it('lists only my matches with opponents and results', () => {
    const m = collectMyMatches(stages, 42)
    expect(m.map(x => [x.tableId, x.opponents, x.result])).toEqual([
      ['111', ['Bob'], 'won'], ['222', ['Cy'], 'lost'], ['333', ['Di'], undefined],
    ])
    expect(m[0].tableUrl).toBe('https://boardgamearena.com/table?table=111')
  })
})

describe('findMyFinalRank', () => {
  it('finds my rank in a standings-style list', () => {
    expect(findMyFinalRank({ ranking: [{ player_id: 9, rank: 1 }, { player_id: 42, rank: 3 }] }, 42)).toBe(3)
  })
  it('returns undefined when I am not listed', () => {
    expect(findMyFinalRank({ ranking: [{ player_id: 9, rank: 1 }] }, 42)).toBeUndefined()
  })
})
