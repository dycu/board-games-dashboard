import { kv } from '@vercel/kv'
import { Duel, Tier, TIERS, Reaction, RatedGame, rate, reactionOutcome, withoutGame } from './rating'
import type { DismissedMap, Dismissal } from './suggest'
import type { TierChange } from './moves'

// Keys are playedKey() strings ("bga:arknova"). The duel list is append-only
// (undo pops the last one); ratings are always recomputed from it.
const TIERS_KEY = 'ranking:v1:tiers'
const DUELS_KEY = 'ranking:v1:duels'
// game key -> a suggested move that was waved away ("Not now"): the tier it was in
// and how many duels it had, so it only comes back once there is real new evidence
const DISMISSED_KEY = 'ranking:v1:dismissed'
// game key -> its rating (−, +, ++), so the panel can show what was already
// said and rating the game again replaces it rather than adds another
const REACTIONS_KEY = 'ranking:v1:reactions'
// Every change of a game's tier, oldest first, so the history can show them
const TIERLOG_KEY = 'ranking:v1:tierlog'
const TIERLOG_MAX = 300

export interface RankingState {
  tiers: Record<string, Tier>
  duels: Duel[]
  dismissed: DismissedMap
  reactions: Record<string, Reaction>
  tierLog: TierChange[]
}

// Just what was said about each play (−, +, ++): one small read, for lists that only need to know which plays are rated
// The whole ranking is a lot to read (several commands, ~150 KB) and every page load
// asks for what it says about the ranking's needs (the Rank tab's dot). A warm
// server instance keeps the last read for a minute for that; any write made here
// forgets it at once, and a write made on another instance shows up within the
// minute. Only the attention summary uses it: the Rank page and the panels always
// read the live ranking.
const MEMO_MS = 60_000
let memo: { at: number; value: RankingState } | null = null

export async function getRankingMemo(fresh = false): Promise<RankingState> {
  if (!fresh && memo && Date.now() - memo.at < MEMO_MS) return memo.value
  const value = await getRanking()
  memo = { at: Date.now(), value }
  return value
}

export async function getReactions(): Promise<Record<string, Reaction>> {
  return (await kv.hgetall<Record<string, Reaction>>(REACTIONS_KEY)) ?? {}
}

export function isTier(v: unknown): v is Tier {
  return typeof v === 'string' && (TIERS as string[]).includes(v)
}

export async function getRanking(): Promise<RankingState> {
  const [tiers, duels, dismissed, reactions, tierLog] = await Promise.all([
    kv.hgetall<Record<string, Tier>>(TIERS_KEY),
    kv.lrange<Duel>(DUELS_KEY, 0, -1),
    kv.hgetall<DismissedMap>(DISMISSED_KEY),
    kv.hgetall<Record<string, Reaction>>(REACTIONS_KEY),
    kv.lrange<TierChange>(TIERLOG_KEY, 0, -1),
  ])
  return { tiers: tiers ?? {}, duels: duels ?? [], dismissed: dismissed ?? {}, reactions: reactions ?? {}, tierLog: tierLog ?? [] }
}

async function logTierChange(key: string, from: Tier | null, to: Tier | null): Promise<void> {
  if (from === to) return
  const after = await kv.llen(DUELS_KEY)
  await kv.rpush(TIERLOG_KEY, { key, from, to, after, at: Date.now() } satisfies TierChange)
  await kv.ltrim(TIERLOG_KEY, -TIERLOG_MAX, -1)
}

export async function setTier(key: string, tier: Tier | null): Promise<void> {
  memo = null
  const from = (await kv.hget<Tier>(TIERS_KEY, key)) ?? null
  if (tier === null) await kv.hdel(TIERS_KEY, key)
  else await kv.hset(TIERS_KEY, { [key]: tier })
  await logTierChange(key, from, tier)
}

