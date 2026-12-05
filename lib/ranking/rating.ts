// Pairwise game ranking. Every answer is a logged duel ("A over B", or a tie);
// ratings are always recomputed from the whole log (Bradley-Terry fit), so an
// undo is just dropping the last entry and contradictions average out instead
// of breaking anything.
//
// Tiers form a ladder (Top picks > Great > Good > Okay). A higher tier always
// ranks above a lower one; the duels order the games *within* a tier. Any tier
// can be refined whenever you like: split it (promote its best games a step up)
// or order it with duels. A tier also acts as a soft prior for the rating fit —
// one virtual duel against a neutral phantom.

export type Tier = 'top' | 'great' | 'good' | 'okay'
export const TIERS: Tier[] = ['top', 'great', 'good', 'okay'] // best first
export const TIER_LABELS: Record<Tier, string> = { top: 'Top picks', great: 'Great', good: 'Good', okay: 'Okay' }
export const TIER_SHORT: Record<Tier, string> = { top: 'Top', great: 'Great', good: 'Good', okay: 'Okay' }
const TIER_VALUE: Record<Tier, number> = { top: 0, great: 1, good: 2, okay: 3 }
// Outcome of the virtual duel against the phantom (1 = the game wins). Kept
// off 0/1 so a strength can never collapse to zero or infinity.
const TIER_PRIOR: Record<Tier, number> = { top: 0.97, great: 0.9, good: 0.5, okay: 0.1 }

// The tier one step down, or null from the bottom
export function tierBelow(t: Tier): Tier | null {
  const i = TIERS.indexOf(t)
  return i >= 0 && i < TIERS.length - 1 ? TIERS[i + 1] : null
}

// The tier one step up, or null from the top
export function tierAbove(t: Tier): Tier | null {
  const i = TIERS.indexOf(t)
  return i > 0 ? TIERS[i - 1] : null
}

export interface Duel {
  a: string
  b: string
  winner: string | null // null = tie
  // How much this answer counts (default 1). A reaction after a single play is
  // weaker evidence than a deliberate duel, so it carries a smaller weight.
  w?: number
  // The game a reaction rates (its ranking key): rating the game again
  // replaces this duel instead of adding a second one
  ref?: string
}

export type Confidence = 'low' | 'medium' | 'high'

export interface RatedGame {
  key: string
  rating: number // log-strength, 0 = neutral
  se: number // standard error of the rating; shrinks with more duels
  duels: number
  confidence: Confidence
  rank: number // 1 = best
  score: number // 1..10, from the middle of its band's places; games in one band share it
  tier?: Tier
  band?: Band // the group of games it can't be told apart from; none until it has a duel
}

const ITERATIONS = 60
const PHANTOM = 1 // strength of the neutral phantom opponent

interface Fit {
  strength: Map<string, number>
  info: Map<string, number>
  duels: Map<string, number>
}

