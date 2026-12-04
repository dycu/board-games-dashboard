import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PacePage from '@/app/pace/page'
import { resetActiveSnapshotCache } from '@/hooks/useActiveSnapshot'
import type { CapacityBand, CapacitySuggestion } from '@/lib/pace/capacity'

jest.mock('@/components/TopNav', () => ({
  __esModule: true,
  default: ({ right }: { right?: React.ReactNode }) => <nav>{right}</nav>,
}))

const band = (from: number, over: Partial<CapacityBand> = {}): CapacityBand => ({
  from, to: from + 4, turns: 40, medianHours: 1.5, p90Hours: 6, samples: 30, waiting: 3,
  bgaOnly: false, counted: true, passes: true, ...over,
})

const limitSuggestion: CapacitySuggestion = {
  kind: 'limit', games: 49,
  reason: 'At 45–49 games typically 3 waited on you and you answered in 1.5h; at 50–54, 7 waited.',
}

function paceResponse(capacity: Partial<{ bands: CapacityBand[]; suggestion: CapacitySuggestion; maxGames: number | null }> = {}) {
  return {
    stats: {
      running: 10, waiting: [{ id: '1', game: 'azul', since: 1 }],
      recent: { days: 30, turns: 100, medianHours: 1, p90Hours: 5, turnsPerDay: 20, coverage: 1 },
      byLoad: [], weekly: [], knee: 12, byTotalLoad: [], kneeTotal: 40, allPlatformsSince: null, otherNow: null,
      rule: { turnsPerGameDay: 2, bestTurnsPerDay: 30, suggestedGames: 11 }, firstTurnAt: 1,
    },
    names: {},
    activeEtas: [
      { id: 'bga:1', platform: 'bga', game: 'Soon Game', percent: 99, sampleCount: 30, etaSeconds: 0 },
      { id: 'bga:2', platform: 'bga', game: 'Later Game', percent: 50, sampleCount: 30, etaSeconds: 3 * 86400 },
    ],
    health: {
      bga: { tracked: 1, finishedWithSample: 1 }, rally: { tracked: 0, finishedWithSample: 0 },
      eighteenxx: { tracked: 0, finishedWithSample: 0 }, hansa: null, obg: { tracked: 0, finishedWithSample: 0 },
      yucata: { tracked: 0, finishedWithSample: 0 }, boardgamers: { tracked: 0, finishedWithSample: 0 },
      choochoo: { tracked: 0, finishedWithSample: 0 },
    },
    capacity: {
      bands: [band(45), band(50, { medianHours: 3, waiting: 7, passes: false }), band(55, { counted: false, passes: null, turns: 3, bgaOnly: true })],
      suggestion: limitSuggestion,
      targets: { medianHours: 2, waiting: 5 },
      maxGames: 55,
      ...capacity,
    },
    sync: { lastSyncAt: Math.floor(Date.now() / 1000), trackingStartedAt: 1, indexComplete: true, tables: 5, pendingHistory: 0 },
  }
}

// 49 running games plus a lobby that isn't taking a slot yet
const snapshotGames = [
  ...Array.from({ length: 49 }, (_, i) => ({ id: `bga:${i}`, platform: 'bga', gameName: `G${i}`, myTurn: false, lastMoveAt: new Date().toISOString() })),
  { id: 'bga:lobby', platform: 'bga', gameName: 'Lobby', myTurn: false, pending: true, lastMoveAt: new Date().toISOString() },
]

let pace: ReturnType<typeof paceResponse>
let prefPosts: unknown[]

beforeEach(() => {
  resetActiveSnapshotCache()
  pace = paceResponse()
  prefPosts = []
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/pace') return { ok: true, json: async () => pace }
    if (url === '/api/games/snapshot') return { ok: true, json: async () => ({ games: snapshotGames, fetchedAt: new Date().toISOString() }) }
    if (url === '/api/move-count-history') return { ok: true, json: async () => ({ history: {} }) }
    if (url === '/api/prefs' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      prefPosts.push(body)
      return { ok: true, json: async () => body }
    }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
})

