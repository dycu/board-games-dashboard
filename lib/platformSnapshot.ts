import { kv } from '@vercel/kv'
import type { Platform } from './types'

// The server's copy of something fetched live from every platform (finished
// games, active games), kept per platform so every device sees the same data
// and a platform that failed one round keeps what it had. A live fetch of every
// platform takes up to ~18 s, too slow for places that only need the data
// (popups, counts); they read this instead.
//
// The database has a monthly budget of commands and bandwidth, so saving is
// frugal: all the platforms of one fetch go in with one read of their digests and
// at most one write, and a platform whose data did not change is not written again
// (only refreshed after REFRESH_AFTER_MS, so "last fetched" stays roughly right).
// A warm server instance also remembers what it saved last, and then does not
// even read the digests: refreshing every minute costs the database nothing while
// nothing changes.
interface Stored<T> { items: T[]; at: string }

const DIGEST = '#digest'
export const REFRESH_AFTER_MS = 30 * 60_000
// Reading it takes the whole snapshot out of the database, and many requests ask
// (every dashboard visit, hover card, popup). A warm server instance keeps the
// last read for this long instead, so the database is read at most once per
// instance per MEMO_MS however many requests come.
export const MEMO_MS = 5 * 60_000

// What changed in one platform's data on a save: what the database held before
// (null when it held nothing for it yet) and what is saved now
export interface SnapshotChange<T> { platform: Platform; previous: T[] | null; previousAt: string | null; next: T[]; at: string }

export interface PlatformSnapshot<T> {
  // onChange runs only for platforms whose data changed, and only then is the
  // previous data read (one extra read of just those platforms)
  saveMany(byPlatform: Partial<Record<Platform, T[]>>, now?: number, onChange?: (changes: SnapshotChange<T>[]) => Promise<void>): Promise<void>
  get(): Promise<{ items: T[]; fetchedAt: string | null }>
}

// FNV-1a: a cheap fingerprint, enough to tell "the same data again" from a change
function fingerprint(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0).toString(36) + ':' + s.length
}

export function platformSnapshot<T>(key: string): PlatformSnapshot<T> {
  let memo: { at: number; value: { items: T[]; fetchedAt: string | null } } | null = null
  const lastSaved = new Map<string, { print: string; at: number }>() // this instance's own record of what the database holds
  return {
    async saveMany(byPlatform, now = Date.now(), onChange) {
      const prints = new Map<Platform, string>()
      for (const p of Object.keys(byPlatform) as Platform[]) prints.set(p, fingerprint(JSON.stringify(byPlatform[p] ?? [])))
      // what this instance itself saved a moment ago needs no look at the database
      const unsure = [...prints.keys()].filter(p => {
        const known = lastSaved.get(p)
        return !(known && known.print === prints.get(p) && now - known.at < REFRESH_AFTER_MS)
      })
      if (unsure.length === 0) return
      const stored = (await kv.hmget<Record<string, string>>(key, ...unsure.map(p => p + DIGEST))) ?? {}
      const fields: Record<string, unknown> = {}
      const changed: Platform[] = []
      for (const p of unsure) {
        const print = prints.get(p)!
        const [oldPrint, oldAt] = String(stored[p + DIGEST] ?? '').split('|')
        if (oldPrint === print && now - Number(oldAt) < REFRESH_AFTER_MS) { lastSaved.set(p, { print, at: Number(oldAt) }); continue }
        fields[p] = { items: byPlatform[p] ?? [], at: new Date(now).toISOString() } satisfies Stored<T>
        fields[p + DIGEST] = `${print}|${now}`
        lastSaved.set(p, { print, at: now })
        // a refresh of unchanged data (REFRESH_AFTER_MS) is not a change
        if (oldPrint !== print) changed.push(p)
      }
      if (Object.keys(fields).length > 0) {
        const before = onChange && changed.length > 0
          ? (await kv.hmget<Record<string, Stored<T>>>(key, ...changed)) ?? {}
          : {}
        await kv.hset(key, fields)
        memo = null
        if (onChange && changed.length > 0) {
          await onChange(changed.map(p => ({
            platform: p,
            previous: before[p]?.items ?? null,
            previousAt: before[p]?.at ?? null,
            next: byPlatform[p] ?? [],
            at: new Date(now).toISOString(),
          })))
        }
      }
    },
    async get() {
      if (memo && Date.now() - memo.at < MEMO_MS) return memo.value
      const all = (await kv.hgetall<Record<string, Stored<T> | string>>(key)) ?? {}
      const parts = Object.entries(all).filter(([k]) => !k.endsWith(DIGEST)).map(([, v]) => v as Stored<T>)
      const value = { items: parts.flatMap(p => p.items), fetchedAt: parts.map(p => p.at).sort().pop() ?? null }
      memo = { at: Date.now(), value }
      return value
    },
  }
}
