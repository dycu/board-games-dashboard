import { kv } from '@vercel/kv'

// The small things that decide what a device asks or shows, kept on the server so
// every device agrees: which finished games were already rated or dismissed in
// the after-game panel, whether that panel is switched off, and the day a
// wildcard suggestion was dismissed. One hash: a field per handled game id
// (when it was handled), and '#off', '#wildcard' for the two settings.
const KEY = 'nudges:v1'
const OFF = '#off'
const WILDCARD = '#wildcard'
export const HANDLED_KEEP = 300
const PRUNE_ABOVE = HANDLED_KEEP * 2

export interface NudgeState {
  handled: string[] // oldest first
  off: boolean | null // null = never set on any device
  wildcardDismissed: string | null // 'YYYY-MM-DD'
}

export async function getNudgeState(): Promise<NudgeState> {
  const all = (await kv.hgetall<Record<string, string | number>>(KEY)) ?? {}
  const handledEntries = Object.entries(all).filter(([k]) => !k.startsWith('#')).sort((a, b) => Number(a[1]) - Number(b[1]))
  // the hash only grows, so now and then the oldest are dropped
  if (handledEntries.length > PRUNE_ABOVE) {
    const drop = handledEntries.slice(0, handledEntries.length - HANDLED_KEEP).map(([k]) => k)
    await kv.hdel(KEY, ...drop)
    handledEntries.splice(0, drop.length)
  }
  return {
    handled: handledEntries.map(([k]) => k),
    off: OFF in all ? Number(all[OFF]) === 1 : null,
    wildcardDismissed: typeof all[WILDCARD] === 'string' ? (all[WILDCARD] as string) : null,
  }
}

export async function markHandled(ids: string[], now = Date.now()): Promise<void> {
  if (ids.length === 0) return
  await kv.hset(KEY, Object.fromEntries(ids.map((id, i) => [id, now + i])))
}

export async function setOff(off: boolean): Promise<void> {
  await kv.hset(KEY, { [OFF]: off ? 1 : 0 })
}

export async function setWildcardDismissed(day: string): Promise<void> {
  await kv.hset(KEY, { [WILDCARD]: day })
}
