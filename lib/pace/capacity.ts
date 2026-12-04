import { quantile } from './stats'
import { DEFAULT_CAPACITY_TARGETS } from '../types'

// Load (total games across platforms) grouped five at a time, e.g. 45–49
const BAND_WIDTH = 5
// Below these a band is too thin to judge: it neither passes nor vetoes
const MIN_TURNS = 15
const MIN_SAMPLES = 20

export interface CapacityBand {
  from: number
  to: number
  maxLoad: number          // the most games actually seen in this band
  turns: number
  medianHours: number | null
  p90Hours: number | null
  samples: number
  waiting: number | null   // median games waiting on me
  bgaOnly: boolean         // waiting counts only BGA games
  counted: boolean
  passes: boolean | null   // null when not counted
}

export interface CapacitySuggestion {
  kind: 'limit' | 'no-slowdown' | 'none'
  games: number | null
  reason: string
}

type Targets = { medianHours: number; waiting: number }

const hours = (sec: number) => sec / 3600
const round1 = (x: number) => Math.round(x * 10) / 10
const median = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5)
const bandStart = (load: number) => Math.floor(load / BAND_WIDTH) * BAND_WIDTH

export function capacityBands(input: {
  turns: { load: number; resp: number }[]
  samples: { load: number; waitingAll: number | null; waitingBga: number }[]
  targets: Targets
}): CapacityBand[] {
  const { turns, samples, targets } = input
  const starts = new Set([...turns, ...samples].map(x => bandStart(x.load)))
  return [...starts].sort((a, b) => a - b).map(from => {
    const turnsInBand = turns.filter(t => bandStart(t.load) === from)
    const resp = turnsInBand.map(t => hours(t.resp)).sort((a, b) => a - b)
    const inBand = samples.filter(s => bandStart(s.load) === from)
    const all = inBand.flatMap(s => s.waitingAll === null ? [] : [s.waitingAll])
    // Other platforms' waiting counts only started being recorded recently;
    // until a band has enough of them, BGA alone is the better-sampled view.
    const bgaOnly = all.length < MIN_SAMPLES
    const waitingValues = bgaOnly ? inBand.map(s => s.waitingBga) : all
    const medianHours = resp.length ? quantile(resp, 0.5) : null
    const waiting = waitingValues.length ? median(waitingValues) : null
    const counted = resp.length >= MIN_TURNS && inBand.length >= MIN_SAMPLES
    return {
      from,
      to: from + BAND_WIDTH - 1,
      // Not Math.max(...spread): a band can hold thousands of samples
      maxLoad: [...turnsInBand, ...inBand].reduce((max, x) => Math.max(max, x.load), from),
      turns: resp.length,
      medianHours,
      p90Hours: resp.length ? quantile(resp, 0.9) : null,
      samples: inBand.length,
      waiting,
      bgaOnly,
      counted,
      passes: counted ? medianHours! <= targets.medianHours && waiting! <= targets.waiting : null,
    }
  })
}

const range = (b: CapacityBand) => `${b.from}–${b.to}`

// Targets are optional so callers holding only bands still get a suggestion;
// they are used to say which target a failing band missed.
export function suggestLimit(bands: CapacityBand[], targets: Targets = DEFAULT_CAPACITY_TARGETS): CapacitySuggestion {
  const counted = bands.filter(b => b.counted)
  if (counted.length === 0) {
    return { kind: 'none', games: null, reason: 'Not enough history at any load yet to suggest a limit.' }
  }
  const failIdx = counted.findIndex(b => !b.passes)
  if (failIdx === -1) {
    // The most games actually run, not the band's edge: a 45–49 band reached
    // only at 46 says nothing about 49
    const top = counted[counted.length - 1].maxLoad
    return { kind: 'no-slowdown', games: top, reason: `No slowdown up to ${top} games (the most you've run); above that: no data.` }
  }
  const fail = counted[failIdx]
  // Bands judged against other targets than these: name both numbers
  const neither = fail.medianHours! <= targets.medianHours && fail.waiting! <= targets.waiting
  const slow = neither || fail.medianHours! > targets.medianHours
  const busy = neither || fail.waiting! > targets.waiting
  if (failIdx === 0) {
    const what = [busy && `typically ${round1(fail.waiting!)} waited on you`, slow && `you answered in ${round1(fail.medianHours!)}h`]
      .filter(Boolean).join(' and ')
    const target = slow && busy
      ? `your targets of ${targets.waiting} and ${targets.medianHours}h`
      : slow ? `your ${targets.medianHours}h target` : `your target of ${targets.waiting}`
    return { kind: 'none', games: null, reason: `Even at ${range(fail)} games ${what} — above ${target}.` }
  }
  const pass = counted[failIdx - 1]
  const failWhat = [busy && `${round1(fail.waiting!)} waited`, slow && `you answered in ${round1(fail.medianHours!)}h`]
    .filter(Boolean).join(' and ')
  return {
    kind: 'limit',
    games: pass.to,
    reason: `At ${range(pass)} games typically ${round1(pass.waiting!)} waited on you and you answered in ${round1(pass.medianHours!)}h; at ${range(fail)}, ${failWhat}.`,
  }
}
