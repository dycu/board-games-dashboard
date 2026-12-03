import { Band, Duel, Tier, rate } from './rating'
import { RankRange, rankRanges, withinNoise } from './noise'

// What the latest answers did to the ranking: for each answer or tier change,
// which games it involved and how far each moved. The log holds no answer
// boundaries or times, so answers are read back from it: a nudge after a play
// is one, a tie is one, and a run of duels with the same winner (a best-of-4
// pick is up to three) is one. A tier change comes from the tier log, which
// says between which duels it happened. Positions are recomputed from the
// duels (and the tiers) as they stood before and after each step, so an undo
// changes the list too.

// A change of a game's tier. `after` = how many duels the log held at the time
export interface TierChange { key: string; from: Tier | null; to: Tier | null; after: number; at: number }

export interface MovedGame {
  key: string
  tier?: Tier // its tier right after this step
  rankBefore: number | null // null = not ranked yet before this step
  rankAfter: number
  scoreBefore: number | null
  scoreAfter: number
  rankChange: number // places gained (positive = up); 0 when new
  scoreChange: number // after − before; 0 when new
  range?: RankRange // the places of its band after this step
  bandBefore: number | null // its band in its tier (1 = best); null if it had none, or was in another tier
  bandAfter: number | null
  bandCount: number | null // bands in its tier after this step
  noise: boolean // the move stays inside that range: not a real change
}

export interface MoveEvent {
  kind: 'duel' | 'tie' | 'nudge' | 'tier'
  winner?: string // duel: the pick; nudge / tier: the game; tie: one of the two
  others: string[] // duel: who it beat; tie: the other game; nudge: the neighbour it was set against
  tierChange?: { from: Tier | null; to: Tier | null } // kind 'tier'
  at?: number // kind 'tier': when (ms)
  games: MovedGame[] // every involved game, moved or not
}

export const GROUP_RUN = 3

type Item = { kind: 'duels'; start: number; end: number } | { kind: 'tier'; change: TierChange }

function spans(duels: Duel[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []
  for (let i = 0; i < duels.length; i++) {
    const d = duels[i]
    const prev = out[out.length - 1]
    const last = prev && duels[prev.end - 1]
    const joins = prev && !d.ref && !last.ref && d.winner !== null && d.winner === last.winner && prev.end - prev.start < GROUP_RUN
    if (joins) prev.end = i + 1
    else out.push({ start: i, end: i + 1 })
  }
  return out
}

// Duel runs and tier changes in the order they happened. A tier change sits
// before the first duel run that starts at or after its `after`; when duels
// were undone since, it goes to the end.
function timeline(duels: Duel[], tierLog: TierChange[]): Item[] {
  const items: Item[] = []
  let t = 0
  for (const s of spans(duels)) {
    while (t < tierLog.length && Math.min(tierLog[t].after, duels.length) <= s.start) items.push({ kind: 'tier', change: tierLog[t++] })
    items.push({ kind: 'duels', ...s })
  }
  while (t < tierLog.length) items.push({ kind: 'tier', change: tierLog[t++] })
  return items
}

export function recentMoves(keys: string[], duels: Duel[], tiers: Record<string, Tier>, limit = 8, fullTierLog: TierChange[] = []): MoveEvent[] {
  // A change to a game that is not on the list (e.g. an old entry being cleaned up) has nothing to show
  const onList = new Set(keys)
  const tierLog = fullTierLog.filter(c => onList.has(c.key))
  const items = timeline(duels, tierLog)
  if (items.length === 0) return []

  // Tiers before the first logged change: today's, with the log taken back
  const snapshots: Record<string, Tier>[] = []
  const initial = { ...tiers }
  for (let i = tierLog.length - 1; i >= 0; i--) {
    const c = tierLog[i]
    if (initial[c.key] !== c.to) continue // the log and the tiers disagree: leave it
    if (c.from === null) delete initial[c.key]
    else initial[c.key] = c.from
  }
  snapshots.push(initial)
  for (const c of tierLog) {
    const next = { ...snapshots[snapshots.length - 1] }
    if (c.to === null) delete next[c.key]
    else next[c.key] = c.to
    snapshots.push(next)
  }

  const cache = new Map<string, Map<string, { rank: number; score: number; range?: RankRange; band?: Band }>>()
  const state = (n: number, v: number) => {
    const id = `${n}:${v}`
    let s = cache.get(id)
    if (!s) {
      const rated = rate(keys, duels.slice(0, n), snapshots[v])
      const ranges = rankRanges(rated)
      s = new Map(rated.map(r => [r.key, { rank: r.rank, score: r.score, range: ranges.get(r.key), band: r.band }]))
      cache.set(id, s)
    }
    return s
  }

  const events: MoveEvent[] = []
  let n = 0, v = 0
  const firstShown = Math.max(0, items.length - limit)
  items.forEach((item, idx) => {
    const n0 = n, v0 = v
    if (item.kind === 'duels') n = item.end
    else v++
    if (idx < firstShown) return

    let event: Omit<MoveEvent, 'games'>
    if (item.kind === 'tier') {
      event = { kind: 'tier', winner: item.change.key, others: [], tierChange: { from: item.change.from, to: item.change.to }, at: item.change.at }
    } else {
      const group = duels.slice(item.start, item.end)
      const first = group[0]
      if (first.ref) event = { kind: 'nudge', winner: first.a, others: [first.b] }
      else if (first.winner === null) event = { kind: 'tie', others: [first.b], winner: first.a }
      else event = { kind: 'duel', winner: first.winner, others: group.map(d => (d.winner === d.a ? d.b : d.a)) }
    }
    const involved = [...new Set([event.winner!, ...event.others])]
    const before = state(n0, v0), after = state(n, v)
    const games: MovedGame[] = []
    for (const key of involved) {
      const a = after.get(key)
      if (!a) continue
      const b = before.get(key)
      games.push({
        key,
        ...(snapshots[v][key] && { tier: snapshots[v][key] }),
        rankBefore: b?.rank ?? null,
        rankAfter: a.rank,
        scoreBefore: b?.score ?? null,
        scoreAfter: a.score,
        rankChange: b ? b.rank - a.rank : 0,
        scoreChange: b ? Math.round((a.score - b.score) * 10) / 10 : 0,
        ...(a.range && { range: a.range }),
        bandBefore: b?.band && snapshots[v0][key] === snapshots[v][key] ? b.band.index : null,
        bandAfter: a.band?.index ?? null,
        bandCount: a.band?.count ?? null,
        // a change of tier is a real move whatever the places say
        noise: item.kind === 'duels' && withinNoise(b?.rank ?? null, a.rank, a.range),
      })
    }
    events.push({ ...event, games })
  })
  return events.reverse() // newest first
}
