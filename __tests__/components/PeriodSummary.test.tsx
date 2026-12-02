import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PeriodSummary from '@/components/PeriodSummary'
import { FinishedGame, DEFAULT_PREFS, UserPrefs } from '@/lib/types'

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000)

const fg = (id: string, d: number, over: Partial<FinishedGame> = {}): FinishedGame => ({
  id, platform: 'bga', gameName: 'Next Station', completedAt: daysAgo(d), completedAgo: '', gameUrl: '', ...over,
})

beforeEach(() => {
  global.fetch = jest.fn(async () => ({ json: async () => ({ recent: { turns: 12, medianHours: 3.5, turnsPerDay: 1.7 } }) })) as unknown as typeof fetch
})

describe('PeriodSummary', () => {
  const games = [
    fg('1', 1, { result: 'won', elo: 1340, eloDelta: 30 }),
    fg('2', 3, { result: 'lost', elo: 1310, eloDelta: -10 }),
    fg('3', 20, { gameName: 'Navegador', platform: 'yucata', result: 'won' }),
  ]

  it('summarizes the last 7 days by default, with BGA pace', async () => {
    render(<PeriodSummary games={games} />)
    expect(screen.getByText('finished').previousSibling).toHaveTextContent('2')
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByText('+20')).toBeInTheDocument()
    expect(screen.queryByText('Navegador')).toBeNull()
    expect(await screen.findByText(/BGA pace: 12 moves, median 3.5h to answer, 1.7 moves\/day/)).toBeInTheDocument()
  })

  it('widens to 30 days', async () => {
    render(<PeriodSummary games={games} />)
    await userEvent.click(screen.getByRole('button', { name: '30d' }))
    expect(screen.getByText('Navegador')).toBeInTheDocument()
    expect(screen.getByText('finished').previousSibling).toHaveTextContent('3')
  })

  it('has a Today option: only what finished since this morning', () => {
    jest.useFakeTimers({ now: new Date(2026, 9, 14, 15, 0) })
    try {
      const todayGame = fg('t', 0, { gameName: 'Finished This Morning', completedAt: new Date(2026, 9, 14, 9, 0) })
      const yesterday = fg('y', 0, { gameName: 'Finished Last Night', completedAt: new Date(2026, 9, 13, 22, 0) })
      render(<PeriodSummary games={[todayGame, yesterday]} />)
      expect(screen.getByText('Finished Last Night')).toBeInTheDocument() // the default 7 days covers both
      fireEvent.click(screen.getByRole('button', { name: 'Today' }))
      expect(screen.getByText('Finished This Morning')).toBeInTheDocument()
      expect(screen.queryByText('Finished Last Night')).toBeNull()
      expect(screen.getByText('finished').previousSibling).toHaveTextContent('1')
    } finally {
      jest.useRealTimers()
    }
  })

  it('says so when nothing finished', () => {
    render(<PeriodSummary games={[fg('old', 60)]} />)
    expect(screen.getByText(/No games finished in this period/)).toBeInTheDocument()
  })

  it('shows everything, including games far outside any other preset, under "All time"', async () => {
    const veryOld = fg('ancient', 900, { gameName: 'Acquire', platform: 'yucata', result: 'won' })
    render(<PeriodSummary games={[...games, veryOld]} />)
    await userEvent.click(screen.getByRole('button', { name: 'All time' }))
    expect(screen.getByText('Acquire')).toBeInTheDocument()
    expect(screen.getByText('finished').previousSibling).toHaveTextContent('4')
  })

  it('lists every game in the period without a "show more" toggle to hide any of them', async () => {
    const many = Array.from({ length: 10 }, (_, i) => fg(`g${i}`, 2, { gameName: `Game ${i}` }))
    render(<PeriodSummary games={many} />)
    for (const g of many) expect(screen.getByText(g.gameName)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /show (all|fewer)/i })).toBeNull()
  })

  const multiGames = [
    fg('c1', 0, { gameName: 'Catan', result: 'won' }),
    fg('c2', 0, { gameName: 'Catan', result: 'won' }),
    fg('c3', 0, { gameName: 'Catan', result: 'lost' }),
    fg('b1', 0, { gameName: 'Brass', result: 'lost' }),
    fg('b2', 0, { gameName: 'Brass', result: 'lost' }),
    fg('d1', 0, { gameName: 'Dune', result: 'won', elo: 1500 }),
  ]

  it('filters the per-game table by name, without affecting the period totals', async () => {
    render(<PeriodSummary games={multiGames} />)
    expect(screen.getByText('Catan')).toBeInTheDocument()
    expect(screen.getByText('Brass')).toBeInTheDocument()

    await userEvent.type(screen.getByPlaceholderText(/Filter 3 games/), 'dun')

    expect(screen.getByText('Dune')).toBeInTheDocument()
    expect(screen.queryByText('Catan')).toBeNull()
    expect(screen.queryByText('Brass')).toBeNull()
    expect(screen.getByText('finished').previousSibling).toHaveTextContent('6') // unaffected by the table filter
  })

  it('says so when the filter matches nothing', async () => {
    render(<PeriodSummary games={multiGames} />)
    await userEvent.type(screen.getByPlaceholderText(/Filter 3 games/), 'zzz')
    expect(screen.getByText(/No games match/)).toBeInTheDocument()
  })

  it('sorts by best record, name, and ELO', async () => {
    render(<PeriodSummary games={multiGames} />)
    const rowNames = () => screen.getAllByRole('row').slice(1).map(r => r.textContent)
    const sortSelect = screen.getByLabelText('Sort by')

    // default: most played — Catan (3), Brass (2), Dune (1)
    expect(rowNames().map(t => t?.match(/Catan|Brass|Dune/)?.[0])).toEqual(['Catan', 'Brass', 'Dune'])

    await userEvent.selectOptions(sortSelect, 'Best record')
    expect(rowNames().map(t => t?.match(/Catan|Brass|Dune/)?.[0])).toEqual(['Dune', 'Catan', 'Brass'])

    await userEvent.selectOptions(sortSelect, 'Name')
    expect(rowNames().map(t => t?.match(/Catan|Brass|Dune/)?.[0])).toEqual(['Brass', 'Catan', 'Dune'])

    await userEvent.selectOptions(sortSelect, 'ELO')
    expect(rowNames().map(t => t?.match(/Catan|Brass|Dune/)?.[0])).toEqual(['Dune', 'Catan', 'Brass'])
  })
})

