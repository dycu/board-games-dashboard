import { Tournament, TournamentMatch } from '../types'
import { getRememberedTournamentIds, rememberTournamentIds, getFinishedTournaments, putFinishedTournament } from '../tournaments/store'
import { getAllHistoryRows } from '../pace/historyStore'
import { withBgaSession, bgaApiHeaders, fetchBgaTables, fetchGameNames, BgaAuthOptions, BgaSession } from './bga'

const BASE = 'https://boardgamearena.com'
const API_BASE = 'https://en.boardgamearena.com'

async function postJson(session: BgaSession, path: string, body: string): Promise<any> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: {
      ...bgaApiHeaders(session, `${API_BASE}/tournamentlist`),
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body,
  })
  const text = await res.text()
  let json: any
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`BGA tournament HTTP ${res.status}: ${text.slice(0, 300)}`)
  }
  if (json.status !== 1) throw new Error(`BGA tournament call failed: ${json.error ?? JSON.stringify(json).slice(0, 200)}`)
  return json.data
}

// BGA's internal type ids, mapped to a short human label. Mirrors
// getTournamentModes.html (mostly static reference data), hardcoded here
// rather than fetched every time since it rarely changes.
const TYPE_LABELS: Record<string, string> = {
  singleElimination: 'Single elimination',
  bracketElimination: 'Multiplayer elimination',
  swissSystem: 'Swiss system',
  swissSystemV2: 'Swiss system',
  twoStage: 'Two-stage',
  roundRobin: 'Round robin',
}

function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type
}

// Confirmed live: getTournaments.html only ever lists register-phase
// tournaments — tournament_i_registered=1 is "mine, still open for
// registration", not "mine, any status". Once a tournament starts playing
// it drops out of every variant of this call (tried =0, =1, =2, finished=0,
// full=true, an explicit player= id — all either empty or the sitewide
// open-registration firehose). So this only ever surfaces the "about to
// start" tab; an in-progress tournament has to be found another way — see
// activeTournamentLinks below.
async function listMyTournaments(session: BgaSession): Promise<any[]> {
  const data = await postJson(session, '/tournamentlist/tournamentlist/getTournaments.html', 'tournament_i_registered=1&full=false&order=date')
  return data?.list ?? []
}

interface ActiveTournamentLink {
  tournamentId: number
  tableIds: string[] // every open match of mine in this tournament (can be several at once)
  gameSlug: string
}

// An in-progress tournament can't be found via listMyTournaments (see
// above), but each of its open matches is just an ordinary active table —
// and BGA's own tableinfos.html already tags those with has_tournament/
// tournament_id directly. Reading it off the table also hands us the match's
// tableId for free, so a tournament found this way needs no separate
// getOverview.html lookup to find its active match.
export function activeTournamentLinks(tables: any[]): ActiveTournamentLink[] {
  const byTournament = new Map<number, ActiveTournamentLink>()
  for (const t of tables) {
    const tournamentId = Number(t.tournament_id)
    if (!tournamentId) continue
    const link = byTournament.get(tournamentId)
    if (link) {
      if (!link.tableIds.includes(String(t.id))) link.tableIds.push(String(t.id))
    } else {
      byTournament.set(tournamentId, { tournamentId, tableIds: [String(t.id)], gameSlug: t.game_name })
    }
  }
  return [...byTournament.values()]
}

// getTournament.html's detail object (camelCase) has no encounter counts or
// player_status — those only ever came from the list row this tournament
// doesn't have. Mapped into the same snake_case shape toTournament expects
// from a list row, just missing those fields (they'll default to 0/absent).
export function tournamentDetailToRawRow(detail: any, gameSlug: string) {
  return {
    id: detail.id,
    name: detail.name,
    championship_name: detail.championshipName,
    game_name: gameSlug,
    status: detail.status,
    type: detail.type,
    stage: detail.stage,
    registered: detail.registeredPlayers,
    progress: detail.progress,
  }
}

