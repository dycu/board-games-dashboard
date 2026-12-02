import { kv } from '@vercel/kv'
import { Tournament } from '../types'

// BGA only lists a tournament while it's open for registration (or, via an
// active table, while one of my matches is open) — once it ends it vanishes
// from every call. So each id ever seen is remembered here, and a tournament
// found finished is stored whole so it's only fetched from BGA once.
// Best-effort like the rest of the KV helpers: a KV failure just means this
// run can't remember or recall.
const IDS_KEY = 'tournaments:v1:bga:ids'
const FINISHED_KEY = 'tournaments:v1:bga:finished'

export async function rememberTournamentIds(ids: number[]): Promise<void> {
  if (ids.length === 0) return
  try { await kv.sadd(IDS_KEY, ...(ids as [number, ...number[]])) } catch { /* best-effort */ }
}

export async function getRememberedTournamentIds(): Promise<number[]> {
  try {
    const ids = await kv.smembers(IDS_KEY)
    return (ids ?? []).map(Number).filter(n => Number.isFinite(n) && n > 0)
  } catch {
    return []
  }
}

export async function putFinishedTournament(t: Tournament): Promise<void> {
  try { await kv.hset(FINISHED_KEY, { [t.id]: t }) } catch { /* best-effort */ }
}

export async function getFinishedTournaments(): Promise<Record<string, Tournament>> {
  try { return (await kv.hgetall<Record<string, Tournament>>(FINISHED_KEY)) ?? {} } catch { return {} }
}
