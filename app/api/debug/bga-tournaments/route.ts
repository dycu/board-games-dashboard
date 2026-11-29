import { withBgaSession, bgaApiHeaders, fetchBgaTables, BgaSession } from '@/lib/connectors/bga'
import { bgaAuthOptions } from '@/lib/connectors'
import { getPrefs } from '@/lib/prefs'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

// TEMPORARY — investigating a report that a tournament disappears from
// /tournaments (and its game loses its 🏆 badge on Active) once it moves
// from "register" to "playing" status. lib/connectors/bgaTournaments.ts's
// own comment already flags tournament_i_registered as unverified against a
// real account. Calls getTournaments.html both the way the real connector
// does (tournament_i_registered=1) and unfiltered (=0), so the two can be
// compared directly. Delete this route once the real cause is confirmed.
async function post(session: BgaSession, body: string, path = '/tournamentlist/tournamentlist/getTournaments.html') {
  const res = await fetch(`https://en.boardgamearena.com${path}`, {
    method: 'POST',
    headers: {
      ...bgaApiHeaders(session, 'https://en.boardgamearena.com/tournamentlist'),
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body,
  })
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { parseError: true, status: res.status, textSnippet: text.slice(0, 500) }
  }
}

function summarize(data: any) {
  if (!data) return data
  const list = data?.data?.list ?? data?.list
  if (!Array.isArray(list)) return data
  return {
    total: data?.data?.total ?? data?.total,
    count: list.length,
    sample: list.slice(0, 20).map((r: any) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      player_status: r.player_status,
      registered: r.registered,
      game_name: r.game_name,
    })),
  }
}

export async function GET() {
  if (!(process.env.BGA_USERNAME && process.env.BGA_PASSWORD)) {
    return Response.json({ error: 'BGA_USERNAME/BGA_PASSWORD not set' })
  }
  const prefs = await getPrefs()
  try {
    const result = await withBgaSession(process.env.BGA_USERNAME, process.env.BGA_PASSWORD, async session => {
      const variants: Record<string, string> = {
        registered1: 'tournament_i_registered=1&full=false&order=date',
        registered1Finished0: 'tournament_i_registered=1&finished=0&full=false&order=date',
        registered1Full: 'tournament_i_registered=1&full=true&order=date',
        registered2: 'tournament_i_registered=2&full=false&order=date',
        byPlayer: `player=${session.myId}&full=false&order=date`,
        byPlayerRegistered1: `player=${session.myId}&tournament_i_registered=1&full=false&order=date`,
      }
      const entries = await Promise.all(
        Object.entries(variants).map(async ([key, body]) => [key, summarize(await post(session, body))] as const)
      )
      const tables = await fetchBgaTables(session, 'play')
      const tableTournamentFields = tables.map((t: any) => ({
        id: t.id,
        game_name: t.game_name,
        has_tournament: t.has_tournament,
        tournament_id: t.tournament_id,
      }))
      const tournamentIds = [...new Set(tables.map((t: any) => t.tournament_id).filter((id: any) => id && Number(id) !== 0))]
      const tournamentDetails = await Promise.all(
        tournamentIds.map(async id => [id, await post(session, `id=${id}`, '/tournament/view/getTournament.html')] as const)
      )
      return {
        myId: session.myId,
        results: Object.fromEntries(entries),
        tableTournamentFields,
        tournamentDetails: Object.fromEntries(tournamentDetails),
      }
    }, bgaAuthOptions(prefs))
    return Response.json(result)
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) })
  }
}