// `raw.game_name` is a URL slug ("arknova"), not a display name — resolved
// through `nameMap` (see fetchGameNames) the same way the main BGA games
// connector resolves table names; falls back to the raw slug when no map is
// given (e.g. in tests) or the slug wasn't in it.
//
// `detail` is getTournament.html's own `tournament` object, which — unlike
// the list row — carries clean ISO date strings. Omitted (undefined) skips
// startDate entirely rather than showing a wrong one.
//
// raw.remaining (BGA's "remainingPlayers") is left out: its real-world
// values (seen 0 both on a tournament still open for registration and on a
// finished one) don't match either plausible reading ("slots left to fill"
// or "players not yet eliminated") closely enough to trust, and a user
// report confirmed it reads wrong live. Revisit once BGA's own meaning is
// confirmed rather than guessed from a couple of samples.
export function toTournament(raw: any, detail?: any, nameMap?: Map<string, string>): Tournament {
  const resolvedGameName = raw.game_name ? (nameMap?.get(raw.game_name) ?? raw.game_name) : undefined
  return {
    id: `bga:${raw.id}`,
    platform: 'bga',
    name: raw.name,
    ...(raw.championship_name && { championshipName: raw.championship_name }),
    ...(resolvedGameName && { gameName: resolvedGameName }),
    status: raw.status,
    typeLabel: typeLabel(raw.type),
    stage: raw.stage ?? 0,
    ...(raw.registered != null && { registeredPlayers: raw.registered }),
    ...(detail?.baseDate && { startDate: detail.baseDate }),
    ...(detail?.endDate && { endDate: detail.endDate }),
    progress: typeof raw.progress === 'number' ? raw.progress : null,
    encountersTotal: raw.encounter_total ?? raw.encounters_total ?? 0,
    encountersPlayed: raw.encounter_played ?? raw.encounters_played ?? 0,
    encountersWon: raw.encounter_won ?? raw.encounters_won ?? 0,
    ...(raw.player_status != null && { myStatus: String(raw.player_status) }),
    tournamentUrl: `${BASE}/tournament?id=${raw.id}`,
  }
}

// getTournament.html's metadata object for one tournament id — mainly
// wanted here for its clean ISO baseDate/registerDate/endDate fields, which
// the list row doesn't carry in a trustworthy form (see toTournament).
async function fetchDetail(session: BgaSession, rawId: number): Promise<any | null> {
  try {
    const data = await postJson(session, '/tournament/view/getTournament.html', `id=${rawId}`)
    return data?.tournament ?? null
  } catch {
    // A tournament's name/standing from the list row still shows up without
    // its start date — better than dropping the whole card.
    return null
  }
}

// Confirmed against live getOverview.html: a match is
// { id, position, status: 'finished' | 'future', tableId, tableStatus, players }.
// Its players carry only ids (no names) plus `position` (seat/turn order, NOT
// a placement), `result` (1 = won, 2 = lost; lower is better, null until
// played) and `tie`.
interface OverviewMatch {
  id?: number
  status: string
  tableId: number | null
  players?: { player_id: number; result?: number | null; tie?: number | null }[]
}

// getOverview.html nests matches under stages -> groups -> steps -> matches
export function collectMatches(stages: unknown): OverviewMatch[] {
  const matches: OverviewMatch[] = []
  for (const stage of Object.values(stages ?? {}) as any[]) {
    for (const group of stage?.groups ?? []) {
      for (const step of group?.steps ?? []) {
        for (const m of step?.matches ?? []) matches.push(m)
      }
    }
  }
  return matches
}

// Match players have ids only; names live in overview.players (top level) and
// each group's own `players` standings list, both keyed by `id`.
export function overviewPlayerNames(overview: any): Map<number, string> {
  const names = new Map<number, string>()
  const add = (p: any) => { if (p?.id != null && p.name) names.set(Number(p.id), String(p.name)) }
  Object.values(overview?.players ?? {}).forEach(add)
  for (const stage of Object.values(overview?.stages ?? {}) as any[]) {
    for (const group of stage?.groups ?? []) (group?.players ?? []).forEach(add)
  }
  return names
}

