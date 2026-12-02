import { kv } from '@vercel/kv'
import { Duel, Tier, TIERS, withoutGame } from './rating'

// Keys are playedKey() strings ("bga:arknova"). The duel list is append-only
// (undo pops the last one); ratings are always recomputed from it.
const TIERS_KEY = 'ranking:v1:tiers'
const DUELS_KEY = 'ranking:v1:duels'

export interface RankingState {
  tiers: Record<string, Tier>
  duels: Duel[]
}

export function isTier(v: unknown): v is Tier {
  return typeof v === 'string' && (TIERS as string[]).includes(v)
}

export async function getRanking(): Promise<RankingState> {
  const [tiers, duels] = await Promise.all([
    kv.hgetall<Record<string, Tier>>(TIERS_KEY),
    kv.lrange<Duel>(DUELS_KEY, 0, -1),
  ])
  return { tiers: tiers ?? {}, duels: duels ?? [] }
}

export async function setTier(key: string, tier: Tier | null): Promise<void> {
  if (tier === null) await kv.hdel(TIERS_KEY, key)
  else await kv.hset(TIERS_KEY, { [key]: tier })
}

export async function addDuel(duel: Duel): Promise<void> {
  await kv.rpush(DUELS_KEY, duel)
}

// Drops a game's tier and every duel it was in (the duel list is rewritten,
// since a list can't delete from the middle)
export async function resetGame(key: string): Promise<void> {
  await kv.hdel(TIERS_KEY, key)
  const duels = await kv.lrange<Duel>(DUELS_KEY, 0, -1)
  const kept = withoutGame(duels ?? [], key)
  if (kept.length === (duels ?? []).length) return
  await kv.del(DUELS_KEY)
  if (kept.length > 0) await kv.rpush(DUELS_KEY, ...(kept as [Duel, ...Duel[]]))
}

export async function undoDuel(): Promise<void> {
  await kv.rpop(DUELS_KEY)
}
