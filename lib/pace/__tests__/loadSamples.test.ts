jest.mock('@vercel/kv', () => ({ kv: { set: jest.fn(), rpush: jest.fn(), ltrim: jest.fn(), lrange: jest.fn() } }))

import { kv } from '@vercel/kv'
import { recordLoadSample, sampleCounts } from '../loadSamples'
import { Game } from '../../types'

const set = kv.set as jest.Mock
const rpush = kv.rpush as jest.Mock

beforeEach(() => jest.clearAllMocks())

describe('recordLoadSample', () => {
  it('stores a sample when the throttle lock is free', async () => {
    set.mockResolvedValue('OK')
    await recordLoadSample({ bga: 28, yucata: 4 })
    expect(set).toHaveBeenCalledWith('pace:v1:load-sample-lock', 1, { nx: true, ex: 600 })
    expect(rpush).toHaveBeenCalledWith('pace:v1:load-samples', expect.objectContaining({ counts: { bga: 28, yucata: 4 } }))
  })

  it('skips when a sample was taken in the last 10 minutes', async () => {
    set.mockResolvedValue(null)
    await recordLoadSample({ bga: 28 })
    expect(rpush).not.toHaveBeenCalled()
  })

  it('never throws when KV fails', async () => {
    set.mockRejectedValue(new Error('KV down'))
    await expect(recordLoadSample({ bga: 1 })).resolves.toBeUndefined()
  })

  it('records nothing when every platform errored', async () => {
    await recordLoadSample({})
    expect(set).not.toHaveBeenCalled()
  })
})

describe('recordLoadSample waiting counts', () => {
  // A fresh module per call: a stored sample makes this instance skip asking
  // for the lock again for 10 minutes, which would hide the second sample
  async function recordFresh(...args: Parameters<typeof recordLoadSample>) {
    jest.resetModules()
    const freshKv = jest.requireMock('@vercel/kv').kv
    freshKv.set.mockResolvedValue('OK')
    const fresh = await import('../loadSamples')
    await fresh.recordLoadSample(...args)
    return freshKv.rpush.mock.calls.at(-1)[1]
  }

  it('recordLoadSample stores waiting without zero entries, keeping an all-zero moment as {}', async () => {
    expect(await recordFresh({ bga: 28, yucata: 4 }, { bga: 3, yucata: 0 }))
      .toEqual({ t: expect.any(Number), counts: { bga: 28, yucata: 4 }, waiting: { bga: 3 } })
    // Nothing waited, but it was counted: unlike an old sample without the field
    expect(await recordFresh({ bga: 28 }, { bga: 0 }))
      .toEqual({ t: expect.any(Number), counts: { bga: 28 }, waiting: {} })
    expect(await recordFresh({ bga: 28 }))
      .toEqual({ t: expect.any(Number), counts: { bga: 28 } })
  })
})

describe('sampleCounts', () => {
  const game = (platform: Game['platform'], myTurn: boolean, pending?: boolean): Game =>
    ({ id: `${platform}:1`, platform, gameName: 'x', myTurn, ...(pending ? { pending } : {}) }) as Game

  it('sampleCounts skips pending lobbies and counts myTurn games as waiting', () => {
    const { counts, waiting } = sampleCounts({
      bga: [game('bga', true), game('bga', false), game('bga', true, true), game('bga', false, true)],
      yucata: [game('yucata', false)],
      obg: [],
    })
    expect(counts).toEqual({ bga: 2, yucata: 1, obg: 0 })
    expect(waiting).toEqual({ bga: 1, yucata: 0, obg: 0 })
  })
})
