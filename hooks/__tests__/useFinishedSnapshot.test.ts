import { renderHook, waitFor } from '@testing-library/react'
import { useFinishedSnapshot, resetFinishedSnapshotCache } from '../useFinishedSnapshot'

const game = { id: 'bga:1', platform: 'bga', gameName: 'Indonesia', completedAt: '2026-01-01T00:00:00.000Z', completedAgo: '', gameUrl: 'x' }

beforeEach(() => {
  resetFinishedSnapshotCache()
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ games: [game], fetchedAt: '2026-01-02T00:00:00.000Z' }) })) as unknown as typeof fetch
})

describe('useFinishedSnapshot', () => {
  it('is null until the server answers, then the games with real dates', async () => {
    const { result } = renderHook(() => useFinishedSnapshot())
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current).not.toBeNull())
    expect(result.current![0].completedAt).toBeInstanceOf(Date)
    expect(result.current![0].gameName).toBe('Indonesia')
    expect(global.fetch).toHaveBeenCalledWith('/api/finished-games/snapshot')
  })

  it('asks once however many things on the page use it', async () => {
    const a = renderHook(() => useFinishedSnapshot())
    const b = renderHook(() => useFinishedSnapshot())
    await waitFor(() => expect(a.result.current).not.toBeNull())
    await waitFor(() => expect(b.result.current).not.toBeNull())
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it('gives an empty list, and tries again next time, when the server fails', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })) as unknown as typeof fetch
    const { result } = renderHook(() => useFinishedSnapshot())
    await waitFor(() => expect(result.current).toEqual([]))
    resetFinishedSnapshotCache()
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ games: [game] }) })) as unknown as typeof fetch
    const again = renderHook(() => useFinishedSnapshot())
    await waitFor(() => expect(again.result.current).toHaveLength(1))
  })
})
