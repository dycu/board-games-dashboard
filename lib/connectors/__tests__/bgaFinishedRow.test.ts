/**
 * @jest-environment node
 */
import { bgaFinishedRow } from '../bga'

const row = (over: Record<string, unknown>) => ({
  table_id: '1', game_name: 'azul', game_id: '7', end: '1780000000', players: '10,11', ranks: '1,2', player_names: 'me,them', scores: '50,40',
  cancelled: '0', is_coop: '0', unranked: '0', ...over,
})

describe('bgaFinishedRow result', () => {
  it('marks a one-player game as solo, not a draw', () => {
    const g = bgaFinishedRow(row({ players: '10', ranks: '1', player_names: 'me', scores: '120' }), '10', new Map())
    expect(g.result).toBe('solo')
    expect(g.playerCount).toBe(1)
    expect(g.opponents).toEqual([])
  })

  it('still scores a two-player game as a win, loss or draw', () => {
    expect(bgaFinishedRow(row({}), '10', new Map()).result).toBe('won')
    expect(bgaFinishedRow(row({}), '11', new Map()).result).toBe('lost')
    expect(bgaFinishedRow(row({ ranks: '1,1' }), '10', new Map()).result).toBe('draw')
  })

  it('still marks a multi-player co-op game as co-op', () => {
    expect(bgaFinishedRow(row({ is_coop: '1', ranks: '1,1' }), '10', new Map()).result).toBe('coop')
  })
})
