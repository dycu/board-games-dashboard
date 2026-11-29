import { withBgaSession, bgaApiHeaders, BgaSession } from '@/lib/connectors/bga'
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
async function post(session: BgaSession, body: string) {
  const res = await fetch('https://en.boardgamearena.com/tournamentlist/tournamentlist/getTournaments.html', {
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

export async function GET() {
  if (!(process.env.BGA_USERNAME && process.env.BGA_PASSWORD)) {
    return Response.json({ error: 'BGA_USERNAME/BGA_PASSWORD not set' })
  }
  const prefs = await getPrefs()
  try {
    const result = await withBgaSession(process.env.BGA_USERNAME, process.env.BGA_PASSWORD, async session => {
      const registeredOnly = await post(session, 'tournament_i_registered=1&full=false&order=date')
      const unfiltered = await post(session, 'tournament_i_registered=0&full=false&order=date')
      return { registeredOnly, unfiltered }
    }, bgaAuthOptions(prefs))
    return Response.json(result)
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) })
  }
}