describe('PacePage', () => {
  it('shows count vs limit and saves a new limit', async () => {
    render(<PacePage />)
    expect(await screen.findByText('49/55 games · room for 6')).toBeInTheDocument()
    const input = screen.getByLabelText('Game limit')
    await userEvent.clear(input)
    await userEvent.type(input, '60{Enter}')
    await waitFor(() => expect(prefPosts).toContainEqual({ maxGames: 60 }))
    expect(await screen.findByText('49/60 games · room for 11')).toBeInTheDocument()
  })

  it('clearing the limit saves null', async () => {
    render(<PacePage />)
    const input = await screen.findByLabelText('Game limit')
    await userEvent.clear(input)
    await userEvent.tab()
    await waitFor(() => expect(prefPosts).toContainEqual({ maxGames: null }))
    expect(await screen.findByText(/49 games running/)).toBeInTheDocument()
  })

  it('a half-typed limit is not saved and the field goes back to the saved limit', async () => {
    render(<PacePage />)
    const input = await screen.findByLabelText('Game limit') as HTMLInputElement
    await userEvent.clear(input)
    // A browser's number field reads '' for "-" or "5e", flagging it as bad input;
    // jsdom doesn't model that, so the flag is set by hand
    Object.defineProperty(input, 'validity', { configurable: true, value: { badInput: true } })
    await userEvent.tab()
    expect(prefPosts).toEqual([])
    expect(input.value).toBe('55')
  })

  it('an out-of-range limit is not saved and the field goes back to the saved limit', async () => {
    render(<PacePage />)
    const input = await screen.findByLabelText('Game limit') as HTMLInputElement
    await userEvent.clear(input)
    await userEvent.type(input, '600')
    await userEvent.tab()
    expect(prefPosts).toEqual([])
    expect(input.value).toBe('55')
  })

  it('clearing a target is not saved as 0', async () => {
    render(<PacePage />)
    const waiting = await screen.findByLabelText('Target games waiting on you') as HTMLInputElement
    await userEvent.clear(waiting)
    await userEvent.click(document.body)
    expect(prefPosts).toEqual([])
    expect(waiting.value).toBe('5')
  })

  it('moving between the two targets keeps focus and saves once focus leaves them', async () => {
    render(<PacePage />)
    const waiting = await screen.findByLabelText('Target games waiting on you')
    const hours = screen.getByLabelText('Target answer time (hours)')
    await userEvent.clear(waiting)
    await userEvent.type(waiting, '4')
    await userEvent.tab()
    expect(hours).toHaveFocus()
    expect(prefPosts).toEqual([])
    await userEvent.click(document.body)
    await waitFor(() => expect(prefPosts).toContainEqual({ capacityTargets: { medianHours: 2, waiting: 4 } }))
  })

  it('Use N sets the suggestion as the limit', async () => {
    render(<PacePage />)
    expect(await screen.findByText(limitSuggestion.reason)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Use 49' }))
    await waitFor(() => expect(prefPosts).toContainEqual({ maxGames: 49 }))
    expect(await screen.findByText(/Full \(49\/49\)/)).toBeInTheDocument()
  })

  it('saves edited targets', async () => {
    render(<PacePage />)
    const hours = await screen.findByLabelText('Target answer time (hours)')
    await userEvent.clear(hours)
    await userEvent.type(hours, '3{Enter}')
    await waitFor(() => expect(prefPosts).toContainEqual({ capacityTargets: { medianHours: 3, waiting: 5 } }))
  })

  it('no-slowdown and none suggestions render their sentence', async () => {
    pace = paceResponse({ suggestion: { kind: 'no-slowdown', games: 59, reason: "No slowdown up to 59 games (the most you've run)." } })
    const { unmount } = render(<PacePage />)
    expect(await screen.findByText("No slowdown up to 59 games (the most you've run).")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Use / })).not.toBeInTheDocument()
    unmount()

    pace = paceResponse({ suggestion: { kind: 'none', games: null, reason: 'Not enough history at any load yet to suggest a limit.' } })
    render(<PacePage />)
    expect(await screen.findByText('Not enough history at any load yet to suggest a limit.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Use / })).not.toBeInTheDocument()
  })

  it('lists the bands, marking BGA-only and the suggested one', async () => {
    render(<PacePage />)
    const table = await screen.findByRole('table', { name: 'Load bands' })
    const rows = within(table).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('45–49')
    expect(rows[1]).toHaveAttribute('aria-current', 'true')
    expect(rows[3]).toHaveTextContent('BGA only')
  })

  it('hides any-time rows in When slots free up', async () => {
    render(<PacePage />)
    expect(await screen.findByText('When slots free up')).toBeInTheDocument()
    expect(screen.getByText('Later Game')).toBeInTheDocument()
    expect(screen.queryByText('Soon Game')).not.toBeInTheDocument()
  })

  it('does not render Tracker health or the rule of thumb', async () => {
    render(<PacePage />)
    await screen.findByText('49/55 games · room for 6')
    expect(screen.queryByText('Tracker health')).not.toBeInTheDocument()
    expect(screen.queryByText(/Rule of thumb/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/slows? down here|clearly slower/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Across every platform')).not.toBeInTheDocument()
    expect(screen.queryByText('Waiting on you (BGA)')).not.toBeInTheDocument()
  })
})
