import { kv } from '@vercel/kv'
import { getMeta, getTables, getAllTurns } from '@/lib/pace/store'
import { computePaceStats, capacityInputs } from '@/lib/pace/stats'
import { capacityBands, suggestLimit } from '@/lib/pace/capacity'
import { getPrefs } from '@/lib/prefs'
import { getLoadSamples } from '@/lib/pace/loadSamples'
import { listActiveGameEtas } from '@/lib/pace/progress'
import { getRallyGames } from '@/lib/rallyPace/store'
import { getEighteenxxPaceGames } from '@/lib/eighteenxxPace/store'
import { listActiveEighteenxxGameEtas } from '@/lib/eighteenxxPace/progress'
import { listActiveHansaGameEtas } from '@/lib/connectors/hansa'
import { getTracked, getSamples } from '@/lib/firstSeenPace/store'
import { listTrackedFirstSeenGameEtas } from '@/lib/firstSeenPace/progress'
import { Platform, DEFAULT_CAPACITY_TARGETS } from '@/lib/types'

// Platforms with no start-time or turn-count signal of their own at all —
// tracked by timing games ourselves instead (lib/firstSeenPace). Weaker
// than every other tracker here (see that module's own comments), which is
// why the UI calls these out separately rather than presenting them with
// the same confidence as a real site-reported number.
const FIRST_SEEN_PLATFORMS: Platform[] = ['obg', 'yucata', 'boardgamers', 'choochoo']

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

// Same cache the BGA connector fills when resolving slugs to display names
const NAME_CACHE_PREFIX = 'bga-game-name:v1:'
const DAY_SECONDS = 86400

// ?from=&to= (Unix seconds): only my BGA pace over that period, for History's summaries
export async function GET(request?: Request) {
  try {
    const params = request ? new URL(request.url).searchParams : null
    const from = Number(params?.get('from'))
    const to = Number(params?.get('to'))
    const periodOnly = from > 0 && to > from

    // A period's summary (`recent`) uses neither the all-platforms load samples
    // (~0.5 MB) nor any turn outside the period, so it reads neither
    const [meta, tableMap, samples] = await Promise.all([getMeta(), getTables(), periodOnly ? [] : getLoadSamples()])
    const tables = Object.values(tableMap)
    // A turn ends while its table runs, so only tables running at some time in the
    // period can have one there (a day's margin either side for clock differences)
    const withTurns = periodOnly
      ? tables.filter(t => t.start <= to + DAY_SECONDS && (t.end === null || t.end >= from - DAY_SECONDS))
      : tables
    const turns = await getAllTurns(withTurns.map(t => t.id))

    if (periodOnly) {
      const { recent } = computePaceStats(tables, turns, to, (to - from) / 86400, samples)
      return Response.json({ recent, trackingStartedAt: meta.trackingStartedAt })
    }

    const now = Math.floor(Date.now() / 1000)
    const stats = computePaceStats(tables, turns, now, 30, samples)

    // The suggested game limit, judged by the targets I set (or the defaults)
    const prefs = await getPrefs()
    const targets = prefs.capacityTargets ?? DEFAULT_CAPACITY_TARGETS
    const bands = capacityBands({ ...capacityInputs(tables, turns, now, samples), targets })
    const capacity = { bands, suggestion: suggestLimit(bands, targets), targets, maxGames: prefs.maxGames ?? null }

    // How much history each platform's tracker actually has to work with —
    // a quick way to tell "no bar because no data yet" apart from "something's
    // wrong", without reaching for a one-off debug route each time. Also
    // doubles as the source for each platform's own active-game ETAs below.
    const [rallyGames, eighteenxxGames, hansaEtas, firstSeen] = await Promise.all([
      getRallyGames().catch(() => ({})),
      getEighteenxxPaceGames().catch(() => ({})),
      listActiveHansaGameEtas(process.env.HANSA_USER_ID ?? '').catch(() => []),
      Promise.all(FIRST_SEEN_PLATFORMS.map(async platform => ({
        platform,
        etas: await listTrackedFirstSeenGameEtas(platform),
        tracked: await getTracked(platform).catch(() => ({})),
        samples: await getSamples(platform).catch(() => ({})),
      }))),
    ])
    const rally = Object.values(rallyGames)
    const eighteenxx = Object.values(eighteenxxGames)

    // Combined across every platform with an ETA-capable tracker. Rally has
    // no accessible game-start timestamp (lib/rallyPace/progress.ts), so it
    // can't project a finish time and stays out of this chart. Each table id
    // is only unique within its own platform's tracker, so it's prefixed
    // here the same way Game.id/FinishedGame.id already are elsewhere — the
    // firstSeenPace entries are the one exception, already carrying the full
    // "platform:id" form since that's how Game.id (what they're tracked by)
    // looks to begin with.
    const activeEtas = [
      ...listActiveGameEtas(tableMap).map(g => ({ ...g, id: `bga:${g.id}`, platform: 'bga' as const })),
      ...listActiveEighteenxxGameEtas(eighteenxxGames).map(g => ({ ...g, id: `eighteenxx:${g.id}`, platform: 'eighteenxx' as const })),
      ...hansaEtas.map(g => ({ ...g, id: `hansa:${g.id}`, platform: 'hansa' as const })),
      ...firstSeen.flatMap(({ platform, etas }) => etas.map(g => ({ ...g, platform, selfTimed: true as const }))),
    ].sort((a, b) => (a.etaSeconds ?? Infinity) - (b.etaSeconds ?? Infinity))

    // Only BGA's `game` is a slug needing this cache — 18xx/Hansa entries are
    // already a display title, so they're left out rather than queried for nothing
    const slugs = [...new Set([...stats.waiting.map(w => w.game), ...activeEtas.filter(g => g.platform === 'bga').map(g => g.game)])]
    const names: Record<string, string> = {}
    if (slugs.length > 0) {
      const cached = await kv.mget<({ name: string | null } | null)[]>(...slugs.map(s => NAME_CACHE_PREFIX + s)).catch(() => [])
      slugs.forEach((s, i) => { names[s] = cached[i]?.name ?? s })
    }

    const health = {
      bga: { tracked: tables.length, finishedWithSample: tables.filter(t => t.end !== null && (t.totalTurnState?.count ?? 0) > 0).length },
      rally: { tracked: rally.length, finishedWithSample: rally.filter(g => g.end !== null && (g.turn ?? 0) > 0).length },
      eighteenxx: { tracked: eighteenxx.length, finishedWithSample: eighteenxx.filter(g => g.end !== null && (g.actionCount ?? 0) > 0).length },
      hansa: null, // no stored tracker — the median is recomputed live from the public API on every request
      // "Tracked" here means currently-active + every duration sample ever
      // collected (there's no per-game record once a game becomes a sample,
      // just the rolling duration list — see lib/firstSeenPace/store.ts)
      ...Object.fromEntries(firstSeen.map(({ platform, tracked, samples }) => {
        const finishedWithSample = Object.values(samples).reduce((n, arr) => n + arr.length, 0)
        return [platform, { tracked: Object.keys(tracked).length + finishedWithSample, finishedWithSample }]
      })),
    }

    return Response.json({
      stats,
      names,
      activeEtas,
      health,
      capacity,
      sync: {
        lastSyncAt: meta.lastSyncAt,
        trackingStartedAt: meta.trackingStartedAt,
        indexComplete: meta.indexComplete,
        tables: tables.length,
        pendingHistory: tables.filter(t => t.history === 'pending').length,
      },
    })
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
