import { toTournament, collectMatches, findActiveTableIds, collectMyMatches, findMyFinalRank, overviewPlayerNames, activeTournamentLinks, tournamentDetailToRawRow } from '../bgaTournaments'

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

// Shapes below mirror live getOverview.html (ids/names scrubbed): matches carry
// player ids only, result 1 = won / 2 = lost, status is 'finished' or 'future'
// (a running match is 'future' with a tableId); names and the final placement
// (displayRank; `rank` is an Elo rating) live in the groups' `players`.
const ME = 1001
const overview = {
  players: { 1001: { id: 1001, rank: 1486.38, result: 0, name: 'me' }, 1002: { id: 1002, rank: 1700.12, result: 0, name: 'Opp A' } },
  stages: {
    1: {
      status: 'finished',
      groups: [{
        id: 5000,
        index: 1,
        players: [
          { id: 1002, rank: 1776.51, name: 'Opp A', points: 24, played: 13, wins: 12, draws: 0, losses: 1, displayRank: 1 },
          { id: 1001, rank: 1486.38, name: 'me', points: 6, played: 8, wins: 3, draws: 0, losses: 5, displayRank: 8 },
          { id: 1003, rank: 1500, name: 'Opp B', points: 4, played: 8, wins: 2, draws: 0, losses: 6, displayRank: 9 },
        ],
        steps: [{ id: 1, matches: [
          { id: 1, position: 2, status: 'finished', tableId: 111, tableStatus: 'finished', endgameReason: 'normal_end', players: [
            { player_id: 1002, position: 2, result: 1, points: null, tie: 0, present: 1, ontime: 0, status: 'active' },
            { player_id: 1001, position: 1, result: 2, points: null, tie: 0, present: 1, ontime: 0, status: 'active' }] },
          { id: 2, position: 3, status: 'finished', tableId: 222, tableStatus: 'archive', endgameReason: 'normal_end', players: [
            { player_id: 1001, position: 2, result: 1, points: null, tie: 0, present: 1, ontime: 0, status: 'active' },
            { player_id: 1003, position: 1, result: 2, points: null, tie: 0, present: 1, ontime: 0, status: 'active' }] },
          { id: 3, position: 4, status: 'future', tableId: 333, tableStatus: 'asyncplay', players: [
            { player_id: 1001, position: 1, result: null, points: null, tie: null, present: 1, ontime: 0, status: 'active' },
            { player_id: 1003, position: 2, result: null, points: null, tie: null, present: 1, ontime: 0, status: 'active' }] },
          { id: 4, position: 5, status: 'future', tableId: null, players: [
            { player_id: 1001, position: 1, result: null, tie: null, status: 'active' },
            { player_id: 1002, position: 2, result: null, tie: null, status: 'active' }] },
          { id: 5, position: 6, status: 'finished', tableId: 555, tableStatus: 'finished', players: [
            { player_id: 1002, position: 1, result: 1, tie: 0, status: 'active' },
            { player_id: 1003, position: 2, result: 2, tie: 0, status: 'active' }] },
          { id: 6, position: 7, status: 'finished', tableId: 666, tableStatus: 'finished', players: [
            { player_id: 1001, position: 1, result: 1, tie: 1, status: 'active' },
            { player_id: 1003, position: 2, result: 1, tie: 1, status: 'active' }] },
        ] }],
      }],
    },
    2: { status: 'config', progress: 0, players: [], steps: [] },
  },
}

describe('collectMatches', () => {
  it('flattens stages -> groups -> steps -> matches, tolerating a stage with no groups', () => {
    expect(collectMatches(overview.stages).map(m => m.id)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('returns an empty array for missing/empty stages', () => {
    expect(collectMatches(undefined)).toEqual([])
    expect(collectMatches({})).toEqual([])
  })
})

describe('findActiveTableIds', () => {
  it('finds my open matches (status "future" with a table), skipping finished and table-less ones', () => {
    expect(findActiveTableIds(overview.stages, ME)).toEqual(['333'])
  })

  it('returns none when I have no match at all', () => {
    expect(findActiveTableIds(overview.stages, 999)).toEqual([])
  })
})

describe('overviewPlayerNames', () => {
  it('maps player ids to names from the top level and the group standings', () => {
    const names = overviewPlayerNames(overview)
    expect(names.get(1002)).toBe('Opp A')
    expect(names.get(1003)).toBe('Opp B')
  })
})

describe('collectMyMatches', () => {
  it('lists only my matches with opponent names and results (result 1 = won, 2 = lost, tie = draw)', () => {
    const m = collectMyMatches(overview.stages, ME, overviewPlayerNames(overview))
    expect(m.map(x => [x.tableId, x.opponents, x.status, x.result])).toEqual([
      ['111', ['Opp A'], 'finished', 'lost'],
      ['222', ['Opp B'], 'finished', 'won'],
      ['333', ['Opp B'], 'future', undefined],
      [undefined, ['Opp A'], 'future', undefined],
      ['666', ['Opp B'], 'finished', 'draw'],
    ])
    expect(m[0].tableUrl).toBe('https://boardgamearena.com/table?table=111')
  })

  it('falls back to the player id when no name is known', () => {
    expect(collectMyMatches(overview.stages, ME)[0].opponents).toEqual(['1002'])
  })
})

describe('findMyFinalRank', () => {
  it('reads displayRank from my row in the group standings, not the Elo-valued rank', () => {
    expect(findMyFinalRank(overview, ME)).toBe(8)
  })
  it('returns undefined when I am not listed', () => {
    expect(findMyFinalRank(overview, 999)).toBeUndefined()
  })
  it('uses the last stage I appear in', () => {
    const two = { stages: { 1: { groups: [{ players: [{ id: ME, displayRank: 5 }] }] }, 2: { groups: [{ players: [{ id: ME, displayRank: 2 }] }] } } }
    expect(findMyFinalRank(two, ME)).toBe(2)
  })
})
