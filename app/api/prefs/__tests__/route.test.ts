/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server'

jest.mock('@/lib/prefs')

import { getPrefs, savePrefs } from '@/lib/prefs'
import { GET, POST } from '../route'

const mockGetPrefs = getPrefs as jest.MockedFunction<typeof getPrefs>
const mockSavePrefs = savePrefs as jest.MockedFunction<typeof savePrefs>

const defaultPrefs = {
  pins: [],
  sunk: [],
  sort: 'longest-wait' as const,
  filter: { turnStatus: 'all' as const, platforms: [] },
  disabledPlatforms: [],
  opponentSlowDays: 5,
  deadlineSoonHours: 24,
}

describe('GET /api/prefs', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('returns prefs from getPrefs()', async () => {
    mockGetPrefs.mockResolvedValue(defaultPrefs)

    const res = await GET()
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(data).toEqual(defaultPrefs)
    expect(mockGetPrefs).toHaveBeenCalledTimes(1)
  })
})

describe('POST /api/prefs', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('calls savePrefs with request body and returns updated prefs', async () => {
    const updatedPrefs = {
      pins: ['bga:123'],
      sunk: [],
      sort: 'most-recent' as const,
      filter: { turnStatus: 'my-turn' as const, platforms: [] },
      disabledPlatforms: [],
      opponentSlowDays: 5,
      deadlineSoonHours: 24,
    }
    mockSavePrefs.mockResolvedValue(undefined)
    mockGetPrefs.mockResolvedValue(updatedPrefs)

    const body = { pins: ['bga:123'], sort: 'most-recent' }
    const req = new NextRequest('http://localhost/api/prefs', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    })
    const res = await POST(req)
    const data = await res.json()

    expect(res.status).toBe(200)
    expect(mockSavePrefs).toHaveBeenCalledWith(body)
    expect(data).toEqual(updatedPrefs)
  })
})

describe('POST /api/prefs capacity validation', () => {
  afterEach(() => jest.clearAllMocks())

  const post = (body: unknown) => POST(new NextRequest('http://localhost/api/prefs', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  }))

  it('rejects maxGames 0, 2.5 and 501 with 400 and keeps prefs', async () => {
    for (const maxGames of [0, 2.5, 501, '55']) {
      const res = await post({ maxGames })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toEqual(expect.any(String))
    }
    expect(mockSavePrefs).not.toHaveBeenCalled()
  })

  it('rejects out-of-range capacityTargets with 400 and keeps prefs', async () => {
    for (const capacityTargets of [
      { medianHours: 0.05, waiting: 5 },
      { medianHours: 49, waiting: 5 },
      { medianHours: 2, waiting: -1 },
      { medianHours: 2, waiting: 1.5 },
      { medianHours: 2, waiting: 101 },
      { medianHours: 2 },
      null,
    ]) {
      const res = await post({ capacityTargets })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toEqual(expect.any(String))
    }
    expect(mockSavePrefs).not.toHaveBeenCalled()
  })

  it('accepts maxGames 55 and capacityTargets {2,5}', async () => {
    mockSavePrefs.mockResolvedValue(undefined)
    mockGetPrefs.mockResolvedValue({ ...defaultPrefs, maxGames: 55, capacityTargets: { medianHours: 2, waiting: 5 } })
    const body = { maxGames: 55, capacityTargets: { medianHours: 2, waiting: 5 } }
    const res = await post(body)
    expect(res.status).toBe(200)
    expect(mockSavePrefs).toHaveBeenCalledWith(body)
  })

  it('accepts maxGames null, which removes the limit', async () => {
    mockSavePrefs.mockResolvedValue(undefined)
    mockGetPrefs.mockResolvedValue(defaultPrefs)
    const res = await post({ maxGames: null })
    expect(res.status).toBe(200)
    expect(mockSavePrefs).toHaveBeenCalledWith({ maxGames: null })
  })
})