function fit(keys: string[], duels: Duel[], tiers: Record<string, Tier>): Fit {
  const set = new Set(keys)
  const live = duels.filter(d => set.has(d.a) && set.has(d.b) && d.a !== d.b)
  const wins = new Map<string, number>()
  const nDuels = new Map<string, number>()
  const pairs = new Map<string, Map<string, number>>() // i -> j -> times met
  for (const k of keys) { wins.set(k, 0); nDuels.set(k, 0); pairs.set(k, new Map()) }

  for (const d of live) {
    const w = d.w ?? 1
    const credit = (k: string, v: number) => wins.set(k, wins.get(k)! + v * w)
    // A nudge after a play (it has a `ref`) says something about one game only: `a`,
    // the nudged one. `b` is just the yardstick it is measured against, so it is not
    // credited, and not counted as having met `a`, or it would sink for a duel
    // it never played.
    const oneSided = !!d.ref
    if (d.winner === d.a) credit(d.a, 1)
    else if (d.winner === d.b) { if (!oneSided) credit(d.b, 1) }
    else { credit(d.a, 0.5); if (!oneSided) credit(d.b, 0.5) }
    for (const [x, y] of oneSided ? [[d.a, d.b]] : [[d.a, d.b], [d.b, d.a]]) {
      nDuels.set(x, nDuels.get(x)! + w)
      pairs.get(x)!.set(y, (pairs.get(x)!.get(y) ?? 0) + w)
    }
  }

  // Virtual duel against the phantom: tier prior, or a neutral tie so a game
  // with no duels yet still has a finite strength.
  const phantomWins = new Map<string, number>()
  for (const k of keys) {
    const prior = tiers[k] ? TIER_PRIOR[tiers[k]] : 0.5
    phantomWins.set(k, prior)
    wins.set(k, wins.get(k)! + prior)
  }

  let p = new Map(keys.map(k => [k, 1]))
  for (let it = 0; it < ITERATIONS; it++) {
    const next = new Map<string, number>()
    for (const k of keys) {
      let denom = 1 / (p.get(k)! + PHANTOM)
      for (const [j, n] of pairs.get(k)!) denom += n / (p.get(k)! + p.get(j)!)
      next.set(k, wins.get(k)! / denom)
    }
    // keep the geometric mean at 1 so ratings stay centred on 0
    const mean = Math.exp([...next.values()].reduce((s, v) => s + Math.log(v), 0) / Math.max(1, next.size))
    p = new Map([...next].map(([k, v]) => [k, v / mean]))
  }

  const info = new Map<string, number>()
  for (const k of keys) {
    const pk = p.get(k)!
    let i = (pk * PHANTOM) / (pk + PHANTOM) ** 2
    for (const [j, n] of pairs.get(k)!) i += n * (pk * p.get(j)!) / (pk + p.get(j)!) ** 2
    info.set(k, i)
  }
  return { strength: p, info, duels: nDuels }
}

function confidenceOf(duelCount: number): Confidence {
  return duelCount >= 8 ? 'high' : duelCount >= 3 ? 'medium' : 'low'
}

// Ranked best-first: by tier, then by rating within the tier (games with no duels yet last). A game is only
// rated once it has a tier or a duel.
export function rate(keys: string[], duels: Duel[], tiers: Record<string, Tier>): RatedGame[] {
  const known = keys.filter(k => tiers[k] || duels.some(d => d.a === k || d.b === k))
  if (known.length === 0) return []
  const f = fit(known, duels, tiers)
  const rated = known.map(key => ({
    key,
    rating: Math.log(f.strength.get(key)!),
    se: 1 / Math.sqrt(f.info.get(key)!),
    duels: f.duels.get(key)!,
  }))
  const tierValue = (k: string) => (tiers[k] ? TIER_VALUE[tiers[k]] : 1.5)
  // A game with no duels yet has only its tier to go on, which puts it at an
  // arbitrary rating in the middle of the tier. It would act as a wall that
  // games passing its rating jump over in one go, so it goes to the bottom of
  // its tier until its first duel instead.
  const unduelled = (r: { duels: number }) => (r.duels > 0 ? 0 : 1)
  rated.sort((x, y) => tierValue(x.key) - tierValue(y.key) || unduelled(x) - unduelled(y) || y.rating - x.rating || x.key.localeCompare(y.key))
  const n = rated.length
  const ranked = rated.map((r, i) => ({ ...r, ...(tiers[r.key] && { tier: tiers[r.key] }), rank: i + 1 }))
  // Games the duels can't tell apart form a band, and share one score taken from
  // the middle of its places: the score differs only where the order is backed by
  // the results, and never rises going down the list. A game with no duels yet
  // is in no band and scores from its own place.
  const bands = bandsOf(ranked)
  return ranked.map(r => {
    const band = bands.get(r.key)
    const standing = band ? (band.first + band.last) / 2 : r.rank
    return {
      ...r,
      ...(band && { band }),
      confidence: confidenceOf(r.duels),
      score: n === 1 ? 5.5 : Math.round((1 + 9 * (1 - (standing - 1) / (n - 1))) * 10) / 10,
    }
  })
}