export async function setDismissed(key: string, value: Dismissal | null): Promise<void> {
  memo = null
  if (value === null) await kv.hdel(DISMISSED_KEY, key)
  else await kv.hset(DISMISSED_KEY, { [key]: value })
}

export async function addDuel(duel: Duel): Promise<void> {
  memo = null
  await kv.rpush(DUELS_KEY, duel)
}

// Drops a game's tier and every duel it was in (the duel list is rewritten,
// since a list can't delete from the middle)
export async function resetGame(key: string): Promise<void> {
  memo = null
  const from = (await kv.hget<Tier>(TIERS_KEY, key)) ?? null
  await kv.hdel(TIERS_KEY, key)
  await kv.hdel(DISMISSED_KEY, key)
  const duels = await kv.lrange<Duel>(DUELS_KEY, 0, -1)
  const kept = withoutGame(duels ?? [], key)
  if (kept.length !== (duels ?? []).length) {
    await kv.del(DUELS_KEY)
    if (kept.length > 0) await kv.rpush(DUELS_KEY, ...(kept as [Duel, ...Duel[]]))
  }
  await logTierChange(key, from, null) // after the rewrite, so `after` is the new duel count
}

export async function addDuels(duels: Duel[]): Promise<void> {
  memo = null
  if (duels.length > 0) await kv.rpush(DUELS_KEY, ...(duels as [Duel, ...Duel[]]))
}

// Takes back the last `count` duels (a best-of-4 answer is three)
export async function undoDuels(count = 1): Promise<void> {
  memo = null
  await kv.rpop(DUELS_KEY, count)
}

type BandInfo = { index: number; count: number; size: number }
export interface ReactionResult {
  tier?: Tier
  before?: Pick<RatedGame, 'rank' | 'score' | 'tier'> & { band?: BandInfo }
  after?: Pick<RatedGame, 'rank' | 'score' | 'tier'> & { band?: BandInfo }
  total: number
}

const standing = (g: RatedGame | undefined) => g && { rank: g.rank, score: g.score, tier: g.tier, band: g.band && { index: g.band.index, count: g.band.count, size: g.band.size } }
const allKeys = (tiers: Record<string, Tier>, duels: Duel[], key: string) =>
  [...new Set([...Object.keys(tiers), ...duels.flatMap(d => [d.a, d.b]), key])]

// Saves a game's rating (null takes it back). Rating the same game again, after
// any later play, replaces its earlier duel. Returns where the game stood before and
// after, for the panel to show.
export async function setReaction(ref: string, key: string, reaction: Reaction | null): Promise<ReactionResult> {
  memo = null
  const [duels, tiers] = await Promise.all([
    kv.lrange<Duel>(DUELS_KEY, 0, -1).then(d => d ?? []),
    kv.hgetall<Record<string, Tier>>(TIERS_KEY).then(t => t ?? {}),
  ])
  const base = duels.filter(d => d.ref !== ref)
  const before = standing(rate(allKeys(tiers, duels, key), duels, tiers).find(g => g.key === key))
  const outcome = reaction ? reactionOutcome(key, reaction, base, tiers, ref) : {}
  const nextTiers = outcome.tier ? { ...tiers, [key]: outcome.tier } : tiers
  const next = outcome.duel ? [...base, outcome.duel] : base
  if (outcome.tier) await setTier(key, outcome.tier)
  if (next.length !== duels.length || outcome.duel) {
    await kv.del(DUELS_KEY)
    if (next.length > 0) await kv.rpush(DUELS_KEY, ...(next as [Duel, ...Duel[]]))
  }
  if (reaction) await kv.hset(REACTIONS_KEY, { [ref]: reaction })
  else await kv.hdel(REACTIONS_KEY, ref)
  const ratedAfter = rate(allKeys(nextTiers, next, key), next, nextTiers)
  return { ...(outcome.tier && { tier: outcome.tier }), ...(before && { before }), after: standing(ratedAfter.find(g => g.key === key)), total: ratedAfter.length }
}
