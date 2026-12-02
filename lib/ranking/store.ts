import { kv } from '@vercel/kv'
import { Duel, Tier, TIERS, withoutGame } from './rating'
import type { DismissedMap, Dismissal } from './suggest'

// Keys are playedKey() strings ("bga:arknova"). The duel list is append-only
// (undo pops the last one); ratings are always recomputed from it.
const TIERS_KEY = 'ranking:v1:tiers'
const DUELS_KEY = 'ranking:v1:duels'
// game key -> the tier it was last reviewed in during a "split this tier" pass,
// so a pass can be stopped and resumed without showing the same games again
const REVIEWED_KEY = 'ranking:v1:reviewed'
// game key -> a suggested move that was waved away ("Not now"): the tier it was in
// and how many duels it had, so it only comes back once there is real new evidence
const DISMISSED_KEY = 'ranking:v1:dismissed'

export interface RankingState {
  tiers: Record<string, Tier>
  duels: Duel[]
  reviewed: Record<string, Tier>
  dismissed: DismissedMap
}

export function isTier(v: unknown): v is Tier {
  return typeof v === 'string' && (TIERS as string[]).includes(v)
}

export async function getRanking(): Promise<RankingState> {
  const [tiers, duels, reviewed, dismissed] = await Promise.all([
    kv.hgetall<Record<string, Tier>>(TIERS_KEY),
    kv.lrange<Duel>(DUELS_KEY, 0, -1),
    kv.hgetall<Record<string, Tier>>(REVIEWED_KEY),
    kv.hgetall<DismissedMap>(DISMISSED_KEY),
  ])
  return { tiers: tiers ?? {}, duels: duels ?? [], reviewed: reviewed ?? {}, dismissed: dismissed ?? {} }
}

export async function setTier(key: string, tier: Tier | null): Promise<void> {
  if (tier === null) await kv.hdel(TIERS_KEY, key)
  else await kv.hset(TIERS_KEY, { [key]: tier })
}

export async function setReviewed(key: string, tier: Tier | null): Promise<void> {
  if (tier === null) await kv.hdel(REVIEWED_KEY, key)
  else await kv.hset(REVIEWED_KEY, { [key]: tier })
}

export async function setDismissed(key: string, value: Dismissal | null): Promise<void> {
  if (value === null) await kv.hdel(DISMISSED_KEY, key)
  else await kv.hset(DISMISSED_KEY, { [key]: value })
}

export async function addDuel(duel: Duel): Promise<void> {
  await kv.rpush(DUELS_KEY, duel)
}

// Drops a game's tier and every duel it was in (the duel list is rewritten,
// since a list can't delete from the middle)
export async function resetGame(key: string): Promise<void> {
  await kv.hdel(TIERS_KEY, key)
  await kv.hdel(REVIEWED_KEY, key)
  await kv.hdel(DISMISSED_KEY, key)
  const duels = await kv.lrange<Duel>(DUELS_KEY, 0, -1)
  const kept = withoutGame(duels ?? [], key)
  if (kept.length === (duels ?? []).length) return
  await kv.del(DUELS_KEY)
  if (kept.length > 0) await kv.rpush(DUELS_KEY, ...(kept as [Duel, ...Duel[]]))
}

export async function addDuels(duels: Duel[]): Promise<void> {
  if (duels.length > 0) await kv.rpush(DUELS_KEY, ...(duels as [Duel, ...Duel[]]))
}

// Takes back the last `count` duels (a best-of-4 answer is three)
export async function undoDuels(count = 1): Promise<void> {
  await kv.rpop(DUELS_KEY, count)
}
