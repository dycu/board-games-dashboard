import { Duel, Tier, rate } from './rating'

// What the latest answers did to the ranking: for each answer, which games it
// involved and how far each moved. The log holds no answer boundaries or times,
// so answers are read back from it: a nudge after a play is one, a tie is one,
// and a run of duels with the same winner (a best-of-4 pick is up to three)
// is one. Positions are recomputed from the log as it stood before and after
// each answer, with today's tiers — a tier change is not in the log, so it
// is not shown as a move.
export interface MovedGame {
  key: string
  rankBefore: number | null // null = not ranked yet before this answer
  rankAfter: number
  scoreBefore: number | null
  scoreAfter: number
  rankChange: number // places gained (positive = up); 0 when new
  scoreChange: number // after − before; 0 when new
}

export interface MoveEvent {
  kind: 'duel' | 'tie' | 'nudge'
  winner?: string // duel: the pick; nudge: the nudged game
  others: string[] // duel: who it beat; tie: the other game; nudge: the neighbour it was set against
  games: MovedGame[] // every involved game, moved or not
}

export const GROUP_RUN = 3

interface Span { start: number; end: number }

function spans(duels: Duel[]): Span[] {
  const out: Span[] = []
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

export function recentMoves(keys: string[], duels: Duel[], tiers: Record<string, Tier>, limit = 8): MoveEvent[] {
  const recent = spans(duels).slice(-limit)
  if (recent.length === 0) return []
  const at = new Map<number, Map<string, { rank: number; score: number }>>()
  const state = (n: number) => {
    let s = at.get(n)
    if (!s) {
      s = new Map(rate(keys, duels.slice(0, n), tiers).map(r => [r.key, { rank: r.rank, score: r.score }]))
      at.set(n, s)
    }
    return s
  }
  const events: MoveEvent[] = []
  for (const { start, end } of recent) {
    const group = duels.slice(start, end)
    const first = group[0]
    let event: Omit<MoveEvent, 'games'>
    if (first.ref) event = { kind: 'nudge', winner: first.a, others: [first.b] }
    else if (first.winner === null) event = { kind: 'tie', others: [first.b], winner: first.a }
    else event = { kind: 'duel', winner: first.winner, others: group.map(d => (d.winner === d.a ? d.b : d.a)) }
    const involved = [...new Set([event.winner!, ...event.others])]
    const before = state(start), after = state(end)
    const games: MovedGame[] = []
    for (const key of involved) {
      const a = after.get(key)
      if (!a) continue
      const b = before.get(key)
      games.push({
        key,
        rankBefore: b?.rank ?? null,
        rankAfter: a.rank,
        scoreBefore: b?.score ?? null,
        scoreAfter: a.score,
        rankChange: b ? b.rank - a.rank : 0,
        scoreChange: b ? Math.round((a.score - b.score) * 10) / 10 : 0,
      })
    }
    events.push({ ...event, games })
  }
  return events.reverse() // newest first
}