// All of my matches in a tournament, finished or not, with opponents and the
// result. `result` is a placement within the match (1 = best), so lower beats
// higher; `tie` flags a draw.
export function collectMyMatches(stages: unknown, myId: number, names: Map<number, string> = new Map()): TournamentMatch[] {
  return collectMatches(stages)
    .filter(m => m.players?.some(p => Number(p.player_id) === myId))
    .map(m => {
      const me = m.players!.find(p => Number(p.player_id) === myId)!
      const others = m.players!.filter(p => Number(p.player_id) !== myId)
      const mine = Number(me.result)
      const theirs = others.map(p => Number(p.result)).filter(Number.isFinite)
      const played = m.status === 'finished' && me.result != null && Number.isFinite(mine) && theirs.length > 0
      const result = played
        ? (me.tie || theirs.every(r => r === mine) ? 'draw' as const : theirs.every(r => mine < r) ? 'won' as const : 'lost' as const)
        : undefined
      return {
        ...(m.tableId != null && { tableId: String(m.tableId), tableUrl: `${BASE}/table?table=${m.tableId}` }),
        status: m.status,
        opponents: others.map(p => names.get(Number(p.player_id)) ?? String(p.player_id)),
        ...(result && { result }),
      }
    })
}

// My final placement: `displayRank` on my row in a group's `players`
// standings (the row's own `rank` is an Elo rating, not a placement). With
// several stages I take the last one I appear in.
export function findMyFinalRank(overview: unknown, myId: number): number | undefined {
  let found: number | undefined
  for (const stage of Object.values((overview as any)?.stages ?? {}) as any[]) {
    for (const group of stage?.groups ?? []) {
      const row = (group?.players ?? []).find((p: any) => Number(p?.id) === myId)
      const r = Number(row?.displayRank)
      if (Number.isFinite(r) && r > 0) found = r
    }
  }
  return found
}

// All my current open matches in this tournament — the table ids link
// straight into the same bga: table ids the main games connector already
// knows, so the dashboard can tag those Game cards instead of duplicating
// them. A tournament can have several of my matches open at once.
export function findActiveTableIds(stages: unknown, myId: number): string[] {
  return collectMatches(stages)
    .filter(m => m.tableId != null && m.status !== 'finished' && m.players?.some(p => p.player_id === myId))
    .map(m => String(m.tableId))
}

// A tournament that hasn't started yet, or has already finished, has no open
// match to find — skip the extra request for those (its own status drives
// whether it's worth checking at all).
function mightHaveActiveMatch(status: string): boolean {
  return status !== 'finished' && status !== 'register'
}

function mergeIds(...lists: string[][]): string[] {
  return [...new Set(lists.flat())]
}

async function attachActiveMatches(session: BgaSession, tournament: Tournament, rawId: number, knownTableIds: string[]): Promise<Tournament> {
  const withKnown = knownTableIds.length > 0 ? { ...tournament, activeTableIds: knownTableIds } : tournament
  if (!mightHaveActiveMatch(tournament.status)) return withKnown
  try {
    const overview = await postJson(session, '/tournament/view/getOverview.html', `id=${rawId}`)
    const activeTableIds = mergeIds(knownTableIds, findActiveTableIds(overview?.stages, Number(session.myId)))
    return activeTableIds.length > 0 ? { ...tournament, activeTableIds } : tournament
  } catch {
    // Standings/overview are a nice-to-have on top of the list entry already
    // built — a failure here shouldn't drop the tournament from the tab.
    return withKnown
  }
}

// Full card for a tournament that's no longer in BGA's lists: detail for the
// metadata + overview for my matches and placement.
async function buildHistoricalTournament(session: BgaSession, id: number, nameMap: Map<string, string>, slugByGameId: Map<string, string>): Promise<Tournament | null> {
  const detail = await fetchDetail(session, id)
  if (!detail) return null
  let overview: any = null
  try { overview = await postJson(session, '/tournament/view/getOverview.html', `id=${id}`) } catch { /* card still useful without matches */ }
  // getTournament.html only has a numeric gameId; the slug comes from stored game rows.
  const slug = slugByGameId.get(String(detail.gameId)) ?? ''
  const names = slug && !nameMap.has(slug) ? await fetchGameNames([slug], session.cookies) : nameMap
  const base = toTournament(tournamentDetailToRawRow(detail, slug), detail, names)
  const myId = Number(session.myId)
  const matches = overview ? collectMyMatches(overview.stages, myId, overviewPlayerNames(overview)) : []
  const finalRank = overview ? findMyFinalRank(overview, myId) : undefined
  return {
    ...base,
    ...(matches.length > 0 && { matches, encountersTotal: matches.length, encountersPlayed: matches.filter(m => m.status === 'finished').length, encountersWon: matches.filter(m => m.result === 'won').length }),
    ...(finalRank !== undefined && { finalRank }),
  }
}

