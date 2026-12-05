import { startedRows } from '../view'
import type { StartedGame } from '../diff'
import type { Game } from '../../types'

const iso = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString()

const active = (id: string, over: Partial<Game> = {}) => ({
  id, platform: 'bga' as const, gameName: `Game ${id}`, gameUrl: `https://x/${id}`, players: [] as string[], ...over,
})
const recorded = (id: string, at: string, over: Partial<StartedGame> = {}): StartedGame => ({
  id, platform: 'bga', gameName: `Game ${id}`, gameUrl: `https://x/${id}`, at, wasWaiting: true, ...over,
})

describe('startedRows', () => {
  it('adds running games the site dates, as started', () => {
    const rows = startedRows([], [active('a', { startedAt: iso(4, 11) })])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'a', at: iso(4, 11), wasWaiting: false })
    expect(rows[0].created).toBeUndefined()
  })

  it('marks games the site only dates by creation as created', () => {
    const [row] = startedRows([], [active('a', { createdAt: iso(5, 8) })])
    expect(row.created).toBe(true)
  })

  it('prefers the start over the creation when a site gives both', () => {
    const [row] = startedRows([], [active('a', { startedAt: iso(5, 9), createdAt: iso(4, 9) })])
    expect(row.at).toBe(iso(5, 9))
    expect(row.created).toBeUndefined()
  })

  it('keeps a recorded start as it is, instead of adding the same game again', () => {
    const rows = startedRows([recorded('a', iso(5, 14))], [active('a', { startedAt: iso(4, 11) })])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'a', at: iso(5, 14), wasWaiting: true })
  })

  it('shows a recorded start\'s players as they are now, with their avatars', () => {
    const [row] = startedRows(
      [recorded('a', iso(5, 14), { players: ['old'] })],
      [active('a', { players: ['alice', 'bob'], playerAvatars: { alice: 'https://x/alice.jpg' } })],
    )
    expect(row.players).toEqual(['alice', 'bob'])
    expect(row.playerAvatars).toEqual({ alice: 'https://x/alice.jpg' })
  })

  it('keeps the recorded players for a game that is no longer running', () => {
    const [row] = startedRows([recorded('gone', iso(5, 14), { players: ['carol'] })], [])
    expect(row.players).toEqual(['carol'])
  })

  it('leaves out lobbies and games the site gives no date for', () => {
    expect(startedRows([], [active('l', { pending: true, createdAt: iso(5, 8) }), active('n')])).toEqual([])
  })

  it('lists everything newest first, recorded and site-dated together', () => {
    const rows = startedRows([recorded('r', iso(5, 10))], [active('a', { startedAt: iso(5, 12) }), active('b', { createdAt: iso(4, 9) })])
    expect(rows.map(r => r.id)).toEqual(['a', 'r', 'b'])
  })
})
