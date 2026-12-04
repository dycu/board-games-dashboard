import { capacityBands, suggestLimit, CapacityBand } from '../capacity'

const H = 3600
const TARGETS = { medianHours: 2, waiting: 5 }

// n turns at one load, all answered in `hrs` hours
const turnsAt = (load: number, n: number, hrs: number) =>
  Array.from({ length: n }, () => ({ load, resp: hrs * H }))
// n samples at one load with the given waiting counts
const samplesAt = (load: number, n: number, waitingBga: number, waitingAll: number | null = null) =>
  Array.from({ length: n }, () => ({ load, waitingAll, waitingBga }))

const band = (from: number, extra: Partial<CapacityBand>): CapacityBand => ({
  from, to: from + 4, maxLoad: from + 4, turns: 20, medianHours: 1, p90Hours: 1, samples: 25, waiting: 2,
  bgaOnly: false, counted: true, passes: true, ...extra,
})

describe('capacityBands', () => {
  it('groups turns and samples into 5-wide bands', () => {
    const bands = capacityBands({
      turns: [{ load: 45, resp: 1 * H }, { load: 49, resp: 3 * H }, { load: 50, resp: 2 * H }, { load: 47, resp: 2 * H }],
      samples: [{ load: 46, waitingAll: null, waitingBga: 3 }, { load: 52, waitingAll: null, waitingBga: 6 }],
      targets: TARGETS,
    })
    expect(bands.map(b => [b.from, b.to, b.turns, b.samples])).toEqual([[45, 49, 3, 1], [50, 54, 1, 1]])
    expect(bands[0].medianHours).toBe(2)
    expect(bands[0].p90Hours).toBeCloseTo(2.8)
    expect(bands[0].waiting).toBe(3)
    expect(bands[1].waiting).toBe(6)
    // The most games actually seen in each band, from turns or samples
    expect(bands.map(b => b.maxLoad)).toEqual([49, 52])
  })

  it('a band needs ≥15 turns and ≥20 samples to count', () => {
    const bands = capacityBands({
      turns: [...turnsAt(10, 15, 1), ...turnsAt(20, 14, 1), ...turnsAt(30, 15, 1)],
      samples: [...samplesAt(10, 20, 1), ...samplesAt(20, 20, 1), ...samplesAt(30, 19, 1)],
      targets: TARGETS,
    })
    expect(bands.map(b => [b.from, b.counted, b.passes])).toEqual([[10, true, true], [20, false, null], [30, false, null]])
  })

  it('uses all-platform waiting when ≥20 samples carry it, else BGA-only and marks bgaOnly', () => {
    const bands = capacityBands({
      turns: [...turnsAt(10, 15, 1), ...turnsAt(20, 15, 1)],
      samples: [
        ...samplesAt(10, 20, 2, 7),
        ...samplesAt(20, 19, 2, 7), ...samplesAt(20, 5, 3),
      ],
      targets: TARGETS,
    })
    expect(bands[0]).toMatchObject({ waiting: 7, bgaOnly: false, passes: false })
    expect(bands[1]).toMatchObject({ samples: 24, waiting: 2, bgaOnly: true, passes: true })
  })

  it('fails a band on a slow median alone', () => {
    const [b] = capacityBands({ turns: turnsAt(10, 15, 2.5), samples: samplesAt(10, 20, 1), targets: TARGETS })
    expect(b.passes).toBe(false)
  })
})

describe('suggestLimit', () => {
  it('suggests the top edge of the last passing band before the first failing one', () => {
    const s = suggestLimit([
      band(40, {}),
      band(50, { medianHours: 1.4, waiting: 4 }),
      band(55, { medianHours: 1.6, waiting: 7, passes: false }),
      band(60, {}), // passes again, but it comes after the first failure
    ])
    expect(s.kind).toBe('limit')
    expect(s.games).toBe(54)
    expect(s.reason).toBe('At 50–54 games typically 4 waited on you and you answered in 1.4h; at 55–59, 7 waited.')
  })

  it('a thin failing band does not veto', () => {
    const s = suggestLimit([
      band(40, {}),
      band(45, { counted: false, passes: null, turns: 3, medianHours: 9, waiting: 12 }),
      band(50, {}),
      band(55, { medianHours: 2.6, passes: false }),
    ])
    expect(s).toMatchObject({ kind: 'limit', games: 54 })
    expect(s.reason).toContain('you answered in 2.6h')
  })

  it('all counted bands pass → no-slowdown up to the most games seen in the highest counted band', () => {
    const s = suggestLimit([band(30, {}), band(40, { maxLoad: 42 }), band(50, { counted: false, passes: null, maxLoad: 51 })])
    expect(s.kind).toBe('no-slowdown')
    expect(s.games).toBe(42)
    expect(s.reason).toBe("No slowdown up to 42 games (the most you've run); above that: no data.")
  })

  it('lowest counted band fails → none', () => {
    const s = suggestLimit([
      band(25, { counted: false, passes: null }),
      band(30, { medianHours: 2.6, passes: false }),
      band(35, {}),
    ])
    expect(s).toMatchObject({ kind: 'none', games: null })
    expect(s.reason).toBe('Even at 30–34 games you answered in 2.6h — above your 2h target.')
  })

  it('names the waiting target when that is what failed', () => {
    const s = suggestLimit([band(30, { waiting: 6, passes: false })], { medianHours: 3, waiting: 5 })
    expect(s.reason).toBe('Even at 30–34 games typically 6 waited on you — above your target of 5.')
  })

  it('no counted bands → none', () => {
    expect(suggestLimit([band(30, { counted: false, passes: null })])).toMatchObject({ kind: 'none', games: null })
    expect(suggestLimit([])).toMatchObject({ kind: 'none', games: null })
  })
})
