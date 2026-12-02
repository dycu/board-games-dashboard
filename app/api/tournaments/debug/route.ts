import { withBgaSession, bgaApiHeaders } from '@/lib/connectors/bga'
import { bgaAuthOptions } from '@/lib/connectors'
import { getPrefs } from '@/lib/prefs'
import { getRememberedTournamentIds, getFinishedTournaments } from '@/lib/tournaments/store'

export const runtime = 'edge'
export const dynamic = 'force-dynamic'

// Temporary: shows BGA's raw getTournament/getOverview payloads for one id
// (?id=…) plus what's remembered/stored, so the finished-tournament parsing
// (placement, per-match result) can be checked against real data.
export async function GET(req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get('id')
  const [remembered, finished] = await Promise.all([getRememberedTournamentIds(), getFinishedTournaments()])
  if (!id) return Response.json({ remembered, finished: Object.keys(finished) })
  const prefs = await getPrefs()
  const API = 'https://en.boardgamearena.com'
  const out = await withBgaSession(process.env.BGA_USERNAME ?? '', process.env.BGA_PASSWORD ?? '', async session => {
    const post = async (path: string) => {
      const res = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: { ...bgaApiHeaders(session, `${API}/tournamentlist`), 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `id=${encodeURIComponent(id)}`,
      })
      return res.text()
    }
    return {
      myId: session.myId,
      detail: await post('/tournament/view/getTournament.html'),
      overview: await post('/tournament/view/getOverview.html'),
    }
  }, bgaAuthOptions(prefs))
  return Response.json({ remembered, finished: Object.keys(finished), ...out })
}
