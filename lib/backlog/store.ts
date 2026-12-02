import { kv } from '@vercel/kv'
import { BacklogItem, mergeChoochooItems } from './list'
import { CHOOCHOO_GAME } from '../connectors/utils'

const KEY = 'backlog:v1'

export async function getBacklog(): Promise<BacklogItem[]> {
  return mergeChoochooItems((await kv.get<BacklogItem[]>(KEY)) ?? [], CHOOCHOO_GAME)
}

export async function updateBacklog(fn: (list: BacklogItem[]) => BacklogItem[]): Promise<BacklogItem[]> {
  const next = fn(await getBacklog())
  await kv.set(KEY, next)
  return next
}
