const db: Record<string, unknown> = {}
const hgetall = jest.fn(async (key: string) => db[key] ?? null)
jest.mock('@vercel/kv', () => ({
  kv: {
    get: jest.fn(async (key: string) => db[key] ?? null),
    incr: jest.fn(async (key: string) => { db[key] = ((db[key] as number | undefined) ?? 0) + 1; return db[key] }),
    hgetall: (key: string) => hgetall(key),
    hset: jest.fn(async (key: string, fields: Record<string, unknown>) => { db[key] = { ...((db[key] as object | undefined) ?? {}), ...fields } }),
  },
}))
import { getTables, putTables, PaceTable } from '../store'

const table = (id: string, end: number | null): PaceTable => ({
  id, game: 'thecrew', start: 1000, end, history: 'synced', state: { lastPacketId: 1 } as PaceTable['state'],
})

describe('pace tables store', () => {
  it('reads the whole hash again only after putTables changed it', async () => {
    await putTables([table('1', null)])
    hgetall.mockClear()
    expect(Object.keys(await getTables())).toEqual(['1'])
    expect(Object.keys(await getTables())).toEqual(['1'])
    expect(hgetall).toHaveBeenCalledTimes(1)

    await putTables([table('2', 2000)])
    expect(Object.keys(await getTables()).sort()).toEqual(['1', '2'])
    expect(hgetall).toHaveBeenCalledTimes(2)
  })

  it('fresh reads always go to the database (the sync edits what it reads)', async () => {
    hgetall.mockClear()
    await getTables({ fresh: true })
    await getTables({ fresh: true })
    expect(hgetall).toHaveBeenCalledTimes(2)
  })
})
