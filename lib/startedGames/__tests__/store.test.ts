jest.mock('@vercel/kv', () => ({ kv: { get: jest.fn(), set: jest.fn() } }))
import { mergeStarted, MAX_STARTED } from '../store'
import type { StartedGame } from '../diff'

const started = (id: string, at: string): StartedGame => ({ id, platform: 'bga', gameName: id, gameUrl: `https://x/${id}`, at, wasWaiting: true })

describe('mergeStarted', () => {
  it('puts new starts first, newest first', () => {
    const merged = mergeStarted([started('a', '2026-12-05T08:00:00Z')], [started('b', '2026-12-05T09:00:00Z')])
    expect(merged.map(g => g.id)).toEqual(['b', 'a'])
  })

  it('does not list a game twice, and returns the same list when nothing is new', () => {
    const existing = [started('a', '2026-12-05T08:00:00Z')]
    expect(mergeStarted(existing, [started('a', '2026-12-05T09:00:00Z')])).toBe(existing)
  })

  it('keeps no more than MAX_STARTED, dropping the oldest', () => {
    const existing = Array.from({ length: MAX_STARTED }, (_, i) => started(`g${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()))
    const merged = mergeStarted(existing, [started('new', '2026-12-05T00:00:00Z')])
    expect(merged).toHaveLength(MAX_STARTED)
    expect(merged[0].id).toBe('new')
    expect(merged.some(g => g.id === 'g0')).toBe(false)
  })
})
