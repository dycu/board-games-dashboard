import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AfterGamePanel, { AfterGameBanner } from '@/components/AfterGamePanel'
import { OpponentsProvider } from '@/components/OpponentsProvider'
import { ReviewGame } from '@/lib/afterGame'

const game: ReviewGame = {
  id: 'yucata:77', platform: 'yucata', gameName: 'Oracle of Delphi - 12 Zeus Tiles - Beginner Map',
  gameType: 'Oracle of Delphi', gameUrl: 'https://www.yucata.de/en/game/77', players: ['Bob'],
}

let posts: { url: string; body: any }[]

beforeEach(() => {
  posts = []
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PUT') posts.push({ url, body: JSON.parse(String(init.body)) })
    if (url === '/api/ranking' && init?.method === 'POST') {
      return { ok: true, json: async () => ({ ok: true, result: { before: { rank: 34, score: 7.4, tier: 'great', band: { index: 4, count: 6, size: 3 } }, after: { rank: 27, score: 7.9, tier: 'great', band: { index: 3, count: 6, size: 2 } }, total: 296 } }) }
    }
    if (url === '/api/opponents') return { ok: true, json: async () => ({ byPlatform: { yucata: { Bob: { tags: ['slow'], responseSamples: [3600, 7200, 5400, 10800] } }, bga: { Zed: { tags: ['friend'], responseSamples: [] } } } }) }
    if (url === '/api/backlog') return { ok: true, json: async () => ({ items: [] }) }
    return { ok: true, json: async () => ({ notes: {} }) }
  }) as unknown as typeof fetch
})

