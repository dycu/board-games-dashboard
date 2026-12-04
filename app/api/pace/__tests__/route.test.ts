/**
 * @jest-environment node
 */
jest.mock('@vercel/kv', () => ({ kv: { mget: jest.fn().mockResolvedValue([]) } }))
jest.mock('@/lib/pace/store', () => ({
  getMeta: jest.fn(),
  getTables: jest.fn(),
  getAllTurns: jest.fn(),
}))
jest.mock('@/lib/pace/loadSamples', () => ({ getLoadSamples: jest.fn() }))
jest.mock('@/lib/rallyPace/store', () => ({ getRallyGames: jest.fn() }))
jest.mock('@/lib/eighteenxxPace/store', () => ({ getEighteenxxPaceGames: jest.fn() }))
jest.mock('@/lib/connectors/hansa', () => ({ listActiveHansaGameEtas: jest.fn() }))
jest.mock('@/lib/firstSeenPace/store', () => ({ getTracked: jest.fn(), getSamples: jest.fn() }))
jest.mock('@/lib/firstSeenPace/progress', () => ({ listTrackedFirstSeenGameEtas: jest.fn() }))
jest.mock('@/lib/prefs', () => ({ getPrefs: jest.fn() }))

import { getMeta, getTables, getAllTurns } from '@/lib/pace/store'
import { getLoadSamples } from '@/lib/pace/loadSamples'
import { getRallyGames } from '@/lib/rallyPace/store'
import { getEighteenxxPaceGames } from '@/lib/eighteenxxPace/store'
import { listActiveHansaGameEtas } from '@/lib/connectors/hansa'
import { getTracked, getSamples } from '@/lib/firstSeenPace/store'
import { listTrackedFirstSeenGameEtas } from '@/lib/firstSeenPace/progress'
import { getPrefs } from '@/lib/prefs'
import { LoadSample } from '@/lib/pace/loadSamples'
import { DEFAULT_CAPACITY_TARGETS } from '@/lib/types'
import { GET } from '../route'
import { PaceTable } from '@/lib/pace/store'
import { INITIAL_TURN_STATE } from '@/lib/pace/bgaTurns'

const mockGetMeta = getMeta as jest.Mock
const mockGetTables = getTables as jest.Mock
const mockGetAllTurns = getAllTurns as jest.Mock
const mockGetLoadSamples = getLoadSamples as jest.Mock
const mockGetRallyGames = getRallyGames as jest.Mock
const mockGetEighteenxxPaceGames = getEighteenxxPaceGames as jest.Mock
const mockListActiveHansaGameEtas = listActiveHansaGameEtas as jest.Mock
const mockGetTracked = getTracked as jest.Mock
const mockGetSamples = getSamples as jest.Mock
const mockListTrackedFirstSeenGameEtas = listTrackedFirstSeenGameEtas as jest.Mock
const mockGetPrefs = getPrefs as jest.Mock

const NOW = Math.floor(Date.now() / 1000)
const table = (id: string, game: string, end: number | null, turnCount: number | null, extra: Partial<PaceTable> = {}): PaceTable => ({
  id, game, start: NOW - 86400, end, history: end === null ? 'synced' : 'done', state: INITIAL_TURN_STATE,
  ...(turnCount !== null && { totalTurnState: { lastPacketId: 0, lastActivePlayer: null, count: turnCount } }),
  ...extra,
})

