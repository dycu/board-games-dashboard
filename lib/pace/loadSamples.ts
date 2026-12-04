import { kv } from '@vercel/kv'
import { Game, Platform } from '../types'

// How many games were running on each platform at a moment, recorded from
// dashboard refreshes. Only BGA has a full start/end history; for the other
// platforms these snapshots are the only record of how many games were going.
export interface LoadSample {
  t: number                                // Unix seconds
  counts: Partial<Record<Platform, number>> // platforms that errored are left out
  // How many of those games were waiting on me. Left out of older samples;
  // platforms with none are left out to keep samples small, so {} = none waited
  waiting?: Partial<Record<Platform, number>>
}

const SAMPLES_KEY = 'pace:v1:load-samples'
const THROTTLE_KEY = 'pace:v1:load-sample-lock'
const SAMPLE_EVERY_SECONDS = 10 * 60
const MAX_SAMPLES = 20000 // ~4–5 months at one sample per 10 minutes

// What a refresh fetched, as a sample's numbers. Lobbies still waiting to
// start aren't running games yet, so they count toward neither.
export function sampleCounts(fetched: Partial<Record<Platform, Game[]>>): {
  counts: LoadSample['counts']
  waiting: NonNullable<LoadSample['waiting']>
} {
  const counts: LoadSample['counts'] = {}
  const waiting: NonNullable<LoadSample['waiting']> = {}
  for (const [platform, games] of Object.entries(fetched) as [Platform, Game[]][]) {
    const running = games.filter(g => !g.pending)
    counts[platform] = running.length
    waiting[platform] = running.filter(g => g.myTurn).length
  }
  return { counts, waiting }
}

// Until when this server instance knows the lock is still held because it took
// it itself: asking again before then could only fail, so it is not asked
let ownLockUntil = 0

export async function recordLoadSample(counts: LoadSample['counts'], waiting?: LoadSample['waiting']): Promise<void> {
  if (Object.keys(counts).length === 0) return
  const asked = Date.now() // before the request, so the lock surely outlives this estimate
  if (asked < ownLockUntil) return
  try {
    // NX lock = at most one sample per interval however often the dashboard refreshes
    const acquired = await kv.set(THROTTLE_KEY, 1, { nx: true, ex: SAMPLE_EVERY_SECONDS })
    if (!acquired) return
    ownLockUntil = asked + SAMPLE_EVERY_SECONDS * 1000
    const sample: LoadSample = { t: Math.floor(Date.now() / 1000), counts }
    // Kept even when empty: {} says nothing waited, which an old sample
    // without the field can't say
    if (waiting) sample.waiting = Object.fromEntries(Object.entries(waiting).filter(([, n]) => n))
    await kv.rpush(SAMPLES_KEY, sample)
    await kv.ltrim(SAMPLES_KEY, -MAX_SAMPLES, -1)
  } catch {
    // best-effort: never let logging affect the dashboard
  }
}

export async function getLoadSamples(): Promise<LoadSample[]> {
  return (await kv.lrange<LoadSample>(SAMPLES_KEY, 0, -1)) ?? []
}