describe('AfterGamePanel', () => {
  it('shows the game itself, not the table title, as the heading', () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    expect(screen.getByRole('heading', { name: 'Oracle of Delphi' })).toBeInTheDocument()
    expect(screen.getByText('Bob')).toBeInTheDocument()
  })

  it('saves the rating against the game itself and shows how its position moved', async () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: /^\+\+/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByText(/7\.9/)).toBeInTheDocument())
    const reaction = posts.find(p => p.url === '/api/ranking')!
    expect(reaction.body).toEqual({ action: 'reaction', ref: 'yucata:77', key: 'yucata:oracle of delphi', reaction: '++' })
    expect(screen.getByText(/place 4 → 3 of 6/)).toBeInTheDocument()
  })

  it('shows the nudge already given after this play', async () => {
    const base = global.fetch as jest.Mock
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ reactions: { 'yucata:77': '+' } }) }
      return base(url, init)
    }) as unknown as typeof fetch
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /^\+ higher/ })).toHaveAttribute('aria-pressed', 'true'))
  })

  it('shows how long you usually wait for each player, with their tags', async () => {
    render(<OpponentsProvider><AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} /></OpponentsProvider>)
    expect(await screen.findByText(/You usually wait/)).toBeInTheDocument()
    expect(screen.getByText(/last 4 moves/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Waits after your last 4 moves/ })).toBeInTheDocument()
    expect(screen.getByText(/slow/)).toBeInTheDocument()
  })

  it('offers the tags made for people on other platforms too', async () => {
    render(<OpponentsProvider><AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} /></OpponentsProvider>)
    expect(await screen.findByTitle('Add the "friend" tag')).toBeInTheDocument()
  })

  it('draws the wait chart with a time scale, and has no explainer under the rating buttons', async () => {
    render(<OpponentsProvider><AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} /></OpponentsProvider>)
    expect(await screen.findByText(/typical/)).toBeInTheDocument()
    expect(screen.getByText('3h')).toBeInTheDocument() // the axis top for waits up to 3 hours
    expect(screen.queryByText(/small nudge/)).toBeNull()
  })

  it('shows where the game stands now, with the games just above and below it in its tier', async () => {
    const base = global.fetch as jest.Mock
    const tiers = { 'yucata:oracle of delphi': 'great', 'bga:sail': 'great', 'bga:brass': 'great', 'bga:azul': 'great', 'bga:catan': 'good' }
    const duels = [
      { a: 'bga:sail', b: 'bga:brass', winner: 'bga:sail' }, { a: 'bga:brass', b: 'yucata:oracle of delphi', winner: 'bga:brass' },
      { a: 'yucata:oracle of delphi', b: 'bga:azul', winner: 'yucata:oracle of delphi' }, { a: 'bga:sail', b: 'bga:azul', winner: 'bga:sail' },
    ]
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ tiers, duels, reactions: {} }) }
      return base(url, init)
    }) as unknown as typeof fetch
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    const standing = await screen.findByTestId('standing')
    expect(standing).toHaveTextContent('Sail · BGA')
    expect(standing).toHaveTextContent('Brass · BGA')
    expect(standing).toHaveTextContent('Azul · BGA')
    // a lower tier is not a neighbour; it is shown separately as the tier below
    expect(within(screen.getByLabelText('Neighbours in its tier')).queryByText(/Catan/)).toBeNull()
    expect(within(screen.getByTestId('adjacent-tiers')).getByText(/Catan/)).toBeInTheDocument()
    expect(standing).toHaveTextContent(/place \d+ of \d+ in its tier/)
    expect(standing.querySelector('[aria-current="true"]')).toHaveTextContent('Oracle of Delphi')
  })

  describe('the tiers next to its own', () => {
    const tiers = {
      'yucata:oracle of delphi': 'great',
      'bga:t1': 'top', 'bga:t2': 'top', 'bga:t3': 'top', 'bga:t4': 'top', 'bga:t5': 'top',
      'bga:o1': 'good', 'bga:o2': 'good',
    }
    const duels = [
      { a: 'bga:t1', b: 'bga:t2', winner: 'bga:t1' }, { a: 'bga:t2', b: 'bga:t3', winner: 'bga:t2' },
      { a: 'bga:t3', b: 'bga:t4', winner: 'bga:t3' }, { a: 'bga:t4', b: 'bga:t5', winner: 'bga:t4' },
      { a: 'bga:o1', b: 'bga:o2', winner: 'bga:o1' },
    ]
    beforeEach(() => {
      const base = global.fetch as jest.Mock
      global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/ranking' && !init?.method) return { ok: true, json: async () => ({ tiers, duels, reactions: {} }) }
        return base(url, init)
      }) as unknown as typeof fetch
    })

    it('shows a few games of the tier above (its weakest) and below (its best), and how many more there are', async () => {
      render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
      const adjacent = await screen.findByTestId('adjacent-tiers')
      expect(adjacent).toHaveTextContent('Tier above')
      expect(adjacent).toHaveTextContent('T5 · BGA, T4 · BGA, T3 · BGA')
      expect(adjacent).not.toHaveTextContent('T1 · BGA')
      expect(adjacent).toHaveTextContent('+2 more')
      expect(adjacent).toHaveTextContent('Tier below')
      expect(adjacent).toHaveTextContent('O1 · BGA, O2 · BGA')
    })

    it('opens every game of a tier in a popup, which closes without closing the panel', async () => {
      const onClose = jest.fn()
      render(<AfterGamePanel game={game} onClose={onClose} onDone={() => {}} />)
      await userEvent.click(await screen.findByRole('button', { name: /Show all 5 games in Top picks/ }))
      const popup = await screen.findByRole('dialog', { name: 'Games in Top picks' })
      expect(within(popup).getAllByRole('listitem')).toHaveLength(5)
      expect(within(popup).getByText('T1 · BGA')).toBeInTheDocument() // the best, which the short list leaves out
      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('dialog', { name: 'Games in Top picks' })).toBeNull()
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByTestId('standing')).toBeInTheDocument()
    })
  })

  it('has no note field: notes are for judging the next move of a running game', async () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    await screen.findByRole('button', { name: 'Save' })
    expect(screen.queryByLabelText('Note')).toBeNull()
    expect(screen.queryByPlaceholderText(/optional, e\.g\./)).toBeNull()
  })

  it('says a game with no tier is not ranked yet', async () => {
    render(<AfterGamePanel game={game} onClose={() => {}} onDone={() => {}} />)
    expect(await screen.findByText(/Not ranked yet/)).toBeInTheDocument()
  })

  it('Skip closes it without saving a rating', async () => {
    const onClose = jest.fn()
    render(<AfterGamePanel game={game} onClose={onClose} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(onClose).toHaveBeenCalled()
    expect(posts.find(p => p.url === '/api/ranking')).toBeUndefined()
  })
})

describe('AfterGameBanner', () => {
  const noop = () => {}

  it('floats under the top menu over the page, like the note banner, so it pushes nothing', () => {
    render(<AfterGameBanner game={game} remaining={1} onOpen={noop} onDismiss={noop} onDismissAll={noop} onStopAsking={noop} />)
    const bar = screen.getByRole('status')
    expect(bar.className).toMatch(/\bfixed\b/)
    expect(bar.className).toMatch(/\bleft-0\b/)
    expect(bar.getAttribute('style')).toContain('top')
    // above the Active page's sticky toolbar (z-30), below the detail panel (z-40)
    expect(bar.className).toContain('z-[35]')
  })

  it('offers Dismiss all only when several are waiting, and Stop asking always', async () => {
    const onAll = jest.fn(), onStop = jest.fn()
    const { rerender } = render(<AfterGameBanner game={game} remaining={1} onOpen={noop} onDismiss={noop} onDismissAll={onAll} onStopAsking={onStop} />)
    expect(screen.queryByRole('button', { name: /Dismiss all/ })).toBeNull()
    rerender(<AfterGameBanner game={game} remaining={3} onOpen={noop} onDismiss={noop} onDismissAll={onAll} onStopAsking={onStop} />)
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss all 3' }))
    await userEvent.click(screen.getByRole('button', { name: 'Stop asking' }))
    expect(onAll).toHaveBeenCalled()
    expect(onStop).toHaveBeenCalled()
  })
})
