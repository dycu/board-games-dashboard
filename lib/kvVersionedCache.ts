import { kv } from '@vercel/kv'

// A big key read whole on many requests (Pace's tables hash, BGA's history rows)
// costs the database's monthly bandwidth every time, though it changes only when
// a sync writes it. So the one function that writes such a key also bumps a tiny
// version counter next to it, and a read first asks for that counter (a few bytes):
// the same version as this server instance last loaded means the data is unchanged,
// and the instance's own copy is used instead of reading the whole key again.
//
// The data is always what the database holds: the writer stores the data first and
// bumps the version after, and a reader takes the version before the data, so a copy
// can only ever be tagged with an older version than its data (and is then reloaded),
// never a newer one. A copy is also dropped after MAX_AGE_MS whatever the counter
// says (a writer from an older deployment does not bump it).
export const MAX_AGE_MS = 10 * 60_000

export interface VersionedCache<T> {
  read(now?: number): Promise<T>
  // call after the data was written: the next read anywhere loads it again
  written(): Promise<void>
}

// undefined: the counter could not be read, so nothing is remembered
async function readVersion(key: string): Promise<number | null | undefined> {
  try {
    const v = await kv.get<number>(key)
    return v === null || typeof v === 'number' ? v : undefined
  } catch {
    return undefined
  }
}

export function versionedCache<T>(versionKey: string, load: () => Promise<T>): VersionedCache<T> {
  let memo: { value: T; version: number | null; loadedAt: number } | null = null
  // callers may change what they get (Pace's sync edits tables in place), so each
  // gets its own copy; the data came out of the database as JSON, so JSON copies it whole
  const copy = (v: T): T => JSON.parse(JSON.stringify(v))
  return {
    async read(now = Date.now()) {
      const version = await readVersion(versionKey)
      if (memo && version !== undefined && version === memo.version && now - memo.loadedAt < MAX_AGE_MS) return copy(memo.value)
      const value = await load()
      memo = version === undefined ? null : { value, version, loadedAt: now }
      return copy(value)
    },
    async written() {
      memo = null
      try { await kv.incr(versionKey) } catch { /* the copies still expire after MAX_AGE_MS */ }
    },
  }
}
