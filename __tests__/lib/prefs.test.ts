import { getPrefs, savePrefs, MEMO_MS } from '@/lib/prefs'
import { DEFAULT_PREFS } from '@/lib/types'

jest.mock('@vercel/kv', () => ({
  kv: {
    get: jest.fn(),
    set: jest.fn(),
  },
}))

import { kv } from '@vercel/kv'

describe('prefs', () => {
  // each test starts past the previous one's remembered read (see MEMO_MS)
  let clock = Date.now()
  beforeEach(() => {
    jest.clearAllMocks()
    clock += MEMO_MS + 1
    jest.spyOn(Date, 'now').mockImplementation(() => clock)
  })
  afterEach(() => jest.restoreAllMocks())

  it('returns defaults when KV has no entry', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue(null)
    const result = await getPrefs()
    expect(result).toEqual(DEFAULT_PREFS)
  })

  it('returns stored prefs when KV has entry', async () => {
    const stored = { ...DEFAULT_PREFS, pins: ['bga:1'] }
    ;(kv.get as jest.Mock).mockResolvedValue(stored)
    const result = await getPrefs()
    expect(result).toEqual(stored)
  })

  it('merges partial update into existing prefs', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue(DEFAULT_PREFS)
    await savePrefs({ pins: ['bga:99'] })
    expect(kv.set).toHaveBeenCalledWith(
      'user-prefs',
      { ...DEFAULT_PREFS, pins: ['bga:99'] }
    )
  })

  it('a null value removes that key', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, maxGames: 55 })
    await savePrefs({ maxGames: null })
    const saved = (kv.set as jest.Mock).mock.calls[0][1]
    expect(saved).toEqual(DEFAULT_PREFS)
    expect('maxGames' in saved).toBe(false)
  })

  it('keeps a null that means something (history filter: none selected)', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue(DEFAULT_PREFS)
    await savePrefs({ historyPlatformFilter: null })
    expect(kv.set).toHaveBeenCalledWith('user-prefs', { ...DEFAULT_PREFS, historyPlatformFilter: null })
  })

  it('falls back to defaults when KV throws', async () => {
    ;(kv.get as jest.Mock).mockRejectedValue(new Error('KV down'))
    const result = await getPrefs()
    expect(result).toEqual(DEFAULT_PREFS)
  })
})

describe('prefs memo', () => {
  let clock = Date.now() + 10 * MEMO_MS
  beforeEach(() => {
    jest.clearAllMocks()
    clock += MEMO_MS + 1
    jest.spyOn(Date, 'now').mockImplementation(() => clock)
  })
  afterEach(() => jest.restoreAllMocks())

  it('reuses a read for MEMO_MS, then reads again', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, pins: ['a'] })
    await getPrefs()
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, pins: ['b'] })
    clock += MEMO_MS - 1
    expect((await getPrefs()).pins).toEqual(['a'])
    clock += 1
    expect((await getPrefs()).pins).toEqual(['b'])
    expect(kv.get).toHaveBeenCalledTimes(2)
  })

  it('fresh reads always go to the database', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, pins: ['a'] })
    await getPrefs()
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, pins: ['b'] })
    expect((await getPrefs({ fresh: true })).pins).toEqual(['b'])
  })

  it('saving merges into a fresh read, and this instance then sees what it saved', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, pins: ['old'] })
    await getPrefs()
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, pins: ['other device'] })
    await savePrefs({ refreshIntervalSeconds: 300 })
    expect(kv.set).toHaveBeenCalledWith('user-prefs', { ...DEFAULT_PREFS, pins: ['other device'], refreshIntervalSeconds: 300 })
    expect((await getPrefs()).refreshIntervalSeconds).toBe(300)
  })

  it('a caller changing what it got does not change the next read', async () => {
    ;(kv.get as jest.Mock).mockResolvedValue({ ...DEFAULT_PREFS, pins: ['a'] })
    const first = await getPrefs()
    first.pins!.push('mutated')
    expect((await getPrefs()).pins).toEqual(['a'])
  })
})
