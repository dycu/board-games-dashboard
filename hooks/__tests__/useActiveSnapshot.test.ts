import { renderHook, waitFor } from '@testing-library/react'
import { useActiveSnapshot, useActiveSnapshotWithTime, resetActiveSnapshotCache } from '../useActiveSnapshot'

const game = { id: 'bga:1', platform: 'bga', gameName: 'Indonesia', lastMoveAt: '2026-01-01T00:00:00.000Z', myTurn: true, players: [], gameUrl: 'x' }

beforeEach(() => {
  resetActiveSnapshotCache()
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ games: [game], fetchedAt: '2026-01-02T03:04:05.000Z' }) })) as unknown as typeof fetch
})

describe('useActiveSnapshot', () => {
  it('gives the active games with real dates once the server answers', async () => {
    const { result } = renderHook(() => useActiveSnapshot())
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current).not.toBeNull())
    expect(result.current![0].lastMoveAt).toBeInstanceOf(Date)
    expect(global.fetch).toHaveBeenCalledWith('/api/games/snapshot')
  })

  it('also says when the server last refreshed it', async () => {
    const { result } = renderHook(() => useActiveSnapshotWithTime())
    await waitFor(() => expect(result.current).not.toBeNull())
    expect(result.current!.fetchedAt).toBe('2026-01-02T03:04:05.000Z')
    expect(result.current!.items).toHaveLength(1)
  })

  it('asks nobody while it is not enabled, and once for everything on the page', async () => {
    renderHook(() => useActiveSnapshot(false))
    expect(global.fetch).not.toHaveBeenCalled()
    const a = renderHook(() => useActiveSnapshot())
    const b = renderHook(() => useActiveSnapshot())
    await waitFor(() => expect(a.result.current).not.toBeNull())
    await waitFor(() => expect(b.result.current).not.toBeNull())
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })
})