const HISTORICAL_PER_REQUEST = 12

// Tournament ids worth looking up beyond what BGA lists right now: every id
// remembered from earlier runs. (Finished getGames rows carry no tournament
// field — confirmed live — so old games can't seed this.) The same stored rows
// do give game_id -> slug, which getTournament.html lacks (it only has gameId).
async function historicalIds(exclude: Set<number>): Promise<{ ids: number[]; slugByGameId: Map<string, string> }> {
  const [remembered, rows] = await Promise.all([getRememberedTournamentIds(), getAllHistoryRows()])
  const slugByGameId = new Map<string, string>()
  for (const r of rows) if (r.game_id != null && r.game_name) slugByGameId.set(String(r.game_id), String(r.game_name))
  return { ids: remembered.filter(id => !exclude.has(id)), slugByGameId }
}

export async function fetchBgaTournaments(username: string, password: string, auth?: BgaAuthOptions): Promise<Tournament[]> {
  return withBgaSession(username, password, async session => {
    const [raw, tables] = await Promise.all([listMyTournaments(session), fetchBgaTables(session, 'play')])
    const knownIds = new Set(raw.map(r => Number(r.id)))
    const newLinks = activeTournamentLinks(tables).filter(l => !knownIds.has(l.tournamentId))

    const slugs = [...new Set([...raw.map(r => r.game_name as string), ...newLinks.map(l => l.gameSlug)].filter(Boolean))]
    const nameMap = slugs.length > 0 ? await fetchGameNames(slugs, session.cookies) : new Map<string, string>()

    const fromList = Promise.all(raw.map(async r => {
      const detail = await fetchDetail(session, Number(r.id))
      const tournament = toTournament(r, detail, nameMap)
      const known = activeTournamentLinks(tables).find(l => l.tournamentId === Number(r.id))?.tableIds ?? []
      return attachActiveMatches(session, tournament, Number(r.id), known)
    }))

    const fromActiveTables = Promise.all(newLinks.map(async (link): Promise<Tournament | null> => {
      const detail = await fetchDetail(session, link.tournamentId)
      // No detail at all means no tournament card can be built from this
      // link — the active table still shows up as an ordinary game, just
      // without its 🏆 badge.
      if (!detail) return null
      const tournament = toTournament(tournamentDetailToRawRow(detail, link.gameSlug), detail, nameMap)
      return { ...tournament, activeTableIds: link.tableIds }
    }))

    const [listed, active] = await Promise.all([fromList, fromActiveTables])
    const current = [...listed, ...active.filter((t): t is Tournament => t !== null)]

    // Past tournaments: whole finished cards come from the store; anything
    // remembered but not stored yet is fetched (a bounded batch per request,
    // the rest catches up on later loads) and stored once seen finished.
    const currentIds = new Set(current.map(t => Number(t.id.split(':')[1])))
    await rememberTournamentIds([...currentIds])
    const [stored, { ids, slugByGameId }] = await Promise.all([getFinishedTournaments(), historicalIds(currentIds)])
    for (const t of current) if (t.status === 'finished') await putFinishedTournament(t)
    const storedHistorical = ids.map(id => stored[`bga:${id}`]).filter((t): t is Tournament => !!t)
    const toFetch = ids.filter(id => !stored[`bga:${id}`]).slice(0, HISTORICAL_PER_REQUEST)
    const fetched = (await Promise.all(toFetch.map(id => buildHistoricalTournament(session, id, nameMap, slugByGameId).catch(() => null))))
      .filter((t): t is Tournament => t !== null)
    for (const t of fetched) {
      if (t.status === 'finished') await putFinishedTournament(t)
    }
    return [...current, ...storedHistorical, ...fetched]
  }, auth)
}
