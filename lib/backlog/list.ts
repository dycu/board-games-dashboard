import { Platform } from '../types'

export type BacklogList = 'play' | 'learn' | 'solo' | 'favorite' | 'gm'

export const BACKLOG_LISTS: BacklogList[] = ['play', 'learn', 'solo', 'favorite', 'gm']

export const LIST_LABELS: Record<BacklogList, string> = { play: 'Next to play', learn: 'Next to learn', solo: 'Solo', favorite: 'Favorite', gm: 'GM' }
export const SHORT_LIST_LABELS: Record<BacklogList, string> = { play: 'Play', learn: 'Learn', solo: 'Solo', favorite: 'Favorite', gm: 'GM' }

export interface BacklogItem {
  id: string        // `${platform}:${normalized name}` — also the duplicate check
  platform: Platform
  gameName: string
  playUrl: string   // where a new game of it is started
  addedAt: string   // ISO
  lists?: BacklogList[] // the lists this item belongs to — a game can be in more than one at once
  list?: BacklogList    // legacy single-list field, from before an item could be in more than one list; read as a fallback by listsOf()
  // How many simultaneous games of this title to keep running at once — for
  // a title run as more than one concurrent game (e.g. GMing several
  // tables of it). Independent of list membership; unset/1 means "just the
  // usual single game", so only a value above that turns on the nudge.
  // Telling the resulting games apart from each other is what the existing
  // per-game note is for — no separate labeling field needed here.
  parallelTarget?: number
}

export function listsOf(item: BacklogItem): BacklogList[] {
  if (item.lists && item.lists.length > 0) return item.lists
  return [item.list ?? 'play']
}

// choochoo.games is one game on many maps. Items saved before that (one per map)
// are merged into a single "Choo Choo" item: lists are unioned, the highest
// parallel target kept, and it sits where the first map item was.
export function mergeChoochooItems(items: BacklogItem[], gameName: string): BacklogItem[] {
  const id = backlogId('choochoo', gameName)
  const maps = items.filter(i => i.platform === 'choochoo')
  if (maps.length === 0 || (maps.length === 1 && maps[0].id === id)) return items
  const first = maps[0]
  const targets = maps.map(m => m.parallelTarget ?? 0)
  const parallelTarget = Math.max(...targets)
  const merged: BacklogItem = {
    id,
    platform: 'choochoo',
    gameName,
    playUrl: 'https://www.choochoo.games/app/games/create',
    addedAt: maps.map(m => m.addedAt).sort()[0] ?? first.addedAt,
    lists: Array.from(new Set(maps.flatMap(listsOf))),
    ...(parallelTarget > 1 && { parallelTarget }),
  }
  const out: BacklogItem[] = []
  for (const i of items) {
    if (i.platform !== 'choochoo') out.push(i)
    else if (i === first) out.push(merged)
  }
  return out
}

export function backlogId(platform: Platform, gameName: string): string {
  return `${platform}:${gameName.toLowerCase().replace(/[^a-z0-9]/g, '')}`
}

// A new id is appended; an id already present has the new item's lists
// merged in (e.g. adding an already-"Play" game to Solo too), moving it to
// the end of the array so it lands last within that newly-added list's
// section as well — sections are just filtered views over this shared order.
export function addItem(list: BacklogItem[], item: BacklogItem): BacklogItem[] {
  const existing = list.find(i => i.id === item.id)
  if (!existing) return [...list, item]
  const existingLists = listsOf(existing)
  const merged = Array.from(new Set([...existingLists, ...listsOf(item)]))
  if (merged.length === existingLists.length) return list // already in every list being added
  return [...list.filter(i => i.id !== item.id), { ...existing, lists: merged, list: undefined }]
}

export function removeItem(list: BacklogItem[], id: string): BacklogItem[] {
  return list.filter(i => i.id !== id)
}

// Ids not in the list are dropped; items the ids don't mention (e.g. added on
// another device since this one loaded the list) stay, at the end
export function reorderItems(list: BacklogItem[], ids: string[]): BacklogItem[] {
  const byId = new Map(list.map(i => [i.id, i]))
  const ordered = ids.flatMap(id => byId.get(id) ?? [])
  const mentioned = new Set(ids)
  return [...ordered, ...list.filter(i => !mentioned.has(i.id))]
}

// Adds or removes membership in one list, leaving any other lists the item
// belongs to untouched. Dropping the last remaining list removes the item
// from the backlog entirely (same as removeItem) — a backlog item with no
// lists wouldn't show up anywhere anyway, and listsOf()'s legacy fallback
// would otherwise quietly treat an empty `lists` as still "play". Gaining a
// new list moves the item to the end of the array (see addItem); losing one
// keeps its position.
export function toggleList(list: BacklogItem[], id: string, target: BacklogList): BacklogItem[] {
  const item = list.find(i => i.id === id)
  if (!item) return list
  const current = listsOf(item)
  if (current.includes(target)) {
    if (current.length <= 1) return removeItem(list, id)
    return list.map(i => i.id === id ? { ...i, lists: current.filter(l => l !== target), list: undefined } : i)
  }
  const lists = [...current, target]
  return [...list.filter(i => i.id !== id), { ...item, lists, list: undefined }]
}

// `target` <= 1 clears it (same as "just the usual single game" — no point
// keeping a target around that'll never trigger the parallel-games nudge)
export function setParallelTarget(list: BacklogItem[], id: string, target: number | null): BacklogItem[] {
  return list.map(i => i.id === id ? { ...i, parallelTarget: target && target > 1 ? target : undefined } : i)
}