describe('PeriodSummary period persistence', () => {
  const games = [fg('1', 1, { result: 'won' }), fg('2', 20, { gameName: 'Navegador', result: 'won' })]

  it('saves the chosen preset to prefs and the server, not just local state', async () => {
    const onPrefsChange = jest.fn()
    render(<PeriodSummary games={games} prefs={DEFAULT_PREFS} onPrefsChange={onPrefsChange} />)

    await userEvent.click(screen.getByRole('button', { name: '30d' }))

    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ summaryPeriod: '30d' }))
    expect(global.fetch).toHaveBeenCalledWith('/api/prefs', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ summaryPeriod: '30d' }),
    }))
  })

  it('starts from the saved prefs value instead of always defaulting to 7d', () => {
    const prefs: UserPrefs = { ...DEFAULT_PREFS, summaryPeriod: '30d' }
    render(<PeriodSummary games={games} prefs={prefs} />)
    expect(screen.getByText('Navegador')).toBeInTheDocument() // only in range once 30d actually took effect
  })

  it('restores a saved custom range, not just the custom preset itself', () => {
    const veryOld = fg('old', 100, { gameName: 'Acquire', result: 'won' })
    const prefs: UserPrefs = { ...DEFAULT_PREFS, summaryPeriod: 'custom', summaryCustomFrom: '2000-01-01', summaryCustomTo: '2099-01-01' }
    render(<PeriodSummary games={[...games, veryOld]} prefs={prefs} />)
    expect(screen.getByLabelText('From')).toHaveValue('2000-01-01')
    expect(screen.getByLabelText('To')).toHaveValue('2099-01-01')
    expect(screen.getByText('Acquire')).toBeInTheDocument()
  })

  it('saves a custom date change too, once already on the custom preset', async () => {
    const onPrefsChange = jest.fn()
    const prefs: UserPrefs = { ...DEFAULT_PREFS, summaryPeriod: 'custom' }
    render(<PeriodSummary games={games} prefs={prefs} onPrefsChange={onPrefsChange} />)

    const from = screen.getByLabelText('From')
    fireEvent.change(from, { target: { value: '2020-06-15' } })

    expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ summaryCustomFrom: '2020-06-15' }))
    expect(global.fetch).toHaveBeenCalledWith('/api/prefs', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ summaryCustomFrom: '2020-06-15' }),
    }))
  })

  it('works without prefs/onPrefsChange at all, defaulting to 7d as before', async () => {
    render(<PeriodSummary games={games} />)
    expect(screen.queryByText('Navegador')).toBeNull()
  })
})