// Two games in the same tier can't be told apart when their ratings differ by
// less than NOISE_Z standard errors of that difference (about one sigma at 1):
// their order is a coin flip that one more duel can reverse. Going down a tier,
// a band starts at its best game (the anchor) and takes every following game
// that can't be told apart from it; the next game starts the next band. So a
// band never chains into one huge group, and more duels (smaller errors) make
// more, narrower bands. Tiers always rank above one another, so they are never
// mixed, and a game with no duels yet has no band (it only has its tier).
export const NOISE_Z = 1

export interface Band {
  index: number // 1 = the best band of its tier
  count: number // bands in its tier
  first: number // places it covers
  last: number
  size: number // games in it
}

export function bandsOf(ranked: { key: string; tier?: Tier; rank: number; rating: number; se: number; duels: number }[]): Map<string, Band> {
  const byTier = new Map<string, typeof ranked>()
  for (const r of [...ranked].sort((x, y) => x.rank - y.rank)) {
    if (r.duels <= 0) continue
    const t = r.tier ?? 'none'
    if (!byTier.has(t)) byTier.set(t, [])
    byTier.get(t)!.push(r)
  }
  const out = new Map<string, Band>()
  for (const group of byTier.values()) {
    const bands: (typeof ranked)[] = []
    let anchor: (typeof ranked)[number] | null = null
    for (const r of group) {
      if (anchor && Math.abs(anchor.rating - r.rating) <= NOISE_Z * Math.sqrt(anchor.se ** 2 + r.se ** 2)) bands[bands.length - 1].push(r)
      else { bands.push([r]); anchor = r }
    }
    bands.forEach((members, i) => {
      const band: Band = { index: i + 1, count: bands.length, first: members[0].rank, last: members[members.length - 1].rank, size: members.length }
      for (const m of members) out.set(m.key, band)
    })
  }
  return out
}

export interface RankRange { best: number; worst: number }

// The places a game could fill: those of its band
export function rankRanges(ranked: Parameters<typeof bandsOf>[0]): Map<string, RankRange> {
  return new Map([...bandsOf(ranked)].map(([k, b]) => [k, { best: b.first, worst: b.last }]))
}

// "Great · place 3 of 6", or that it has no duels yet. (A band is shown to the user as a
// "place"; the positions inside it are "ranks".)
export function bandLabel(g: { tier?: Tier; band?: Band }): string {
  if (!g.band) return 'no duels yet'
  const where = g.tier ? `${TIER_LABELS[g.tier]} · ` : ''
  return `${where}place ${g.band.index} of ${g.band.count}`
}

// Forgets everything said about one game, so it can be placed afresh after
// an opinion changes. Other games keep their own duels against each other.
export function withoutGame(duels: Duel[], key: string): Duel[] {
  return duels.filter(d => d.a !== key && d.b !== key)
}