describe('GET /api/pace', () => {
  beforeEach(() => {
    mockGetMeta.mockResolvedValue({ trackingStartedAt: 0, lastSyncAt: NOW, indexComplete: true, nextIndexPage: 1 })
    mockGetAllTurns.mockResolvedValue({})
    mockGetLoadSamples.mockResolvedValue([])
    mockGetRallyGames.mockResolvedValue({ r1: { id: 'r1', game: 'maria', end: 1000, turn: 20 } })
    mockGetEighteenxxPaceGames.mockResolvedValue({ e1: { id: 'e1', title: '1846', end: 1000, actionCount: 0 } })
    mockListActiveHansaGameEtas.mockResolvedValue([])
    mockGetTracked.mockResolvedValue({})
    mockGetSamples.mockResolvedValue({})
    mockListTrackedFirstSeenGameEtas.mockResolvedValue([])
    mockGetPrefs.mockResolvedValue({})
  })

  it('reports an active game with an estimate in activeEtas, soonest first', async () => {
    mockGetTables.mockResolvedValue({
      active: table('active', 'thecrew', null, 5),
      f1: table('f1', 'thecrew', 1000, 30),
    })

    const res = await GET()
    const json = await res.json()
    expect(json.activeEtas).toHaveLength(1)
    expect(json.activeEtas[0]).toMatchObject({ id: 'bga:active', platform: 'bga', game: 'thecrew' })
  })

  it('includes active games from the 18xx and Hansa trackers too, not just BGA', async () => {
    mockGetTables.mockResolvedValue({})
    mockGetEighteenxxPaceGames.mockResolvedValue({
      active18xx: { id: 'active18xx', title: '1846', end: null, actionCount: 60, start: NOW - 86400 },
      f1: { id: 'f1', title: '1846', end: 1000, actionCount: 120 },
    })
    mockListActiveHansaGameEtas.mockResolvedValue([
      { id: 'hgame1', game: 'Hansa Teutonica', percent: 40, sampleCount: 5, etaSeconds: 12345 },
    ])

    const res = await GET()
    const json = await res.json()
    const byId = Object.fromEntries(json.activeEtas.map((g: any) => [g.id, g]))
    expect(byId['eighteenxx:active18xx']).toMatchObject({ platform: 'eighteenxx', game: '1846' })
    expect(byId['hansa:hgame1']).toMatchObject({ platform: 'hansa', game: 'Hansa Teutonica', etaSeconds: 12345 })
  })

  it('passes HANSA_USER_ID through to the Hansa tracker and still responds if it rejects', async () => {
    mockGetTables.mockResolvedValue({})
    mockListActiveHansaGameEtas.mockRejectedValue(new Error('hansa down'))

    const res = await GET()
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.activeEtas.some((g: any) => g.platform === 'hansa')).toBe(false)
  })

  it('reports per-platform tracker health counts', async () => {
    mockGetTables.mockResolvedValue({
      f1: table('f1', 'thecrew', 1000, 30),
      f2: table('f2', 'thecrew', 1000, 0), // finished but no turn sample
    })

    const res = await GET()
    const json = await res.json()
    expect(json.health).toMatchObject({
      bga: { tracked: 2, finishedWithSample: 1 },
      rally: { tracked: 1, finishedWithSample: 1 },
      eighteenxx: { tracked: 1, finishedWithSample: 0 },
      hansa: null,
    })
  })

  it('includes self-timed platforms (OBG etc.) in activeEtas and health', async () => {
    mockGetTables.mockResolvedValue({})
    mockListTrackedFirstSeenGameEtas.mockImplementation(async (platform: string) =>
      platform === 'obg' ? [{ id: 'obg:1', game: 'Indonesia', percent: 60, sampleCount: 4, timeBased: true, etaSeconds: 5000 }] : [])
    mockGetTracked.mockImplementation(async (platform: string) =>
      platform === 'obg' ? { 'obg:1': { typeId: 'Indonesia', firstSeenAt: NOW - 1000 } } : {})
    mockGetSamples.mockImplementation(async (platform: string) =>
      platform === 'obg' ? { Indonesia: [8000, 9000] } : {})

    const res = await GET()
    const json = await res.json()
    const byId = Object.fromEntries(json.activeEtas.map((g: any) => [g.id, g]))
    expect(byId['obg:1']).toMatchObject({ platform: 'obg', game: 'Indonesia', selfTimed: true, etaSeconds: 5000 })
    expect(json.health.obg).toEqual({ tracked: 1 + 2, finishedWithSample: 2 })
    expect(json.health.yucata).toEqual({ tracked: 0, finishedWithSample: 0 })
  })

  it('still responds when the rally/18xx stores fail to load', async () => {
    mockGetTables.mockResolvedValue({})
    mockGetRallyGames.mockRejectedValue(new Error('kv down'))
    mockGetEighteenxxPaceGames.mockRejectedValue(new Error('kv down'))

    const res = await GET()
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.health.rally).toMatchObject({ tracked: 0 })
  })

  it("a period's summary reads only the turns of tables running in it, with the same result", async () => {
    const DAY = 86400
    const covered = { ...INITIAL_TURN_STATE, lastPacketId: 5 }
    const at = (id: string, start: number, end: number | null): PaceTable => ({ ...table(id, 'thecrew', end, null), start, state: covered })
    const tables = {
      old: at('old', NOW - 60 * DAY, NOW - 40 * DAY),         // over before the period
      edge: at('edge', NOW - 20 * DAY, NOW - 7 * DAY - 3600), // ended an hour before it: kept by the margin
      inside: at('inside', NOW - 10 * DAY, NOW - 2 * DAY),
      running: at('running', NOW - 30 * DAY, null),
      later: at('later', NOW + 3 * DAY, null),                // started after it
    }
    const turns: Record<string, [number, number][]> = {
      old: [[NOW - 50 * DAY, NOW - 49 * DAY]],
      edge: [[NOW - 8 * DAY, NOW - 7 * DAY - 3600]],
      inside: [[NOW - 6 * DAY, NOW - 5 * DAY], [NOW - 4 * DAY, NOW - 3 * DAY - 7200]],
      running: [[NOW - 25 * DAY, NOW - 24 * DAY], [NOW - 2 * DAY, NOW - DAY]],
      later: [],
    }
    mockGetTables.mockResolvedValue(tables)
    mockGetAllTurns.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, turns[id] ?? []])))
    mockGetLoadSamples.mockClear()

    const from = NOW - 7 * DAY
    const res = await GET(new Request(`https://x/api/pace?from=${from}&to=${NOW}`))
    const { recent } = await res.json()

    const { computePaceStats } = jest.requireActual('@/lib/pace/stats')
    expect(recent).toEqual(computePaceStats(Object.values(tables), turns, NOW, 7, []).recent)
    expect(recent.turns).toBe(3)
    expect(mockGetAllTurns).toHaveBeenLastCalledWith(['edge', 'inside', 'running'])
    expect(mockGetLoadSamples).not.toHaveBeenCalled()
  })

  // One running BGA game throughout; the other platforms' games set the total
  // load. Light phase: 3 games elsewhere (load 4), 1h turns, 1 game elsewhere
  // waiting. Heavy phase: 8 elsewhere (load 9), 5h turns, 6 waiting elsewhere.
  function capacityHistory() {
    const HOUR = 3600
    const turns: [number, number][] = []
    const samples: LoadSample[] = []
    const phase = (base: number, other: number, waitingOther: number, respHours: number) => {
      const counts = { bga: 1, obg: other }
      // The BGA entry is ignored: BGA's own turns say whether a BGA game waited
      const waiting = { bga: 9, obg: waitingOther }
      samples.push({ t: base - 60, counts, waiting }) // so the first turn has a snapshot to be placed by
      for (let k = 0; k < 20; k++) {
        const start = base + k * 6 * HOUR
        turns.push([start, start + respHours * HOUR])
        samples.push({ t: start + 30 * 60, counts, waiting }) // my turn is open: 1 BGA game waits
        if (k < 5) samples.push({ t: start + respHours * HOUR + 60, counts, waiting }) // answered: none
      }
    }
    phase(NOW - 20 * 86400, 3, 1, 1)
    phase(NOW - 10 * 86400, 8, 6, 5)
    mockGetTables.mockResolvedValue({ g: { ...table('g', 'thecrew', null, null), start: NOW - 30 * 86400 } })
    mockGetAllTurns.mockResolvedValue({ g: turns })
    mockGetLoadSamples.mockResolvedValue(samples)
  }

  it('returns capacity bands and a suggestion', async () => {
    capacityHistory()
    const targets = { medianHours: 3, waiting: 5 }
    mockGetPrefs.mockResolvedValue({ maxGames: 12, capacityTargets: targets })

    const res = await GET()
    const { capacity } = await res.json()
    expect(capacity.targets).toEqual(targets)
    expect(capacity.maxGames).toBe(12)
    // waiting = BGA turn open (1 or 0) + the other platforms' waiting count
    expect(capacity.bands).toEqual([
      expect.objectContaining({ from: 0, to: 4, turns: 20, samples: 26, medianHours: 1, waiting: 2, bgaOnly: false, counted: true, passes: true }),
      expect.objectContaining({ from: 5, to: 9, turns: 20, samples: 26, medianHours: 5, waiting: 7, bgaOnly: false, counted: true, passes: false }),
    ])
    expect(capacity.suggestion).toMatchObject({ kind: 'limit', games: 4 })
  })

  it('judges capacity by the default targets when none are set, with no limit', async () => {
    capacityHistory()

    const res = await GET()
    const { capacity } = await res.json()
    expect(capacity.targets).toEqual(DEFAULT_CAPACITY_TARGETS)
    expect(capacity.maxGames).toBeNull()
    expect(capacity.suggestion).toMatchObject({ kind: 'limit', games: 4 })
  })

  it('counts only BGA games as waiting in samples from before other platforms were recorded', async () => {
    capacityHistory()
    const samples: LoadSample[] = await mockGetLoadSamples()
    mockGetLoadSamples.mockResolvedValue(samples.map(({ t, counts }) => ({ t, counts })))

    const res = await GET()
    const { capacity } = await res.json()
    expect(capacity.bands[0]).toMatchObject({ bgaOnly: true, waiting: 1 })
  })

  it('period path (?from&to) does not compute capacity', async () => {
    capacityHistory()
    mockGetPrefs.mockClear()
    const res = await GET(new Request(`https://x/api/pace?from=${NOW - 30 * 86400}&to=${NOW}`))
    const json = await res.json()
    expect(json.recent).toBeDefined()
    expect(json.capacity).toBeUndefined()
    expect(mockGetPrefs).not.toHaveBeenCalled()
  })
})

