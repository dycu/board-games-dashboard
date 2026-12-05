import { startedRows, startOfYesterday } from '../view'
import type { StartedGame } from '../diff'
import type { Game } from '../../types'

const NOW = new Date(2026, 11, 5, 15, 0) // 5 Dec, local
const iso = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString()

const active = (id: string, over: Partial<Game> = {}) => ({
  id, platform: 'bga' as const, gameName: `Game ${id}`, gameUrl: `https://x/${id}`, ...over,
})
const recorded = (id: string, at: string, wasWaiting = true): StartedGame => ({
  id, platform: 'bga', gameName: `Game ${id}`, gameUrl: `https://x/${id}`, at, wasWaiting,
})

describe('startedRows', () => {
  it('adds running games the site dates to since yesterday, as started', () => {
    const rows = startedRows([], [active('a', { startedAt: iso(4, 11) }), active('old', { startedAt: iso(3, 23, 59) })], NOW)
    expect(rows.map(r => r.id)).toEqual(['a'])
    expect(rows[0]).toMatchObject({ at: iso(4, 11), wasWaiting: false })
    expect(rows[0].created).toBeUndefined()
  })

  it('marks games the site only dates by creation as created', () => {
    const [row] = startedRows([], [active('a', { createdAt: iso(5, 8) })], NOW)
    expect(row.created).toBe(true)
  })

  it('prefers the start over the creation when a site gives both', () => {
    const [row] = startedRows([], [active('a', { startedAt: iso(5, 9), createdAt: iso(4, 9) })], NOW)
    expect(row.at).toBe(iso(5, 9))
    expect(row.created).toBeUndefined()
  })

  it('keeps a recorded start as it is, instead of adding the same game again', () => {
    const rows = startedRows([recorded('a', iso(5, 14))], [active('a', { startedAt: iso(4, 11) })], NOW)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 'a', at: iso(5, 14), wasWaiting: true })
  })

  it('leaves out lobbies and games the site gives no date for', () => {
    expect(startedRows([], [active('l', { pending: true, createdAt: iso(5, 8) }), active('n')], NOW)).toEqual([])
  })

  it('lists everything newest first, recorded and site-dated together', () => {
    const rows = startedRows([recorded('r', iso(5, 10))], [active('a', { startedAt: iso(5, 12) }), active('b', { createdAt: iso(4, 9) })], NOW)
    expect(rows.map(r => r.id)).toEqual(['a', 'r', 'b'])
  })
})

describe('startOfYesterday', () => {
  it('is midnight at the start of the day before', () => {
    expect(startOfYesterday(NOW)).toBe(new Date(2026, 11, 4).getTime())
  })
})