const pairId = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`)

// How many deliberate duels a game needs to find its place among the tier it is in:
// about as many as it takes to find a place in a list of that size by comparing
// (a binary search, plus one for slack), between 3 and 5 — a nudge alone only says
// "higher" or "lower", and in a test of ten games it took 3 to 5 duels to land on the
// right place. `strong` (a ++) is a bigger claim, so it gets one more. Never more than
// the number of other games in the tier, since every duel is a new opponent.
export function quickDuelsNeeded(tierSize: number, strong = false): number {
  const n = Math.ceil(Math.log2(Math.max(2, tierSize) + 1)) + 1 + (strong ? 1 : 0)
  return Math.min(Math.max(1, tierSize - 1), Math.min(5, Math.max(3, n)))
}

// Games just nudged after a play that deliberate duels have not re-placed yet, with
// how many duels they still call for (at most RECHECK_CAP, for how much the next
// duels favour them). A nudge sets the number to quickDuelsNeeded for the game's
// tier; every deliberate duel the game then plays takes 1 off, so it settles once
// it has found its place, not after one or two answers. A newer nudge starts the
// count again, as it says the opinion changed.
const RECHECK_CAP = 4
export function recheckWeight(duels: Duel[], tiers: Record<string, Tier> = {}): Map<string, number> {
  const sizes = new Map<Tier, number>()
  for (const t of Object.values(tiers)) sizes.set(t, (sizes.get(t) ?? 0) + 1)
  const state = new Map<string, { need: number; played: number }>()
  for (const d of duels) {
    if (d.ref) {
      const size = tiers[d.a] ? sizes.get(tiers[d.a])! : 0
      // without its tier (not loaded yet) the older measure: twice the nudge's weight
      const need = size ? quickDuelsNeeded(size, (d.w ?? 1) >= 1) : (d.w ?? 1) * 2
      state.set(d.a, { need, played: 0 })
      continue
    }
    for (const k of [d.a, d.b]) {
      const s = state.get(k)
      if (s) s.played++
    }
  }
  const pending = new Map<string, number>()
  for (const [k, s] of state) {
    const left = s.need - s.played
    if (left > 0) pending.set(k, Math.min(RECHECK_CAP, left))
  }
  return pending
}
// How much more a pair or group with such a game is worth showing: each point of
// pending re-checking adds this much to its value
const RECHECK_BOOST = 3

// The most informative next duel: similar ratings (a coin-flip teaches most)
// between games whose position is still uncertain. Games are only compared
// within their own tier, since a higher tier always ranks above a lower one and
// a duel across tiers could not change the order. Pairs already answered are
// skipped until every pair has been, then allowed again.
export function nextPair(
  keys: string[],
  duels: Duel[],
  tiers: Record<string, Tier>,
  random: () => number = Math.random,
  must?: string, // only pairs with this game (when it is among `keys`), e.g. one to re-place after a nudge
): [string, string] | null {
  if (keys.length < 2) return null
  if (must && !keys.includes(must)) must = undefined
  const f = fit(keys, duels, tiers)
  const seen = new Set(duels.map(d => pairId(d.a, d.b)))
  const recheck = recheckWeight(duels, tiers)
  type Candidate = { pair: [string, string]; value: number }
  let best: Candidate | null = null
  let bestRepeat: Candidate | null = null
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = keys[i], b = keys[j]
      if (tiers[a] !== tiers[b]) continue
      if (must && a !== must && b !== must) continue
      const pa = f.strength.get(a)!, pb = f.strength.get(b)!
      const pWin = pa / (pa + pb)
      const uncertainty = 1 / f.info.get(a)! + 1 / f.info.get(b)!
      const boost = 1 + RECHECK_BOOST * Math.max(recheck.get(a) ?? 0, recheck.get(b) ?? 0)
      const value = pWin * (1 - pWin) * uncertainty * boost * (0.9 + 0.2 * random())
      const target = seen.has(pairId(a, b)) ? 'repeat' : 'fresh'
      if (target === 'fresh') { if (!best || value > best.value) best = { pair: [a, b], value } }
      else if (!bestRepeat || value > bestRepeat.value) bestRepeat = { pair: [a, b], value }
    }
  }
  const chosen = best ?? bestRepeat
  if (!chosen) return null
  // randomise which side is shown first so position doesn't bias answers
  return random() < 0.5 ? chosen.pair : [chosen.pair[1], chosen.pair[0]]
}

// A group to pick the best of (usually 4): one click says "this beats those
// three", which carries about twice the information of a pair. The group comes
// from a single tier — the game whose position is most uncertain plus the games
// nearest it in rating, preferring ones it has not met yet. Needs at least 3
// games in the tier; returns null otherwise (use pairs).
export function nextGroup(
  keys: string[],
  duels: Duel[],
  tiers: Record<string, Tier>,
  size = 4,
  random: () => number = Math.random,
  must?: string, // the game the group is built around (when it is among `keys`)
): string[] | null {
  if (must && !keys.includes(must)) must = undefined
  const byTier = new Map<string, string[]>()
  for (const k of keys) {
    const t = tiers[k] ?? 'none'
    if (!byTier.has(t)) byTier.set(t, [])
    byTier.get(t)!.push(k)
  }
  if (![...byTier.values()].some(g => g.length >= 3)) return null

  const f = fit(keys, duels, tiers)
  const met = new Map<string, number>()
  for (const d of duels) met.set(pairId(d.a, d.b), (met.get(pairId(d.a, d.b)) ?? 0) + 1)
  const recheck = recheckWeight(duels, tiers)

  let best: { anchor: string; peers: string[]; value: number } | null = null
  for (const group of byTier.values()) {
    if (group.length < 3) continue
    const n = Math.min(size, group.length)
    for (const anchor of group) {
      if (must && anchor !== must) continue
      const value = (1 / f.info.get(anchor)!) * (1 + RECHECK_BOOST * (recheck.get(anchor) ?? 0)) * (0.9 + 0.2 * random())
      if (best && value <= best.value) continue
      const la = Math.log(f.strength.get(anchor)!)
      const peers = group
        .filter(k => k !== anchor)
        .map(k => ({ k, cost: Math.abs(Math.log(f.strength.get(k)!) - la) + 0.7 * (met.get(pairId(anchor, k)) ?? 0) + 0.05 * random() }))
        .sort((x, y) => x.cost - y.cost)
        .slice(0, n - 1)
        .map(x => x.k)
      best = { anchor, peers, value }
    }
  }
  if (!best) return null
  const out = [best.anchor, ...best.peers]
  // shuffled, so where a game sits on screen doesn't bias the answer
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

// A nudge given after finishing a play: − / + / ++. It says "this game seems
// worse / better / much better than I thought", so it moves the game relative to
// the other games of its own tier and never into another tier (one play is not
// that much evidence). Each play can nudge again, so opinions add up over time.
// = says "about what I thought": the play counts as rated, but nothing moves.
export type Nudge = '-' | '+' | '++'
export type Reaction = '=' | Nudge
export const REACTIONS: Reaction[] = ['=', '-', '+', '++']
export function isReaction(v: unknown): v is Reaction {
  return v === '=' || v === '-' || v === '+' || v === '++'
}

// A game with no tier yet takes its first one from the nudge
const REACTION_TIER: Record<Nudge, Tier> = { '-': 'okay', '+': 'good', '++': 'great' }
// How much of a full duel each nudge is worth
const REACTION_WEIGHT: Record<Nudge, number> = { '-': 0.5, '+': 0.5, '++': 1 }

export interface ReactionOutcome {
  tier?: Tier // set when the game had no tier yet
  duel?: Duel // a weighted duel against a neighbour in its tier
}

// What a nudge does: = does nothing (no tier, no duel). With no tier yet, it sets one. Otherwise it adds a weighted
// duel against a neighbour in the same tier: + wins against the game just above
// it, ++ against the one two places above (and counts fully), − loses to the
// game just below. A game already first in its tier can't move up, and one
// already last can't move down, so nothing is added then. `duels` must not
// contain this nudge's own earlier duel.
export function reactionOutcome(key: string, reaction: Reaction, duels: Duel[], tiers: Record<string, Tier>, ref?: string): ReactionOutcome {
  if (reaction === '=') return {}
  const tier = tiers[key]
  if (!tier) return { tier: REACTION_TIER[reaction] }
  const keys = [...new Set([...Object.keys(tiers), ...duels.flatMap(d => [d.a, d.b]), key])]
  const inTier = rate(keys, duels, tiers).filter(g => g.tier === tier) // already best first, as ranked
  const i = inTier.findIndex(g => g.key === key)
  if (i < 0) return {}
  const w = REACTION_WEIGHT[reaction]
  const refPart = ref ? { ref } : {}
  if (reaction === '-') {
    const below = inTier[i + 1]
    return below ? { duel: { a: key, b: below.key, winner: below.key, w, ...refPart } } : {}
  }
  const above = inTier[Math.max(0, i - (reaction === '++' ? 2 : 1))]
  return i > 0 && above ? { duel: { a: key, b: above.key, winner: key, w, ...refPart } } : {}
}
